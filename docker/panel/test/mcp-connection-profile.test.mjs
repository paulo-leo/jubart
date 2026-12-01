import test from 'node:test';
import assert from 'node:assert/strict';
import {createConnectionProfile,serializeConnectionProfile,encodeConnectionProfile,decodeConnectionProfile,connectionEndpoint,connectionProfileFilename,connectionProfilePrefix} from '../public/mcp-connection-profile.js';

const id='0123456789abcdef',token=`ic_mcp_${id}_${'s'.repeat(43)}`;
const input={projectName:'Produção · São Paulo 🐳',composeProject:'jubart_prod-1',url:'https://painel.example:9443',token,key:{id,name:'Assistente de operações',expiresAt:'2027-02-01T00:00:00.000Z'},createdAt:'2026-12-01T10:00:00.000Z'};
const profile=()=>createConnectionProfile(input);
const jsonCode=value=>connectionProfilePrefix+Buffer.from(JSON.stringify(value)).toString('base64url');

test('perfil de conexão: JSON e código transportam Unicode, projeto, endpoint e a chave original',()=>{
 const original=profile(),json=serializeConnectionProfile(original),code=encodeConnectionProfile(original);
 assert.deepEqual(decodeConnectionProfile(json),original);assert.deepEqual(decodeConnectionProfile(code),original);
 assert.equal(original.connection.url,'https://painel.example:9443/mcp');assert.equal(original.authentication.token,token);
 assert.ok(code.startsWith(connectionProfilePrefix));assert.match(code,/^[A-Za-z0-9_.-]+$/);
 assert.ok(json.includes('São Paulo 🐳'));assert.equal(connectionProfileFilename(original),`jubart-jubart_prod-1-${id}.mcp.json`);
 const restored=decodeConnectionProfile(code);restored.project.name='Outro';assert.equal(original.project.name,input.projectName);
});

test('endpoint aceita IP, IPv6, domínio e porta sem inventar acesso HTTPS',()=>{
 for(const [address,expected] of [
  ['http://187.0.0.2:9090','http://187.0.0.2:9090/mcp'],
  ['http://localhost:9090/mcp/','http://localhost:9090/mcp'],
  ['https://[2001:db8::1]:9443/mcp','https://[2001:db8::1]:9443/mcp'],
  [' https://painel.example/ ','https://painel.example/mcp']
 ])assert.equal(connectionEndpoint(address),expected);
});

test('endpoint rejeita credenciais, esquemas indevidos, caminhos, controles e parâmetros',()=>{
 for(const url of [null,{},'','file:///tmp/mcp','javascript:alert(1)','//example/mcp','https:example','https://user:password@example/mcp','https://example/other','https://example/?token=secret','https://example/#secret','https://example/?','https://example/#','https://example\\other/mcp','https://exam\nple/mcp','http://:9090','https://example:99999'])assert.throws(()=>createConnectionProfile({...input,url}),error=>!error.message.includes(token));
});

test('decoder recusa versão, transporte, chave, datas e estruturas inválidas sem repetir segredos',()=>{
 const original=profile();
 const invalid=[null,[],{}, {...original,version:2},{...original,format:'other'}, {...original,project:null}, {...original,project:{...original.project,composeProject:'../../private'}}, {...original,project:{...original.project,name:'bad\u0000name'}}, {...original,connection:{...original.connection,transport:'stdio'}}, {...original,authentication:{type:'bearer',token:'untrusted-secret'}}, {...original,authentication:{type:'basic',token}}, {...original,key:{...original.key,id:'f'.repeat(16)}}, {...original,key:{...original.key,expiresAt:'2027-02-30T00:00:00.000Z'}}, {...original,createdAt:'next week'}];
 for(const value of invalid)for(const encoded of [JSON.stringify(value),jsonCode(value)])assert.throws(()=>decodeConnectionProfile(encoded),error=>!error.message.includes(token)&&!error.message.includes('untrusted-secret'));
 assert.throws(()=>decodeConnectionProfile('{"secret":"'+token+'" invalid}'),error=>!error.message.includes(token));
});

test('decoder limita tamanho e rejeita Base64 e UTF-8 malformados',()=>{
 for(const value of [null,{},' '.repeat(32769),'é'.repeat(8193),connectionProfilePrefix,connectionProfilePrefix+'a',connectionProfilePrefix+'a===',connectionProfilePrefix+'a*b',connectionProfilePrefix+Buffer.from([0xff,0xff]).toString('base64url'),connectionProfilePrefix+Buffer.alloc(16385,32).toString('base64url'),'jubart-connect-v2.'+Buffer.from('{}').toString('base64url')])assert.throws(()=>decodeConnectionProfile(value));
 const canonical=encodeConnectionProfile(profile());assert.throws(()=>decodeConnectionProfile(canonical+'='));
});

test('metadados importados não fornecem permissões, comandos ou campos de autenticação arbitrários',()=>{
 const original=profile(),untrusted={...original,scopes:['admin'],actions:['everything'],command:'run',__proto__:{polluted:true},authentication:{...original.authentication,headers:{Authorization:'changed'}},connection:{...original.connection,command:'docker stop'}};
 assert.deepEqual(decodeConnectionProfile(JSON.stringify(untrusted)),original);
 assert.equal({}.polluted,undefined);assert.equal('scopes' in original,false);
});
