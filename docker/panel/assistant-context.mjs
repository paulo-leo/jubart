import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {release,arch} from 'node:os';
import {parseEnv} from './core.mjs';
import {desktopEnvironment} from './desktop-paths.mjs';
import {desktopDirectory} from './public/desktop-paths.js';

export async function assistantFilePath(root,value){return desktopDirectory(value,(await desktopEnvironment(root)).provider).directory;}

export async function assistantContext(root){
 const environment=await desktopEnvironment(root);
 let identity=null,env={};
 for(const file of ['.panel-state/installation.json','.jubart-installation.json']){
  try{const value=JSON.parse(await fs.readFile(path.join(root,file),'utf8'));if(value.version===1&&/^[a-f0-9]{32}$/.test(value.id)){identity=value.id;break;}}
  catch(error){if(!['ENOENT','EACCES'].includes(error.code)&&!(error instanceof SyntaxError))throw error;}
 }
 try{env=parseEnv(await fs.readFile(path.join(root,'.env'),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
 let hostBootIdFingerprint=null;
 try{const boot=(await fs.readFile('/proc/sys/kernel/random/boot_id','utf8')).trim();if(identity&&/^[a-f0-9-]{36}$/i.test(boot))hostBootIdFingerprint=createHash('sha256').update(identity+':'+boot).digest('hex');}catch{}
 return {installationId:identity,serverInstanceId:null,hostBootIdFingerprint,workspace:root,project:env.COMPOSE_PROJECT_NAME||null,runtime:{platform:process.platform,architecture:arch(),kernel:release()},desktop:environment,
  clientLocality:'unverified',directCLI:{requiresClientTerminal:true,verified:false,probe:['jubart','manage','read','environment','--json'],offlineProbe:['jubart','context','--json'],matchFields:['installationId','serverInstanceId','hostBootIdFingerprint'],authority:'Permissões do usuário local, independentes da chave MCP.',rule:'Use context --verify-file para comparar identidade persistida, execução atual e fingerprint do Linux acessível no terminal. localhost, IP privado e túnel SSH não comprovam proximidade. Não use CLI/Bash para contornar uma recusa de permissão MCP.'},
  verificationCommand:['jubart','context','--verify-file','<arquivo JSON de jubart_environment>','--json'],
  skills:{local:['jubart','skill','show','cli'],mcp:['jubart','skill','show','mcp'],deploy:['jubart','skill','show','deploy']},
  examples:[['jubart','app','help'],['jubart','app','update','app2','--domain','erp.localhost','--save-only'],['jubart','manage','help'],['jubart','manage','read','config'],['jubart','password']],
  limitations:['MCP não executa comandos no computador cliente sem uma ferramenta de terminal fornecida por ele.','Windows/macOS usam o launcher para executar no Linux WSL/OrbStack; Bash e métricas representam esse Linux.','Nenhuma senha, token, cookie ou configuração completa do ambiente é retornada.']};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const root=process.argv[2];if(!root||!path.isAbsolute(root))throw new Error();console.log(JSON.stringify(process.argv[3]==='--path'?{path:await assistantFilePath(root,process.argv[4])}:await assistantContext(root)));}
 catch{console.log(JSON.stringify({error:'Não foi possível consultar o contexto local do Jubart.'}));process.exitCode=1;}
}
