import fs from 'node:fs/promises';
import path from 'node:path';
import {release} from 'node:os';
import {desktopDirectory,desktopGuidance} from './public/desktop-paths.js';

export async function desktopEnvironment(root,{kernel=release(),readFile=fs.readFile}={}){
 let marker='';try{marker=(await readFile(path.join(root,'.desktop-provider'),'utf8')).trim();}catch(error){if(error.code!=='ENOENT')throw error;}
 const provider=marker==='jubart-desktop-v1:orbstack'?'orbstack':marker==='jubart-desktop-v1:wsl'?'wsl':/microsoft|wsl/i.test(kernel)?'wsl':/orb/i.test(kernel)?'orbstack':'linux';
 return {provider,guidance:desktopGuidance(provider)};
}
export async function resolveDesktopDirectory(root,value,{environment,stat=fs.stat}={}){
 const context=environment||await desktopEnvironment(root),result=desktopDirectory(value,context.provider);
 if(result.shared){
  let available=false;try{available=(await stat(result.directory)).isDirectory();}catch{}
  if(!available)throw Object.assign(new Error('Pasta compartilhada indisponível: '+result.directory+'. Verifique o compartilhamento/permissões do '+(context.provider==='orbstack'?'OrbStack':'WSL')+' e se PANEL_PROJECTS_DIRECTORY abrange essa pasta. Recrie somente o painel após ajustar o compartilhamento. Nenhuma pasta foi criada.'),{status:400});
 }
 return {...result,provider:context.provider};
}
export async function normalizeDesktopDirectories(root,config,current){
 const environment=await desktopEnvironment(root);
 for(const app of config.applications||[]){
  if(current?.applications?.some(previous=>previous.id===app.id&&previous.directory===app.directory))continue;
  app.directory=(await resolveDesktopDirectory(root,app.directory,{environment})).directory;
 }
 return config;
}
