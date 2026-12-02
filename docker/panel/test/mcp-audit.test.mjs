import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createMCPAudit} from '../mcp-audit.mjs';
import {createMCPKeys} from '../mcp-keys.mjs';

async function fixture(t,options){const root=await fs.mkdtemp(path.join(os.tmpdir(),'jubart-audit-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return {root,folder:path.join(root,'.panel-state/mcp'),audit:createMCPAudit(root,options)};}
async function contents(exported){let text='';for await(const chunk of exported.stream)text+=chunk;return text;}

test('auditoria grava por padrão; pausa persiste, preserva histórico e permite autenticar/revogar chaves',async t=>{
 const {root,folder,audit}=await fixture(t),keys=createMCPKeys(root),created=await keys.create({name:'Test',scopes:['read']},'admin');
 const before=await keys.auditRead();assert.equal(before.settings.enabled,true);assert.equal(before.events.length,1);
 await audit.configure({enabled:false,revision:before.settings.revision},'admin');
 const restarted=createMCPKeys(root);await restarted.audit({event:'must-not-be-stored'});
 assert.equal((await restarted.authenticate({headers:{authorization:'Bearer '+created.token},socket:{remoteAddress:'test'}})).id,created.key.id);
 await restarted.revoke(created.key.id,'admin');assert.equal(await restarted.isActive(created.key.id),false);
 assert.deepEqual((await restarted.auditRead()).events,before.events);
 assert.equal((await fs.stat(path.join(folder,'audit-settings.json'))).mode&0o777,0o600);
 const paused=await audit.read();await audit.configure({enabled:true,revision:paused.settings.revision},'admin');await restarted.audit({event:'resumed'});
 assert.equal((await restarted.auditList())[0].event,'resumed');assert.equal((await restarted.auditList()).some(event=>event.event==='must-not-be-stored'),false);
});

test('auditoria serializa pausa/limpeza e rejeita edição concorrente ou parâmetros inesperados',async t=>{
 const {audit}=await fixture(t),initial=await audit.read();
 await assert.rejects(audit.configure({enabled:'false',revision:initial.settings.revision},'admin'),error=>error.status===400);
 await assert.rejects(audit.configure({enabled:false,revision:initial.settings.revision,path:'/tmp/other'},'admin'),error=>error.status===400);
 await assert.rejects(audit.clear({all:true}),error=>error.status===400);
 const saving=audit.configure({enabled:false,revision:initial.settings.revision},'admin'),pending=audit.append({event:'after-pause'});await saving;await pending;
 assert.deepEqual((await audit.read()).events,[]);
 await assert.rejects(audit.configure({enabled:true,revision:initial.settings.revision},'admin'),error=>error.status===409);
 assert.equal((await audit.preview('clear',{})).confirmLabel,'Apagar histórico');
});

test('auditoria lista últimos 200 atravessando rotações e exporta todos em ordem cronológica',async t=>{
 const {folder,audit}=await fixture(t);await fs.mkdir(folder,{recursive:true});
 const records=Array.from({length:305},(_,n)=>({at:new Date(1700000000000+n).toISOString(),event:'read',target:String(n),note:n===304?'Ação com acentuação 🐋':''}));
 await fs.writeFile(path.join(folder,'audit.jsonl.1'),records.slice(0,280).map(value=>JSON.stringify(value)).join('\n')+'\n');
 await fs.writeFile(path.join(folder,'audit.jsonl'),records.slice(280).map(value=>JSON.stringify(value)).join('\n')+'\n');
 const current=await audit.read();assert.equal(current.events.length,200);assert.equal(current.events[0].target,'304');assert.equal(current.events.at(-1).target,'105');
 const exported=JSON.parse(await contents(await audit.export('json')));assert.deepEqual(exported.events,records);assert.equal(exported.settings.enabled,true);
 await assert.rejects(audit.export('xml'),error=>error.status===400);
});

test('limpar exclui atuais e cinco arquivos anteriores; preserva chaves, recibos e preferência de gravação',async t=>{
 const {root,folder,audit}=await fixture(t,{rotationBytes:1}),keys=createMCPKeys(root),created=await keys.create({name:'Keep me',scopes:['read']},'admin');
 for(let n=0;n<8;n++)await audit.append({event:'read',target:String(n)});
 await fs.writeFile(path.join(folder,'receipts.json'),'{"keep":true}');
 const settings=(await audit.read()).settings;await audit.configure({enabled:false,revision:settings.revision},'admin');
 const originalKeys=await fs.readFile(path.join(folder,'keys.json'),'utf8');
 assert.equal((await fs.readdir(folder)).filter(name=>/^audit\.jsonl(?:\.[1-5])?$/.test(name)).length,6);
 await audit.clear({});
 assert.equal((await fs.readdir(folder)).filter(name=>/^audit\.jsonl/.test(name)).length,0);
 assert.deepEqual((await audit.read()).events,[]);assert.equal((await audit.read()).settings.enabled,false);
 assert.equal(await fs.readFile(path.join(folder,'keys.json'),'utf8'),originalKeys);assert.equal(await keys.isActive(created.key.id),true);assert.equal(await fs.readFile(path.join(folder,'receipts.json'),'utf8'),'{"keep":true}');
 await audit.clear({});
});

test('exportação é um snapshot: sobrevive à limpeza e não inclui novas gravações',async t=>{
 const {audit}=await fixture(t);await audit.append({event:'original'});
 const saved=await audit.export('json');await audit.append({event:'later'});await audit.clear({});await audit.append({event:'new-history'});
 assert.deepEqual(JSON.parse(await contents(saved)).events.map(event=>event.event),['original']);
 assert.deepEqual((await audit.read()).events.map(event=>event.event),['new-history']);
});

test('CSV escapa aspas, linhas, metadados e fórmulas de planilha; JSON mantém os dados originais',async t=>{
 const {audit}=await fixture(t);await audit.append({event:'read',actor:'=HYPERLINK("bad")',target:'a,"b"\nc',before:{scopes:['read']}});
 const csv=await contents(await audit.export('csv'));assert.ok(csv.startsWith('\uFEFF'));assert.ok(csv.includes('"\'=HYPERLINK(""bad"")"'));assert.ok(csv.includes('"a,""b""\nc"'));assert.ok(csv.includes('""before""'));
 assert.equal(JSON.parse(await contents(await audit.export('json'))).events[0].actor,'=HYPERLINK("bad")');
});

test('auditoria identifica tokens antigos e revogados pelo nome, inclusive nas exportações, sem expor segredos',async t=>{
 const {root,folder}=await fixture(t),keys=createMCPKeys(root),created=await keys.create({name:'Integração produção',scopes:['read']},'admin');
 const archived={at:'2026-01-01T00:00:00.000Z',event:'read',keyId:created.key.id};await fs.writeFile(path.join(folder,'audit.jsonl.1'),JSON.stringify(archived)+'\n');
 await keys.revoke(created.key.id,'admin');await keys.audit({event:'read',keyId:'unknown-key'});await keys.audit({event:'admin-action',actor:'admin'});
 const listed=await keys.auditRead(),identified=listed.events.filter(event=>event.keyId===created.key.id);assert.equal(identified.length,3);assert.ok(identified.every(event=>event.keyName==='Integração produção'));
 assert.equal(listed.events.find(event=>event.keyId==='unknown-key').keyName,undefined);assert.equal(listed.events.find(event=>event.event==='admin-action').actor,'admin');
 const exported=JSON.parse(await contents(await keys.auditExport('json')));assert.equal(exported.events[0].keyName,'Integração produção');
 const csv=await contents(await keys.auditExport('csv'));assert.ok(csv.includes('"keyName"'));assert.ok(csv.includes('"Integração produção"'));
 const disk=await fs.readFile(path.join(folder,'keys.json'),'utf8'),digest=JSON.parse(disk)[0].digest;
 for(const text of [JSON.stringify(listed),JSON.stringify(exported),csv]){assert.ok(!text.includes(created.token));assert.ok(!text.includes(digest));}
});
