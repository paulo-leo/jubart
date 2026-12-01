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
import {createConnectionProfile,encodeConnectionProfile,decodeConnectionProfile} from '../public/mcp-connection-profile.js';

test('conexão exportada usa o Bearer existente; metadados exigem administrador e não retêm o segredo',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'jubart-connection-export-'));
 await fs.writeFile(path.join(root,'.env'),'APP_DOMAIN=localhost\nAPP_DIRECTORY=/projects/main\n');
 let configFails=false;
 const executor=async(_,args)=>{
  if(args.includes('config')&&args.includes('--format')){
   if(configFails)throw new Error('private-docker-config-detail');
   return {stdout:JSON.stringify({name:'my-production',services:{panel:{environment:{PRIVATE_VALUE:'never-send-config'}}}})};
  }
  return {stdout:'[]'};
 };
 const server=createPanel({root,username:'admin',password:'Export-Test-Password-12345',executor});server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await new Promise(resolve=>setTimeout(resolve,100));await fs.rm(root,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port;
 async function login(username,password){const response=await fetch(base+'/api/login',{method:'POST',body:JSON.stringify({username,password})});assert.equal(response.status,200);return {Cookie:response.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':(await response.json()).csrf,'Content-Type':'application/json'};}
 assert.equal((await fetch(base+'/api/mcp/connection-info')).status,401);
 const admin=await login('admin','Export-Test-Password-12345');
 const infoResponse=await fetch(base+'/api/mcp/connection-info',{headers:{Cookie:admin.Cookie,'X-Forwarded-Host':'attacker.example'}});assert.equal(infoResponse.status,200);
 const info=await infoResponse.json();assert.deepEqual(info,{composeProject:'my-production',transport:'streamable-http',path:'/mcp'});
 const users=createPanelUsers({root,bootstrapUsername:'admin'}),userState=await users.list();await users.save({revision:userState.revision,user:{username:'viewer',name:'Viewer',password:'Viewer-Password-Long-123',enabled:true,admin:false,permissions:['services.read'],services:['php'],databases:[]}},users.bootstrap());
 const viewer=await login('viewer','Viewer-Password-Long-123');assert.equal((await fetch(base+'/api/mcp/connection-info',{headers:viewer})).status,403);
 const response=await fetch(base+'/api/mcp/keys',{method:'POST',headers:admin,body:JSON.stringify({name:'Imported tool',scopes:['read'],expiresInDays:30})});assert.equal(response.status,201);const created=await response.json();
 const profile=createConnectionProfile({projectName:'Produção',composeProject:info.composeProject,url:base,...created}),code=encodeConnectionProfile(profile),imported=decodeConnectionProfile(code);
 const bearer={Authorization:'Bearer '+imported.authentication.token};
 assert.equal((await fetch(base+'/api/mcp/connection-info',{headers:bearer})).status,401);
 assert.equal((await fetch(base+'/api/ai/read?resource=updates',{headers:{Authorization:'Bearer '+code}})).status,401);
 const client=new Client({name:'imported-profile',version:'1'});await client.connect(new StreamableHTTPClientTransport(new URL(imported.connection.url),{requestInit:{headers:bearer,redirect:'error'}}));
 try{assert.ok((await client.listTools()).tools.some(tool=>tool.name==='infra_read'));}finally{await client.close();}
 const listed=await(await fetch(base+'/api/mcp/keys',{headers:admin})).json(),audit=await(await fetch(base+'/api/mcp/audit',{headers:admin})).json();
 const saved=await fs.readFile(path.join(root,'.panel-state/mcp/keys.json'),'utf8'),savedAudit=await fs.readFile(path.join(root,'.panel-state/mcp/audit.jsonl'),'utf8');
 for(const text of [JSON.stringify(listed),JSON.stringify(audit),saved,savedAudit]){assert.equal(text.includes(created.token),false);assert.equal(text.includes(code),false);}
 configFails=true;const unavailable=await fetch(base+'/api/mcp/connection-info',{headers:admin});assert.equal(unavailable.status,503);assert.equal((await unavailable.text()).includes('private-docker-config-detail'),false);
 assert.equal((await fetch(base+'/api/ai/read?resource=updates',{headers:bearer})).status,200);
 assert.equal((await fetch(base+'/api/mcp/keys/'+created.key.id+'/revoke',{method:'POST',headers:admin,body:'{}'})).status,200);
 assert.equal((await fetch(base+'/api/ai/read?resource=updates',{headers:bearer})).status,401);
});
