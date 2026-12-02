import {updateActions} from './mcp-updates.mjs';
import {sqlAction} from './mcp-sql.mjs';
import {notificationActions} from './mcp-notifications.mjs';
import {backupActions} from './mcp-backups.mjs';
import {cliAppActions} from './mcp-cli-apps.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {atomicWrite} from './core.mjs';
import {containerActions} from './mcp-infrastructure.mjs';
import {createMCPAudit} from './mcp-audit.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');
export const executionActions=[...updateActions,sqlAction,...notificationActions,...backupActions,'terminal.container','terminal.host',...containerActions,...cliAppActions,'application.start','application.stop','application.restart','websocket.start','websocket.stop','websocket.restart','websocket.configure','worker.register','worker.start','worker.stop','worker.restart','worker.remove','job.register','job.dispatch','job.interrupt','job.remove','job.retry','scheduler.register','scheduler.start','scheduler.stop','scheduler.run'];
const fail=(text,status=400)=>{throw Object.assign(new Error(text),{status});};
const revision=key=>hash(JSON.stringify([key.id,[...key.scopes].sort(),[...key.actions].sort(),key.expiresAt,key.revokedAt,key.permissionsVersion||0]));
const active=key=>!!(key&&!key.revokedAt&&Number.isFinite(Date.parse(key.expiresAt))&&Date.parse(key.expiresAt)>Date.now());
function permissionInput(data){
 if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).some(name=>!['scopes','actions','revision'].includes(name)))fail('Dados de permissões inválidos.');
  if(typeof data.revision!=='string'||!/^[a-f0-9]{64}$/.test(data.revision))fail('Atualize a lista de chaves antes de editar as permissões.');
  if(!Array.isArray(data.scopes)||data.scopes.length>2||data.scopes.some(scope=>!['read','execute'].includes(scope)))fail('Escopos inválidos.');
  if(!Array.isArray(data.actions)||data.actions.length>executionActions.length||data.actions.some(action=>!executionActions.includes(action)))fail('Ações inválidas.');
  const scopes=[...new Set(data.scopes)],actions=[...new Set(data.actions)];
  if(scopes.includes('execute')&&!actions.length||!scopes.includes('execute')&&actions.length)fail('Execução exige ao menos uma ação; sem execução, desmarque as ações.');
 return {scopes,actions};
}
export function createMCPKeys(root){const directory=path.join(root,'.panel-state/mcp'),filename=path.join(directory,'keys.json');let writes=Promise.resolve();const rates=new Map();
 const serial=fn=>{const result=writes.then(fn);writes=result.catch(()=>{});return result;};
 async function load(){try{return JSON.parse(await fs.readFile(filename,'utf8'));}catch(e){if(e.code==='ENOENT')return [];throw e;}}
 async function save(keys){await fs.mkdir(directory,{recursive:true,mode:0o700});await atomicWrite(filename,JSON.stringify(keys,null,2)+'\n');}
 const auditStore=createMCPAudit(root),audit=event=>auditStore.append(event);
 async function auditNames(){const names=new Map((await load()).map(key=>[key.id,key.name]));return event=>names.has(event.keyId)?{...event,keyName:names.get(event.keyId)}:event;}
 async function auditRead(){const data=await auditStore.read(),decorate=await auditNames();return {...data,events:data.events.map(decorate)};}
 const publicKey=({digest,...entry})=>({...entry,revision:revision(entry),scope:'infrastructure',applications:['*'],services:['*']});
 return {audit,
 async list(){return (await load()).map(publicKey);},
 async current(id){const key=(await load()).find(key=>key.id===id);return active(key)?publicKey(key):null;},
 async create(data,actor){if(typeof data.name!=='string'||!data.name.trim()||data.name.length>80||/[\x00-\x1f]/.test(data.name))fail('Nome de chave inválido.');if(!Array.isArray(data.scopes)||!data.scopes.length||data.scopes.some(s=>!['read','execute'].includes(s)))fail('Permissões inválidas.');const actions=data.actions||[];if(!Array.isArray(actions)||actions.some(a=>!executionActions.includes(a))||data.scopes.includes('execute')&&!actions.length)fail('Selecione ações permitidas para execução.');const days=Number(data.expiresInDays===undefined?90:data.expiresInDays);if(!Number.isInteger(days)||days<1||days>365)fail('Expiração deve ser entre 1 e 365 dias.');
 // Escopos antigos por alvo são aceitos por compatibilidade, mas a chave pertence à instalação inteira.
 const id=randomBytes(8).toString('hex'),token=`ic_mcp_${id}_${randomBytes(32).toString('base64url')}`,entry={id,name:data.name.trim(),prefix:`ic_mcp_${id}_…`,digest:hash(token),scope:'infrastructure',applications:['*'],services:['*'],scopes:[...new Set(data.scopes)],actions:data.scopes.includes('execute')?[...new Set(actions)]:[],createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+days*86400000).toISOString(),revokedAt:null};await audit({actor,event:'key.create',keyId:id,scopes:entry.scopes,actions:entry.actions,applications:entry.applications,services:entry.services});await serial(async()=>{const keys=await load();if(keys.length>=200)fail('Limite de 200 chaves atingido.');keys.push(entry);await save(keys);});return {key:publicKey(entry),token};},
 async revoke(id,actor){if(!/^[a-f0-9]{16}$/.test(id))fail('Chave inválida.');await audit({actor,event:'key.revoke',keyId:id});return serial(async()=>{const keys=await load(),key=keys.find(k=>k.id===id);if(!key)fail('Chave não encontrada.',404);key.revokedAt??=new Date().toISOString();await save(keys);return {key:publicKey(key)};});},
 async previewPermissions(id,data){
  if(!/^[a-f0-9]{16}$/.test(id))fail('Chave inválida.');const {scopes,actions}=permissionInput(data),key=(await load()).find(key=>key.id===id);
  if(!key)fail('Chave não encontrada.',404);if(!active(key))fail('Chave expirada ou revogada. Crie outra chave.',409);
  if(revision(key)!==data.revision)fail('Permissões alteradas. Atualize a lista e revise novamente.',409);
  const labels={read:'Leitura',execute:'Execução'},addedScopes=scopes.filter(scope=>!key.scopes.includes(scope)),removedScopes=key.scopes.filter(scope=>!scopes.includes(scope)),addedActions=actions.filter(action=>!key.actions.includes(action)),removedActions=key.actions.filter(action=>!actions.includes(action));
  return {title:'Salvar permissões da chave MCP?',summary:[['Chave',key.name],['Conceder escopos',addedScopes.map(scope=>labels[scope]).join(', ')||'Nenhum'],['Remover escopos',removedScopes.map(scope=>labels[scope]).join(', ')||'Nenhum'],['Conceder ações',addedActions.join(', ')||'Nenhuma'],['Remover ações',removedActions.join(', ')||'Nenhuma']],execution:'Salvar as permissões desta chave e registrar o antes/depois na auditoria.',commands:[{kind:'internal',text:'Atualizar somente scopes/actions e metadados de revisão da chave. Preservar hash, identificador, data de criação e validade.'}],impact:'O token permanece o mesmo. Novas chamadas e execuções ainda na fila usam as permissões atuais. Sessões Bash e SSE perdem acesso na próxima verificação de autorização. Operações já iniciadas não são desfeitas. Reconecte ou recarregue o cliente MCP para atualizar a lista de ferramentas.'};
 },
 async updatePermissions(id,data,actor){
  if(!/^[a-f0-9]{16}$/.test(id)||!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).some(name=>!['scopes','actions','revision'].includes(name)))fail('Dados de permissões inválidos.');
  const {scopes,actions}=permissionInput(data);
  await audit({actor,event:'key.permissions.requested',keyId:id});
  const result=await serial(async()=>{
   const keys=await load(),key=keys.find(key=>key.id===id);if(!key)fail('Chave não encontrada.',404);
   if(!active(key))fail('Chaves expiradas ou revogadas não podem ser reativadas por esta edição. Crie outra chave.',409);
   if(revision(key)!==data.revision)fail('Permissões alteradas por outra edição. Atualize a lista e revise novamente.',409);
   const before={scopes:[...key.scopes],actions:[...key.actions]},after={scopes,actions};
   const same=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
   if(same(key.scopes,scopes)&&same(key.actions,actions))return {key:publicKey(key),changed:false,before,after};
   key.scopes=scopes;key.actions=actions;key.updatedAt=new Date().toISOString();key.permissionsVersion=(key.permissionsVersion||0)+1;
   await save(keys);return {key:publicKey(key),changed:true,before,after};
  });
  if(result.changed)await audit({actor,event:'key.permissions.updated',keyId:id,before:result.before,after:result.after});
  return {key:result.key,changed:result.changed,reconnectRequired:result.changed,note:'O mesmo token continua válido, com as permissões salvas. Reconecte ou recarregue as ferramentas do cliente MCP. Alterar permissões não desfaz operações já iniciadas.'};
 },
 async authenticate(req){const address=req.socket.remoteAddress||'unknown';const now=Date.now();for(const [id,r]of rates)if(now>r.until)rates.delete(id);const keyRate='ip:'+address,r=rates.get(keyRate)||{count:0,until:now+60000};r.count++;rates.set(keyRate,r);if(r.count>120)fail('Limite de 120 requisições por minuto/IP.',429);
 const token=req.headers.authorization?.match(/^Bearer (ic_mcp_[a-f0-9]{16}_[A-Za-z0-9_-]{43})$/)?.[1];const key=token&&(await load()).find(k=>k.id===token.split('_')[2]);if(!active(key)||!timingSafeEqual(Buffer.from(key.digest,'hex'),Buffer.from(hash(token),'hex'))){await audit({event:'authentication.denied',address});fail('Chave ausente, inválida, expirada ou revogada.',401);}return publicKey(key);},
 async isActive(id,scope='read',action){const key=(await load()).find(key=>key.id===id);return !!(active(key)&&key.scopes.includes(scope)&&(!action||key.actions.includes(action)));},
 auditRead,auditList:async()=>(await auditRead()).events,auditConfigure:(data,actor)=>auditStore.configure(data,actor),auditClear:data=>auditStore.clear(data),auditPreview:(action,data)=>auditStore.preview(action,data),auditExport:async format=>auditStore.export(format,await auditNames())
 };
}
