import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createPanel} from '../server.mjs';
import {createPanelUsers} from '../panel-users.mjs';

test('painel apresenta instruções do OrbStack, resolve sem alterações e não salva pasta compartilhada inacessível',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'jubart-desktop-http-'));
 await fs.writeFile(path.join(root,'.env'),'APP_DIRECTORY=./app\nAPP_DOMAIN=localhost\nPANEL_PROJECTS_DIRECTORY=/home/jubart/projects\n');
 await fs.writeFile(path.join(root,'.desktop-provider'),'jubart-desktop-v1:orbstack');
 const calls=[],executor=async(_,args)=>{calls.push(args);return {stdout:args.includes('config')&&args.includes('--format')?'{}':'[]'};};
 const server=createPanel({root,username:'admin',password:'Desktop-Path-Test-Password-123',executor});server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await new Promise(resolve=>setTimeout(resolve,100));await fs.rm(root,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port;
 async function login(username,password){const response=await fetch(base+'/api/login',{method:'POST',body:JSON.stringify({username,password})});assert.equal(response.status,200);return {Cookie:response.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':(await response.json()).csrf,'Content-Type':'application/json'};}
 assert.equal((await fetch(base+'/api/desktop/environment')).status,401);
 const admin=await login('admin','Desktop-Path-Test-Password-123');
 const environment=await(await fetch(base+'/api/desktop/environment',{headers:admin})).json();assert.equal(environment.provider,'orbstack');assert.equal(environment.guidance.shareRoot,'/mnt/mac');assert.equal(environment.panelProjectsDirectory,'/home/jubart/projects');
 const users=createPanelUsers({root,bootstrapUsername:'admin'}),state=await users.list();await users.save({revision:state.revision,user:{username:'viewer',name:'Viewer',password:'Viewer-Password-Long-123',enabled:true,admin:false,permissions:['services.read'],services:['php'],databases:[]}},users.bootstrap());
 const viewer=await login('viewer','Viewer-Password-Long-123');assert.equal((await fetch(base+'/api/desktop/environment',{headers:viewer})).status,403);
 const route=base+'/api/desktop/resolve-directory',body=JSON.stringify({directory:'/tmp/projects'});
 assert.equal((await fetch(route,{method:'POST',headers:{Cookie:admin.Cookie,'Content-Type':'application/json'},body})).status,403);
 const resolved=await fetch(route,{method:'POST',headers:admin,body});assert.equal(resolved.status,200);assert.equal((await resolved.json()).directory,'/tmp/projects');
 const saved=await(await fetch(base+'/api/config',{headers:admin})).json(),before=await fs.readFile(path.join(root,'config/apps.json'),'utf8');
 saved.config.applications[0].directory='/Users/jubart-path-test-folder-that-does-not-exist/app';
 const update=await fetch(base+'/api/config',{method:'PUT',headers:admin,body:JSON.stringify(saved)});assert.equal(update.status,400);assert.match((await update.json()).error,/PANEL_PROJECTS_DIRECTORY/);
 assert.equal(await fs.readFile(path.join(root,'config/apps.json'),'utf8'),before);
 assert.equal(calls.some(args=>args.some(arg=>['up','stop','restart','rm'].includes(arg))),false);
});
