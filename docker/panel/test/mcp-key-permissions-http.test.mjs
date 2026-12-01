import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {once} from 'node:events';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {createPanel} from '../server.mjs';
import {createPanelUsers} from '../panel-users.mjs';

test('permissões da chave: administrador com CSRF edita o mesmo token e o MCP anuncia os novos acessos',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'jubart-key-permissions-http-'));
 await fs.writeFile(path.join(root,'.env'),'APP_DOMAIN=localhost\nAPP_DIRECTORY=/projects/main\n');
 const executor=async(_,args)=>({stdout:args.includes('config')&&args.includes('--format')?JSON.stringify({name:'test',services:{}}):'[]'});
 const server=createPanel({root,username:'admin',password:'Permissions-Test-Password-123',executor});server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await new Promise(resolve=>setTimeout(resolve,100));await fs.rm(root,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port;
 async function login(username,password){const response=await fetch(base+'/api/login',{method:'POST',body:JSON.stringify({username,password})});assert.equal(response.status,200);return {Cookie:response.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':(await response.json()).csrf,'Content-Type':'application/json'};}
 const admin=await login('admin','Permissions-Test-Password-123');
 const created=await(await fetch(base+'/api/mcp/keys',{method:'POST',headers:admin,body:JSON.stringify({name:'Original key',scopes:['read'],expiresInDays:30})})).json();
 const bearer={Authorization:'Bearer '+created.token,'Content-Type':'application/json'},route=base+'/api/mcp/keys/'+created.key.id+'/permissions';
 const change={revision:created.key.revision,scopes:['read','execute'],actions:['jubart.update']};
 assert.equal((await fetch(route,{method:'POST',headers:{Cookie:admin.Cookie,'Content-Type':'application/json'},body:JSON.stringify(change)})).status,403);
 assert.equal((await fetch(route,{method:'POST',headers:bearer,body:JSON.stringify(change)})).status,401);
 const users=createPanelUsers({root,bootstrapUsername:'admin'}),userState=await users.list();await users.save({revision:userState.revision,user:{username:'viewer',name:'Viewer',password:'Viewer-Password-Long-123',enabled:true,admin:false,permissions:['services.read'],services:['php'],databases:[]}},users.bootstrap());
 const viewer=await login('viewer','Viewer-Password-Long-123');assert.equal((await fetch(route,{method:'POST',headers:viewer,body:JSON.stringify(change)})).status,403);
 const preview=await fetch(base+'/api/operation-preview',{method:'POST',headers:admin,body:JSON.stringify({route:'/mcp/keys/'+created.key.id+'/permissions',data:change})});assert.equal(preview.status,200);assert.ok((await preview.json()).summary.some(row=>row[1]==='Original key'));
 const client=new Client({name:'permission-edit',version:'1'});await client.connect(new StreamableHTTPClientTransport(new URL(base+'/mcp'),{requestInit:{headers:bearer}}));t.after(()=>client.close());
 assert.equal((await client.listTools()).tools.some(tool=>tool.name==='jubart_update_execute'),false);
 const granted=await fetch(route,{method:'POST',headers:admin,body:JSON.stringify(change)});assert.equal(granted.status,200);const updated=await granted.json();
 assert.equal(updated.key.id,created.key.id);assert.equal(updated.key.prefix,created.key.prefix);assert.equal(updated.key.expiresAt,created.key.expiresAt);assert.equal('token' in updated,false);assert.equal('digest' in updated.key,false);
 assert.equal((await client.listTools()).tools.some(tool=>tool.name==='jubart_update_execute'),true);
 assert.equal((await fetch(route,{method:'POST',headers:admin,body:JSON.stringify(change)})).status,409);
 const reduced=await fetch(route,{method:'POST',headers:admin,body:JSON.stringify({revision:updated.key.revision,scopes:['read'],actions:[]})});assert.equal(reduced.status,200);const readOnly=await reduced.json();
 assert.equal((await client.listTools()).tools.some(tool=>tool.name==='jubart_update_execute'),false);
 assert.equal((await fetch(base+'/api/ai/read?resource=updates',{headers:bearer})).status,200);
 // Reduzir permissões e revogar continuam disponíveis durante manutenção, sem tocar em containers.
 await fs.mkdir(path.join(root,'.panel-state/panel-maintenance'),{recursive:true});await fs.writeFile(path.join(root,'.panel-state/panel-maintenance/state.json'),JSON.stringify({id:'a'.repeat(32),state:'running',startedAt:new Date().toISOString()}));
 const disabled=await fetch(route,{method:'POST',headers:admin,body:JSON.stringify({revision:readOnly.key.revision,scopes:[],actions:[]})});assert.equal(disabled.status,200);
 assert.equal((await fetch(base+'/api/ai/read?resource=updates',{headers:bearer})).status,403);
 assert.equal((await fetch(base+'/api/mcp/keys/'+created.key.id+'/revoke',{method:'POST',headers:admin,body:'{}'})).status,200);
 assert.equal((await fetch(base+'/api/ai/read?resource=updates',{headers:bearer})).status,401);
 const audit=await(await fetch(base+'/api/mcp/audit',{headers:admin})).json();assert.ok(audit.events.some(event=>event.event==='key.permissions.updated'));assert.equal(JSON.stringify(audit).includes(created.token),false);
});
