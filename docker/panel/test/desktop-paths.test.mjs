import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {desktopDirectory,desktopGuidance} from '../public/desktop-paths.js';
import {desktopEnvironment,resolveDesktopDirectory,normalizeDesktopDirectories} from '../desktop-paths.mjs';
import {prepareQuickStart} from '../quick-start.mjs';
import {parseEnv} from '../core.mjs';

async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'jubart-desktop-paths-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}

test('pastas do computador: converte Windows e macOS preservando espaços, Unicode e o apontamento Linux',()=>{
 for(const [provider,value,expected] of [
  ['wsl','C:\\Users\\Paulo\\Meus Projetos\\ação','/mnt/c/Users/Paulo/Meus Projetos/ação'],
  ['wsl','D:/work/projeto','/mnt/d/work/projeto'],
  ['wsl','/mnt/d/work/projeto','/mnt/d/work/projeto'],
  ['orbstack','/Users/paulo/Projects/app','/mnt/mac/Users/paulo/Projects/app'],
  ['orbstack','/Volumes/Trabalho/app','/mnt/mac/Volumes/Trabalho/app'],
  ['orbstack','/mnt/mac/Users/paulo/Projects/app','/mnt/mac/Users/paulo/Projects/app'],
  ['orbstack','/home/jubart/project','/home/jubart/project'],
  ['linux','/Users/existing-linux-project','/Users/existing-linux-project'],
  ['linux','./projects/my-app','./projects/my-app']
 ])assert.equal(desktopDirectory(value,provider).directory,expected);
 assert.equal(desktopDirectory('C:\\Users\\Paulo\\app','wsl').shared,true);
 assert.equal(desktopDirectory('/home/jubart/project','orbstack').shared,false);
 assert.equal(desktopGuidance('linux'),null);
});

test('não interpreta shell, caminhos de dispositivos/UNC ou escapes de uma unidade compartilhada',()=>{
 for(const value of ['C:relative','\\\\server\\share','\\\\?\\C:\\path','C:\\app\\..\\other','C:\\app:file','C:/app/./file','C:\\app\nnext','C:\\app$HOME','C:\\app`command`'])assert.throws(()=>desktopDirectory(value,'wsl'));
 for(const value of ['/Users/paulo/../root','/mnt/mac/../etc','/mnt/c/../etc'])assert.throws(()=>desktopDirectory(value,value.includes('/mnt/c')?'wsl':'orbstack'));
 assert.throws(()=>desktopDirectory('C:/Users/Paulo/app','linux'),/WSL/);
 assert.throws(()=>desktopDirectory('C:/Users/Paulo/app','orbstack'),/WSL/);
});

test('metadado local identifica desktop no container; instalações anteriores usam o kernel sem exigir alteração',async t=>{
 const root=await fixture(t);
 assert.equal((await desktopEnvironment(root,{kernel:'6.8.0-generic'})).provider,'linux');
 assert.equal((await desktopEnvironment(root,{kernel:'6.6.87.2-microsoft-standard-WSL2'})).provider,'wsl');
 assert.equal((await desktopEnvironment(root,{kernel:'6.14.8-orbstack'})).provider,'orbstack');
 await fs.writeFile(path.join(root,'.desktop-provider'),'jubart-desktop-v1:orbstack\n');
 assert.equal((await desktopEnvironment(root,{kernel:'6.8.0-generic'})).guidance.shareRoot,'/mnt/mac');
});

test('resolução verifica a pasta compartilhada sem criar arquivos, sem redirecionar cadastros já salvos',async t=>{
 const root=await fixture(t),environment={provider:'wsl'},calls=[];
 const resolved=await resolveDesktopDirectory(root,'C:\\Users\\Paulo\\app',{environment,stat:async value=>{calls.push(value);return {isDirectory:()=>true};}});
 assert.equal(resolved.directory,'/mnt/c/Users/Paulo/app');assert.deepEqual(calls,['/mnt/c/Users/Paulo/app']);
 await assert.rejects(resolveDesktopDirectory(root,'D:/missing/app',{environment,stat:async()=>{throw new Error('private host details');}}),error=>error.status===400&&error.message.includes('PANEL_PROJECTS_DIRECTORY')&&!error.message.includes('private host details'));
 await assert.rejects(resolveDesktopDirectory(root,'D:/not-directory',{environment,stat:async()=>({isDirectory:()=>false})}));
 assert.deepEqual(await fs.readdir(root),[]);
 await fs.writeFile(path.join(root,'.desktop-provider'),'jubart-desktop-v1:orbstack');
 const existing={applications:[{id:'main',directory:'/Users/paulo/existing'}]},next=structuredClone(existing);
 assert.deepEqual(await normalizeDesktopDirectories(root,next,existing),existing);
 assert.equal(await fs.readFile(path.join(root,'.desktop-provider'),'utf8'),'jubart-desktop-v1:orbstack');
});

test('instalação nova compartilha pastas do computador, preserva escolhas existentes e não cria diretórios no host físico',async t=>{
 for(const provider of ['orbstack','wsl']){
  const root=await fixture(t),desktop={provider,guidance:desktopGuidance(provider)},probes=[];
  await fs.copyFile(new URL('../../../.env.example',import.meta.url),path.join(root,'.env.example'));
  await prepareQuickStart(root,{desktop,stat:async directory=>{probes.push(directory);return {isDirectory:()=>true};}});
  const before=await fs.readFile(path.join(root,'.env'),'utf8'),env=parseEnv(before);
  assert.equal(env.PANEL_PROJECTS_DIRECTORY,desktop.guidance.shareRoot);assert.deepEqual(probes,[desktop.guidance.shareRoot]);
  await assert.rejects(fs.access(path.join(root,'projects')));
  await prepareQuickStart(root,{desktop,stat:async()=>{throw new Error('não deve reconfigurar');}});
  assert.equal(await fs.readFile(path.join(root,'.env'),'utf8'),before);
 }
 const root=await fixture(t);await fs.copyFile(new URL('../../../.env.example',import.meta.url),path.join(root,'.env.example'));
 await assert.rejects(prepareQuickStart(root,{desktop:{provider:'orbstack',guidance:desktopGuidance('orbstack')},stat:async()=>{throw new Error('missing');}}),/Compartilhamento/);
 await assert.rejects(fs.access(path.join(root,'.env')));
});
