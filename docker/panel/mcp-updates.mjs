import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {z} from 'zod';
import {atomicWrite} from './core.mjs';
import {requireExecution,executionPermission} from './mcp-permissions.mjs';
import {releaseVersion,compareVersions} from './official-release.mjs';

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const planId=z.string().regex(/^[a-f0-9]{32}$/);
export const updateVersion=z.string().regex(/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/);
export const updateActions=['jubart.update','jubart.rollback'];
export const updateActionSchemas=[
 z.object({action:z.literal('jubart.update'),version:updateVersion,planId:planId.optional()}).strict(),
 z.object({action:z.literal('jubart.rollback'),planId:planId.optional()}).strict()
];
const visibleJob=job=>job?Object.fromEntries(['id','kind','version','state','phase','startedAt','finishedAt','message','rollback'].filter(name=>job[name]!==undefined).map(name=>[name,job[name]])):null;

export function createMCPUpdates({root,updates,maintenance,keys,now=()=>Date.now()}){
 const directory=path.join(root,'.panel-state/mcp/updates'),file=path.join(directory,'state.json');
 let pending=Promise.resolve(),checking=null;
 const serial=task=>{const result=pending.then(task);pending=result.catch(()=>{});return result;};
 function available(){if(!updates||!maintenance)fail('Atualizador oficial indisponível nesta instalação.',503);}
 function canRead(key){if(!key.scopes?.includes('read'))fail('Permissão read necessária.',403);}
 async function load(){try{const state=JSON.parse(await fs.readFile(file,'utf8'));if(state.version!==1||!state.plans||typeof state.plans!=='object'||Array.isArray(state.plans)||!state.receipts||typeof state.receipts!=='object'||Array.isArray(state.receipts))fail('Registro de atualizações inválido; não será reinicializado.',409);return state;}catch(error){if(error.code==='ENOENT')return {version:1,plans:{},receipts:{}};throw error;}}
 async function save(state){await fs.mkdir(directory,{recursive:true,mode:0o700});await atomicWrite(file,JSON.stringify(state)+'\n');}
 async function permission(key,action){if(!updateActions.includes(action))fail('Ação de atualização inválida.');requireExecution(key,action);if(keys.list){const fresh=(await keys.list()).find(row=>row.id===key.id);if(!fresh||fresh.revokedAt||!Number.isFinite(Date.parse(fresh.expiresAt))||Date.parse(fresh.expiresAt)<=now())fail('Chave revogada, expirada ou inexistente.',403);requireExecution(fresh,action);}}
 async function receiptStatus(key,record,state){
  let job=null;
  if(record.jobId)job=await maintenance.readJob(record.jobId);
  else{const current=(await maintenance.read()).job;if(current?.mcp?.keyId===key.id&&current.mcp.requestId===record.requestId){job=current;record.jobId=current.id;await save(state);}}
  const operation={id:record.operationId,...(visibleJob(job)||{state:record.state==='error'?'error':'unknown',message:record.state==='error'?'A solicitação falhou antes de ser confirmada. Consulte a instalação antes de uma nova intenção.':'Aceite persistido, mas a execução não foi confirmada. Consulte a versão e a manutenção; não repita com outro UUID.'})};
  // O identificador exposto é estável mesmo se o processo cair antes de salvar jobId.
  operation.id=record.operationId;
  return {requestId:record.requestId,action:record.action,operation,reconnectRequired:['queued','running','unknown'].includes(operation.state),note:'O painel/MCP pode desconectar durante a recriação. Após reconectar, consulte operation_status com o mesmo id; preserve requestId nos retries.'+(record.action==='jubart.rollback'?' Se a versão de retorno não incluir estas ferramentas MCP, consulte o resultado na manutenção do painel pelo acesso autorizado; não envie outra execução.':'')};
 }
 async function read(key){
  canRead(key);available();const state=await updates.read(),job=(await maintenance.read()).job,verification=state.imageVerification?.fromVersion===state.workspaceVersion?state.imageVerification:null;
  const current=state.workspaceVersion,candidates=verification?.releases?.filter(row=>releaseVersion(current)&&row.version.split('.')[0]===current.split('.')[0]&&compareVersions(row.version,current)>0)||[];
  const published=candidates.find(row=>row.published),manualMigrationVersions=(state.versions||[]).filter(row=>releaseVersion(current)&&releaseVersion(row.version)&&Number(row.version.split('.')[0])>Number(current.split('.')[0]));
  const updateAvailable=published?true:!verification||!releaseVersion(current)?null:candidates.some(row=>!row.published)||!verification.complete||manualMigrationVersions.length?null:false;
  return {...state,updateAvailable,latestPublished:published?.version||null,manualMigrationVersions,lastJob:visibleJob(job),operations:Object.fromEntries(updateActions.map(action=>[action,executionPermission(key,action)])),scope:'jubart',note:'Atualiza fontes permitidas, runtime da CLI e painel. Aplicações, bancos, filas, proxy e volumes permanecem preservados. O painel terá breve reconexão. Não atualiza Ubuntu/WSL/OrbStack nem runtimes das aplicações. Novas versões principais exigem migração manual.'};
 }
 async function check(key){
  canRead(key);available();await keys.audit({event:'updates.check',keyId:key.id});
  const cached=await updates.read();
  if(cached.imageVerification?.fromVersion===cached.workspaceVersion&&now()-Date.parse(cached.imageVerification.checkedAt)<30000)return {...await read(key),cached:true};
  if(!checking)checking=updates.check({verifyImages:true}).finally(()=>{checking=null;});
  await checking;return {...await read(key),cached:false};
 }
 async function plan(key,data){return serial(async()=>{
  available();await permission(key,data.action);if(data.planId)fail('Para gerar uma prévia, envie a versão sem planId.');
  const preview=data.action==='jubart.update'?await updates.preview(data.version):await updates.previewRollback();
  await permission(key,data.action);
  const state=await load();for(const [id,value]of Object.entries(state.plans))if(value.expiresAt<=now())delete state.plans[id];
  if(Object.keys(state.plans).length>=500)fail('Limite de prévias atingido. Aguarde a expiração.',429);
  state.plans[preview.planId]={keyId:key.id,action:data.action,version:preview.version,canApply:preview.canApply,expiresAt:Date.parse(preview.expiresAt)};
  await save(state);await keys.audit({event:'execution.preview',keyId:key.id,action:data.action,target:preview.version});
  return {...preview,action:data.action,executes:false,scope:'jubart',next:{requestId:'UUID novo por intenção; mantenha nos retries',operation:{action:data.action,...(data.action==='jubart.update'?{version:data.version}:{}),planId:preview.planId}}};
 });}
 async function execute(key,{requestId,operation:data}){return serial(async()=>{
  available();await permission(key,data.action);if(!data.planId)fail('Gere e revise a prévia antes de executar; planId obrigatório.');
  const state=await load(),id=key.id+':'+requestId,fingerprint=createHash('sha256').update(JSON.stringify({action:data.action,version:data.version||null,planId:data.planId})).digest('hex');
  if(state.receipts[id]){if(state.receipts[id].fingerprint!==fingerprint)fail('requestId já usado para outra operação.',409);return receiptStatus(key,state.receipts[id],state);}
  const prepared=state.plans[data.planId];
  if(!prepared||prepared.keyId!==key.id)fail('Prévia não pertence à chave ou não existe.',404);
  if(prepared.action!==data.action||data.action==='jubart.update'&&prepared.version!==data.version)fail('Operação difere da prévia autorizada.',409);
  if(!prepared.canApply||!Number.isFinite(prepared.expiresAt)||prepared.expiresAt<=now())fail('Prévia bloqueada ou expirada; consulte a instalação e gere outra prévia.',409);
  if(Object.keys(state.receipts).length>=1000)fail('Limite de recibos de atualização atingido.',429);
  const record={keyId:key.id,requestId,fingerprint,action:data.action,operationId:'maintenance-'+randomBytes(16).toString('hex'),state:'accepted',createdAt:new Date(now()).toISOString()};
  state.receipts[id]=record;await save(state);
  try{
   await keys.audit({event:'execution.requested',keyId:key.id,requestId,action:data.action,target:prepared.version});
   await permission(key,data.action);
   const result=await updates.apply({planId:data.planId},'mcp:'+key.id,{mcp:{keyId:key.id,requestId}});
   if(!/^[a-f0-9]{32}$/.test(result?.job?.id||''))fail('Executor não confirmou a manutenção.',502);
   record.jobId=result.job.id;await save(state);
   await keys.audit({event:'execution.accepted',keyId:key.id,requestId,action:data.action,operationId:record.operationId});
   return receiptStatus(key,record,state);
  }catch(error){record.state='error';await save(state);await keys.audit({event:'execution.error',keyId:key.id,requestId,action:data.action});throw error;}
 });}
 async function operation(key,id){return serial(async()=>{
  if(!key.scopes?.some(scope=>['read','execute'].includes(scope)))fail('Permissão necessária.',403);
  available();const state=await load(),record=Object.values(state.receipts).find(row=>row.keyId===key.id&&row.operationId===id);
  if(!record)fail('Operação não pertence à chave.',403);
  return receiptStatus(key,record,state);
 });}
 return {read,check,plan,execute,operation};
}
