import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {assistantContext,assistantFilePath} from '../assistant-context.mjs';
import {initializeLocalConfig} from '../local-config.mjs';

test('identidade persiste sem revelar credenciais e o contexto offline nunca afirma localidade',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'jubart-assistant-context-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 await fs.writeFile(path.join(root,'.env'),'COMPOSE_PROJECT_NAME=my-project\nPANEL_PASSWORD=never-send-password\nPANEL_VAULT_KEY=never-send-vault\n');
 const empty=await assistantContext(root);assert.equal(empty.installationId,null);await assert.rejects(fs.access(path.join(root,'.panel-state/installation.json')));
 await initializeLocalConfig(root);const before=await fs.readFile(path.join(root,'.panel-state/installation.json'),'utf8');await initializeLocalConfig(root);assert.equal(await fs.readFile(path.join(root,'.panel-state/installation.json'),'utf8'),before);
 assert.deepEqual(JSON.parse(await fs.readFile(path.join(root,'.jubart-installation.json'),'utf8')),JSON.parse(before));
 assert.equal((await fs.stat(path.join(root,'.jubart-installation.json'))).mode&0o777,0o644);
 assert.equal((await fs.stat(path.join(root,'.panel-state'))).mode&0o777,0o700);
 await fs.writeFile(path.join(root,'.desktop-provider'),'jubart-desktop-v1:wsl');
 const context=await assistantContext(root);assert.match(context.installationId,/^[a-f0-9]{32}$/);assert.equal(context.serverInstanceId,null);assert.equal(context.project,'my-project');assert.equal(context.desktop.provider,'wsl');assert.equal(context.directCLI.verified,false);assert.equal(context.clientLocality,'unverified');
 assert.deepEqual(context.directCLI.matchFields,['installationId','serverInstanceId','hostBootIdFingerprint']);assert.match(context.hostBootIdFingerprint,/^[a-f0-9]{64}$/);assert.doesNotMatch(JSON.stringify(context),/never-send/);assert.equal((await fs.stat(path.join(root,'.panel-state/installation.json'))).mode&0o777,0o600);
 assert.equal(await assistantFilePath(root,'C:\\Users\\Paulo\\Projects\\ambiente-mcp.json'),'/mnt/c/Users/Paulo/Projects/ambiente-mcp.json');
 await fs.writeFile(path.join(root,'.desktop-provider'),'jubart-desktop-v1:orbstack');
 assert.equal(await assistantFilePath(root,'/Users/paulo/Projects/ambiente-mcp.json'),'/mnt/mac/Users/paulo/Projects/ambiente-mcp.json');
});
