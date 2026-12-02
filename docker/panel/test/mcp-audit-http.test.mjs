import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {once} from 'node:events';
import {createPanel} from '../server.mjs';
import {createPanelUsers} from '../panel-users.mjs';

test('gestão da auditoria exige sessão administrativa e CSRF; exportação é completa e pausa não bloqueia o MCP',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'jubart-audit-http-'));await fs.writeFile(path.join(root,'.env'),'APP_DOMAIN=localhost\nAPP_DIRECTORY=/projects/main\n');
 const server=createPanel({root,username:'admin',password:'Audit-Test-Password-1234',executor:async(_,args)=>({stdout:args.includes('config')&&args.includes('--format')?JSON.stringify({name:'test',services:{}}):'[]'})});server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await new Promise(resolve=>setTimeout(resolve,100));await fs.rm(root,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port;
 async function login(username,password){const response=await fetch(base+'/api/login',{method:'POST',body:JSON.stringify({username,password})});assert.equal(response.status,200);return {Cookie:response.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':(await response.json()).csrf,'Content-Type':'application/json'};}
 const admin=await login('admin','Audit-Test-Password-1234'),users=createPanelUsers({root,bootstrapUsername:'admin'}),state=await users.list();await users.save({revision:state.revision,user:{username:'viewer',name:'Viewer',password:'Viewer-Test-Password-1234',enabled:true,admin:false,permissions:['services.read'],services:['php'],databases:[]}},users.bootstrap());const viewer=await login('viewer','Viewer-Test-Password-1234');
 const created=await(await fetch(base+'/api/mcp/keys',{method:'POST',headers:admin,body:JSON.stringify({name:'Audit key',scopes:['read']})})).json(),bearer={Authorization:'Bearer '+created.token};
 for(const endpoint of ['/api/mcp/audit','/api/mcp/audit/export?format=json']){
  assert.equal((await fetch(base+endpoint)).status,401);assert.equal((await fetch(base+endpoint,{headers:bearer})).status,401);assert.equal((await fetch(base+endpoint,{headers:viewer})).status,403);
 }
 const audit=await(await fetch(base+'/api/mcp/audit',{headers:admin})).json(),data={enabled:false,revision:audit.settings.revision};
 for(const [route,payload]of [['settings',data],['clear',{}]]){
  assert.equal((await fetch(base+'/api/mcp/audit/'+route,{method:'POST',headers:{Cookie:admin.Cookie,'Content-Type':'application/json'},body:JSON.stringify(payload)})).status,403);
  assert.equal((await fetch(base+'/api/mcp/audit/'+route,{method:'POST',headers:viewer,body:JSON.stringify(payload)})).status,403);
  assert.equal((await fetch(base+'/api/mcp/audit/'+route,{method:'POST',headers:bearer,body:JSON.stringify(payload)})).status,401);
  const preview=await fetch(base+'/api/operation-preview',{method:'POST',headers:admin,body:JSON.stringify({route:'/mcp/audit/'+route,data:payload})});assert.equal(preview.status,200);assert.match((await preview.json()).title,/MCP/);
 }
 assert.equal((await fetch(base+'/api/mcp/audit/settings',{method:'POST',headers:admin,body:JSON.stringify(data)})).status,200);
 assert.equal((await fetch(base+'/api/ai/read?resource=updates',{headers:bearer})).status,200);
 assert.equal((await fetch(base+'/api/mcp/audit/settings',{method:'POST',headers:admin,body:JSON.stringify({...data,enabled:true})})).status,409);
 const paused=await(await fetch(base+'/api/mcp/audit',{headers:admin})).json();assert.equal(paused.settings.enabled,false);assert.deepEqual(paused.events,audit.events);
 const archive={at:'2026-01-01T00:00:00.000Z',event:'archived'};await fs.writeFile(path.join(root,'.panel-state/mcp/audit.jsonl.1'),JSON.stringify(archive)+'\n');
 const exported=await fetch(base+'/api/mcp/audit/export?format=json',{headers:admin});assert.equal(exported.status,200);assert.equal(exported.headers.get('cache-control'),'no-store');assert.match(exported.headers.get('content-disposition'),/^attachment; filename="jubart-mcp-audit-/);const exportedText=await exported.text();assert.equal(JSON.parse(exportedText).events[0].event,'archived');assert.ok(!exportedText.includes(created.token));
 const csv=await fetch(base+'/api/mcp/audit/export?format=csv',{headers:admin});assert.match(csv.headers.get('content-type'),/^text\/csv/);assert.ok((await csv.text()).includes('"archived"'));
 assert.equal((await fetch(base+'/api/mcp/audit/export?format=xml',{headers:admin})).status,400);
 assert.equal((await fetch(base+'/api/mcp/audit/clear',{method:'POST',headers:admin,body:'{}'})).status,200);assert.deepEqual((await(await fetch(base+'/api/mcp/audit',{headers:admin})).json()).events,[]);
 assert.equal((await fetch(base+'/api/ai/read?resource=updates',{headers:bearer})).status,200);
});
