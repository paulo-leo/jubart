import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {createMCPKeys} from '../mcp-keys.mjs';
import {createIntegration} from '../integration.mjs';

async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'jubart-key-permissions-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const keys=createMCPKeys(root),created=await keys.create({name:'Existing integration',scopes:['read'],expiresInDays:30},'admin');
 return {root,keys,created,authenticate:()=>keys.authenticate({socket:{remoteAddress:'test'},headers:{authorization:'Bearer '+created.token}}),file:path.join(root,'.panel-state/mcp/keys.json')};
}

test('editar permissões preserva token, hash, identidade e validade',async t=>{
 const f=await fixture(t),original=JSON.parse(await fs.readFile(f.file,'utf8'))[0];
 const preview=await f.keys.previewPermissions(f.created.key.id,{revision:f.created.key.revision,scopes:['read','execute'],actions:['container.restart']});assert.ok(preview.summary.some(row=>row[0]==='Conceder ações'&&row[1]==='container.restart'));
 const granted=await f.keys.updatePermissions(f.created.key.id,{revision:f.created.key.revision,scopes:['read','execute'],actions:['container.restart']},'admin');
 const stored=JSON.parse(await fs.readFile(f.file,'utf8'))[0];
 for(const field of ['id','digest','prefix','createdAt','expiresAt','revokedAt'])assert.equal(stored[field],original[field]);
 assert.equal(stored.permissionsVersion,1);assert.notEqual(granted.key.revision,f.created.key.revision);assert.equal('token' in granted,false);assert.equal('digest' in granted.key,false);
 assert.deepEqual((await f.authenticate()).actions,['container.restart']);assert.equal(await f.keys.isActive(stored.id,'execute','container.restart'),true);
 const reduced=await f.keys.updatePermissions(stored.id,{revision:granted.key.revision,scopes:['read'],actions:[]},'admin');
 assert.equal(await f.keys.isActive(stored.id,'execute','container.restart'),false);assert.equal(await f.keys.isActive(stored.id,'read'),true);
 const empty=await f.keys.updatePermissions(stored.id,{revision:reduced.key.revision,scopes:[],actions:[]},'admin');
 assert.deepEqual((await f.authenticate()).scopes,[]);assert.equal(await f.keys.isActive(stored.id,'read'),false);
 await f.keys.updatePermissions(stored.id,{revision:empty.key.revision,scopes:['read'],actions:[]},'admin');assert.deepEqual((await f.authenticate()).scopes,['read']);
 const events=await f.keys.auditList(),changed=events.find(event=>event.event==='key.permissions.updated');assert.equal(changed.actor,'admin');assert.ok(changed.before&&changed.after);
 assert.equal((await fs.readFile(f.file,'utf8')).includes(f.created.token),false);assert.equal(JSON.stringify(events).includes(f.created.token),false);
});

test('edições concorrentes e revisão antiga não sobrescrevem concessões',async t=>{
 const f=await fixture(t),payload={revision:f.created.key.revision,scopes:['read','execute']};
 const results=await Promise.allSettled([f.keys.updatePermissions(f.created.key.id,{...payload,actions:['container.start']},'one'),f.keys.updatePermissions(f.created.key.id,{...payload,actions:['container.stop']},'two')]);
 assert.equal(results.filter(result=>result.status==='fulfilled').length,1);assert.equal(results.find(result=>result.status==='rejected').reason.status,409);
 const winner=results.find(result=>result.status==='fulfilled').value.key;
 const reverted=await f.keys.updatePermissions(winner.id,{revision:winner.revision,scopes:['read'],actions:[]},'one');
 assert.notEqual(reverted.key.revision,f.created.key.revision);
 await assert.rejects(f.keys.updatePermissions(winner.id,{...payload,actions:['container.restart']},'stale'),error=>error.status===409);
});

test('validação recusa campos de token/validade, ações livres e reativação de chaves',async t=>{
 const f=await fixture(t),base={revision:f.created.key.revision,scopes:['read'],actions:[]},before=await fs.readFile(f.file,'utf8');
 for(const data of [{...base,token:'replacement'},{...base,digest:'replacement'},{...base,expiresAt:'2099-01-01'}, {...base,scopes:['root']},{...base,scopes:['execute'],actions:[]},{...base,actions:['container.start']},{...base,scopes:['execute'],actions:['docker.exec']},{...base,revision:null}])await assert.rejects(f.keys.updatePermissions(f.created.key.id,data,'admin'),error=>error.status===400);
 assert.equal(await fs.readFile(f.file,'utf8'),before);
 await f.keys.revoke(f.created.key.id,'admin');const revoked=(await f.keys.list())[0];await assert.rejects(f.keys.updatePermissions(revoked.id,{...base,revision:revoked.revision},'admin'),error=>error.status===409);await assert.rejects(f.authenticate(),error=>error.status===401);
 const second=await f.keys.create({name:'expired',scopes:['read']},'admin'),rows=JSON.parse(await fs.readFile(f.file,'utf8'));rows.find(row=>row.id===second.key.id).expiresAt='2000-01-01T00:00:00Z';await fs.writeFile(f.file,JSON.stringify(rows));const expired=(await f.keys.list()).find(row=>row.id===second.key.id);
 await assert.rejects(f.keys.updatePermissions(expired.id,{...base,revision:expired.revision},'admin'),error=>error.status===409);
});

test('requisição ainda na fila revalida permissão após edição administrativa',async t=>{
 const f=await fixture(t),grant=await f.keys.updatePermissions(f.created.key.id,{revision:f.created.key.revision,scopes:['read','execute'],actions:['worker.register']},'admin');
 let release,started,posts=0;const waiting=new Promise(resolve=>{release=resolve;}),entered=new Promise(resolve=>{started=resolve;});t.after(()=>release());
 const integration=createIntegration({root:f.root,keys:f.keys,clean:async value=>value,loadConfig:async()=>({config:{applications:[{id:'main',enabled:true}]}}),automation:{handle:async(_route,method)=>{if(method==='GET'){started();await waiting;return {body:{revision:'current'}};}posts++;return {status:200,body:{}};}}});
 const operation={action:'worker.register',app:'main',queue:'default',connection:'redis',tries:1,timeout:60,sleep:3,stopGrace:90};
 const first=integration.execute(grant.key,{requestId:randomUUID(),operation});await entered;
 const second=integration.execute(grant.key,{requestId:randomUUID(),operation});
 const rejected=assert.rejects(second,error=>error.status===403);
 await f.keys.updatePermissions(grant.key.id,{revision:grant.key.revision,scopes:['read'],actions:[]},'admin');release();await first;await rejected;
 assert.equal(posts,1);await assert.rejects(integration.plan(grant.key,{operation}),error=>error.status===403);
});
