import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomBytes,randomUUID} from 'node:crypto';
import {createMCPUpdates} from '../mcp-updates.mjs';
import {createIntegration} from '../integration.mjs';

async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'jubart-mcp-update-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 let now=Date.now(),current=null,launches=0,checks=0,crash=false,blocked=false,verification=null;
 const key={id:'a'.repeat(16),scopes:['read','execute'],actions:['jubart.update','jubart.rollback'],expiresAt:new Date(now+86400000).toISOString()},other={...key,id:'b'.repeat(16)};
 const audit=[],active=[key,other],keys={audit:async event=>audit.push(event),list:async()=>active};
 const plans=new Map(),jobFile=id=>path.join(root,'jobs',id+'.json');
 const maintenance={read:async()=>({job:current}),readJob:async id=>JSON.parse(await fs.readFile(jobFile(id),'utf8'))};
 const updates={read:async()=>({runningVersion:'1.0.0',workspaceVersion:'1.0.0',versions:[],imageVerification:verification,history:[],rollbackAvailable:true}),
  check:async({verifyImages})=>{assert.equal(verifyImages,true);checks++;await new Promise(resolve=>setTimeout(resolve,5));verification={fromVersion:'1.0.0',checkedAt:new Date(now).toISOString(),complete:true,releases:[{version:'1.1.0',published:true}]};},
  preview:async version=>{const id=randomBytes(16).toString('hex');plans.set(id,version);return {planId:id,version,canApply:!blocked,expiresAt:new Date(now+900000).toISOString(),conflicts:blocked?['compose.yaml']:[],impact:'Recria somente o painel.'};},
  previewRollback:async()=>updates.preview('1.0.0'),
  apply:async({planId},actor,context)=>{launches++;assert.ok(plans.has(planId));current={id:randomBytes(16).toString('hex'),kind:'official-update',state:'queued',phase:'preparing',version:plans.get(planId),mcp:context.mcp,output:'private-output-secret',helper:'private-helper'};await fs.mkdir(path.join(root,'jobs'),{recursive:true});await fs.writeFile(jobFile(current.id),JSON.stringify(current));if(crash)throw Error('connection lost after launch');return {job:current};}
 };
 const make=()=>createMCPUpdates({root,updates,maintenance,keys,now:()=>now});
 return {root,key,other,keys,active,audit,updates,maintenance,make,control:make(),counts:()=>({launches,checks}),clock:ms=>now+=ms,blocked:value=>blocked=value,crash:value=>crash=value,
  async finish(id,state){const job=JSON.parse(await fs.readFile(jobFile(id),'utf8'));job.state=state;job.phase='finished';await fs.writeFile(jobFile(id),JSON.stringify(job));current={id:'c'.repeat(32),state:'success',kind:'panel'};}};
}

test('MCP updates: leitura, consulta compartilhada e nenhuma execução implícita',async t=>{
 const f=await fixture(t);assert.equal((await f.control.read(f.key)).updateAvailable,null);
 const results=await Promise.all([f.control.check(f.key),f.control.check(f.key),f.control.check(f.key)]);
 assert.ok(results.every(result=>result.updateAvailable&&result.latestPublished==='1.1.0'));
 assert.deepEqual(f.counts(),{launches:0,checks:1});assert.equal((await f.control.check(f.key)).cached,true);
 await assert.rejects(f.control.check({...f.key,scopes:['execute']}),error=>error.status===403);
 f.clock(31000);await f.control.check(f.key);assert.equal(f.counts().checks,2);
});

test('MCP updates: prévia vinculada à chave e permissão independente para retorno',async t=>{
 const f=await fixture(t),data={action:'jubart.update',version:'1.1.0'};
 await assert.rejects(f.control.plan({...f.key,actions:[]},data),error=>error.status===403);
 const plan=await f.control.plan(f.key,data);assert.equal(plan.executes,false);assert.equal(f.counts().launches,0);
 await assert.rejects(f.control.execute(f.other,{requestId:randomUUID(),operation:{...data,planId:plan.planId}}),error=>error.status===404);
 await assert.rejects(f.control.execute(f.key,{requestId:randomUUID(),operation:data}),/planId/);
 await assert.rejects(f.control.execute(f.key,{requestId:randomUUID(),operation:{...data,version:'1.2.0',planId:plan.planId}}),error=>error.status===409);
 await assert.rejects(f.control.plan({...f.key,actions:['jubart.update']},{action:'jubart.rollback'}),error=>error.status===403);
 assert.equal(f.counts().launches,0);
});

test('MCP updates: recibo durável, retry não relança, status após reinício e nova manutenção',async t=>{
 const f=await fixture(t),plan=await f.control.plan(f.key,{action:'jubart.update',version:'1.1.0'}),input={requestId:randomUUID(),operation:{action:'jubart.update',version:'1.1.0',planId:plan.planId}};
 const result=await f.control.execute(f.key,input);assert.equal(result.operation.state,'queued');assert.match(result.operation.id,/^maintenance-/);
 assert.doesNotMatch(JSON.stringify(result),/private-output-secret|private-helper|"mcp"/);
 const saved=JSON.parse(await fs.readFile(path.join(f.root,'.panel-state/mcp/updates/state.json'),'utf8')),jobId=Object.values(saved.receipts)[0].jobId;
 await f.finish(jobId,'success');f.clock(1000000);
 const restarted=f.make(),retry=await restarted.execute(f.key,input);assert.equal(retry.operation.id,result.operation.id);assert.equal(retry.operation.state,'success');assert.equal(f.counts().launches,1);
 assert.equal((await restarted.operation(f.key,result.operation.id)).operation.state,'success');
 await assert.rejects(restarted.operation(f.other,result.operation.id),error=>error.status===403);
 await assert.rejects(restarted.execute(f.key,{...input,operation:{...input.operation,version:'1.2.0'}}),error=>error.status===409);
});

test('MCP updates: revogação, conflitos e expiração impedem despacho',async t=>{
 const f=await fixture(t),operation={action:'jubart.update',version:'1.1.0'};
 f.blocked(true);let plan=await f.control.plan(f.key,operation);await assert.rejects(f.control.execute(f.key,{requestId:randomUUID(),operation:{...operation,planId:plan.planId}}),error=>error.status===409);
 f.blocked(false);plan=await f.control.plan(f.key,operation);f.clock(900001);await assert.rejects(f.control.execute(f.key,{requestId:randomUUID(),operation:{...operation,planId:plan.planId}}),error=>error.status===409);
 plan=await f.control.plan(f.key,operation);f.active[0]={...f.key,revokedAt:new Date().toISOString()};await assert.rejects(f.control.execute(f.key,{requestId:randomUUID(),operation:{...operation,planId:plan.planId}}),error=>error.status===403);
 assert.equal(f.counts().launches,0);
});

test('MCP updates: queda após lançamento mantém correlação e não repete atualização',async t=>{
 const f=await fixture(t),plan=await f.control.plan(f.key,{action:'jubart.update',version:'1.1.0'}),input={requestId:randomUUID(),operation:{action:'jubart.update',version:'1.1.0',planId:plan.planId}};
 f.crash(true);await assert.rejects(f.control.execute(f.key,input),/connection lost/);
 const result=await f.make().execute(f.key,input);assert.equal(result.operation.state,'queued');assert.equal(f.counts().launches,1);
 const journal=JSON.parse(await fs.readFile(path.join(f.root,'.panel-state/mcp/updates/state.json'),'utf8'));await f.finish(Object.values(journal.receipts)[0].jobId,'success');
 assert.equal((await f.make().operation(f.key,result.operation.id)).operation.state,'success');
});

test('MCP updates: falha de imagens e versão principal nova não são ausência de atualização',async t=>{
 const f=await fixture(t),read=f.updates.read;f.updates.read=async()=>({...await read(),versions:[{version:'2.0.0'}],imageVerification:{fromVersion:'1.0.0',complete:true,releases:[]}});
 let result=await f.control.read(f.key);assert.equal(result.updateAvailable,null);assert.equal(result.manualMigrationVersions[0].version,'2.0.0');
 f.updates.read=async()=>({...await read(),imageVerification:{fromVersion:'1.0.0',complete:true,releases:[{version:'1.1.0',published:false,cli:{state:'unknown'}}]}});
 result=await f.control.read(f.key);assert.equal(result.updateAvailable,null);assert.equal(result.latestPublished,null);
});

test('MCP updates: registro inválido não é apagado nem provoca nova execução',async t=>{
 const f=await fixture(t),plan=await f.control.plan(f.key,{action:'jubart.update',version:'1.1.0'}),file=path.join(f.root,'.panel-state/mcp/updates/state.json');await fs.writeFile(file,'broken-json');
 await assert.rejects(f.control.execute(f.key,{requestId:randomUUID(),operation:{action:'jubart.update',version:'1.1.0',planId:plan.planId}}));assert.equal(await fs.readFile(file,'utf8'),'broken-json');assert.equal(f.counts().launches,0);
});

test('integração genérica: plano, execução e operação usam a manutenção durável',async t=>{
 const f=await fixture(t),make=()=>createIntegration({root:f.root,keys:f.keys,clean:async value=>value,panelUpdates:f.updates,panelMaintenance:f.maintenance,loadConfig:async()=>({config:{applications:[]}})}),integration=make();
 const operation={action:'jubart.update',version:'1.1.0'},preview=await integration.plan(f.key,{operation});
 const input={requestId:randomUUID(),operation:{...operation,planId:preview.planId}},result=await integration.execute(f.key,input);
 assert.equal(result.operation.state,'queued');assert.equal(f.counts().launches,1);
 const restarted=make();assert.equal((await restarted.operation(f.key,result.operation.id)).operation.id,result.operation.id);
 assert.equal((await restarted.execute(f.key,input)).operation.id,result.operation.id);assert.equal(f.counts().launches,1);
 const rollback=await restarted.plan(f.key,{operation:{action:'jubart.rollback'}});assert.equal(rollback.action,'jubart.rollback');
 const restored=await restarted.execute(f.key,{requestId:randomUUID(),operation:{action:'jubart.rollback',planId:rollback.planId}});assert.match(restored.operation.id,/^maintenance-/);assert.equal(f.counts().launches,2);
});
