import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {atomicWrite} from './core.mjs';

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const revision=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const defaults={enabled:true,updatedAt:null,updatedBy:null};
const csv=value=>{let text=typeof value==='object'&&value!==null?JSON.stringify(value):String(value??'');if(/^[=+\-@\t\r]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';};

// A single queue orders appends, rotation, settings and deletion. Exports open a
// bounded snapshot on that queue, then stream independently of future writes.
export function createMCPAudit(root,{rotationBytes=10*1024*1024}={}){
 const directory=path.join(root,'.panel-state/mcp'),file=path.join(directory,'audit.jsonl'),settingsFile=path.join(directory,'audit-settings.json');
 const files=[file,...Array.from({length:5},(_,i)=>file+'.'+(i+1))];
 let writes=Promise.resolve();
 const serial=fn=>{const result=writes.then(fn);writes=result.catch(()=>{});return result;};
 async function settings(){
  let value;try{value=JSON.parse(await fs.readFile(settingsFile,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;value={...defaults};}
  if(typeof value.enabled!=='boolean')fail('Configuração de auditoria inválida.',500);
  return {...value,revision:revision(value)};
 }
 async function validateSettings(data){
  if(!data||Array.isArray(data)||typeof data!=='object'||Object.keys(data).some(key=>!['enabled','revision'].includes(key))||typeof data.enabled!=='boolean'||typeof data.revision!=='string')fail('Configuração de auditoria inválida.');
  const current=await settings();if(data.revision!==current.revision)fail('Configuração de auditoria alterada. Atualize a tela e tente novamente.',409);return current;
 }
 function validateClear(data){if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).length)fail('Parâmetros de limpeza inválidos.');}
 async function snapshot(){
  const handles=[];
  try{for(const name of [...files].reverse()){
   let handle;try{handle=await fs.open(name,constants.O_RDONLY|constants.O_NOFOLLOW);}catch(error){if(error.code==='ENOENT')continue;throw error;}
   const item={handle,size:0};handles.push(item);const stat=await handle.stat();if(!stat.isFile())fail('Arquivo de auditoria inválido.',500);item.size=stat.size;
  }return {handles,settings:await settings(),exportedAt:new Date().toISOString()};}
  catch(error){await Promise.allSettled(handles.map(item=>item.handle.close()));throw error;}
 }
 const close=saved=>Promise.allSettled(saved.handles.map(item=>item.handle.close()));
 async function* entries(saved){
  try{for(const {handle,size}of saved.handles){
   if(!size)continue;
   const stream=handle.createReadStream({start:0,end:size-1,autoClose:false}),lines=createInterface({input:stream,crlfDelay:Infinity});
   try{for await(const line of lines)if(line.trim())yield JSON.parse(line);}
   finally{lines.close();stream.destroy();}
  }}finally{await close(saved);}
 }
 async function recent(saved){
  const events=[];
  try{for(const {handle,size}of [...saved.handles].reverse()){
   // Read from the end, avoiding a full scan of each 10 MiB file on every poll.
   let start=size,parts=[],newlines=0;
   while(start>0&&newlines<=200-events.length){const length=Math.min(start,65536),buffer=Buffer.alloc(length);start-=length;const {bytesRead}=await handle.read(buffer,0,length,start);const part=buffer.subarray(0,bytesRead);parts.unshift(part);for(const byte of part)if(byte===10)newlines++;}
   let lines=Buffer.concat(parts).toString('utf8').split('\n');if(start>0)lines.shift();
   const tail=lines.filter(line=>line.trim()).slice(-(200-events.length)).map(line=>JSON.parse(line)).reverse();events.push(...tail);if(events.length>=200)break;
  }return events;}finally{await close(saved);}
 }
 return {
  append(event){return serial(async()=>{
   if(!(await settings()).enabled)return;
   await fs.mkdir(directory,{recursive:true,mode:0o700});
   const stat=await fs.stat(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
   if(stat?.size>rotationBytes){for(let i=4;i>=1;i--)await fs.rename(file+'.'+i,file+'.'+(i+1)).catch(error=>{if(error.code!=='ENOENT')throw error;});await fs.rename(file,file+'.1');}
   await fs.appendFile(file,JSON.stringify({at:new Date().toISOString(),...event})+'\n',{mode:0o600});
  });},
  async read(){const saved=await serial(snapshot);return {events:await recent(saved),settings:saved.settings,limit:200};},
  async list(){return (await this.read()).events;},
  configure(data,actor){return serial(async()=>{const current=await validateSettings(data);if(current.enabled===data.enabled)return {settings:current,changed:false};const value={enabled:data.enabled,updatedAt:new Date().toISOString(),updatedBy:actor};await fs.mkdir(directory,{recursive:true,mode:0o700});await atomicWrite(settingsFile,JSON.stringify(value,null,2)+'\n');return {settings:{...value,revision:revision(value)},changed:true};});},
  clear(data){return serial(async()=>{validateClear(data);const current=await settings();for(const name of files)await fs.unlink(name).catch(error=>{if(error.code!=='ENOENT')throw error;});return {cleared:true,settings:current};});},
  preview(action,data){return serial(async()=>{
   if(action==='settings')await validateSettings(data);else if(action==='clear')validateClear(data);else fail('Ação de auditoria inválida.');
   const clearing=action==='clear',enabled=data.enabled;
   return {title:clearing?'Apagar todo o histórico MCP?':enabled?'Ativar o armazenamento de auditoria MCP?':'Desativar o armazenamento de auditoria MCP?',tone:clearing||!enabled?'danger':undefined,confirmLabel:clearing?'Apagar histórico':'Confirmar',summary:[['Área','Auditoria MCP'],['Ação',clearing?'Excluir registros atuais e arquivos anteriores':enabled?'Gravar novos eventos':'Parar de gravar novos eventos']],execution:clearing?'Excluir somente audit.jsonl e suas cinco cópias de rotação desta instalação.':'Salvar a preferência de armazenamento para todas as chaves MCP desta instalação.',commands:[{kind:'internal',text:clearing?'Remover apenas os arquivos de histórico MCP. Preservar chaves, permissões, configuração de gravação e recibos.':'Atualizar .panel-state/mcp/audit-settings.json. Preservar o histórico existente.'}],impact:clearing?'Esta exclusão não pode ser desfeita. Exporte antes se precisar de uma cópia. Se a gravação estiver ativa, novos eventos voltarão a aparecer. Exportações já iniciadas podem concluir com a cópia aberta. Não apaga outras auditorias do painel.':enabled?'Novos eventos voltarão a ser armazenados. Eventos ocorridos durante a pausa não serão recuperados.':'Novos eventos MCP, inclusive consultas e execuções, deixarão de ser registrados. O histórico existente continuará disponível. As permissões, operações, recibos e demais auditorias do painel permanecem ativos.'};
  });},
  async export(format,decorate=event=>event){
   if(!['json','csv'].includes(format))fail('Formato de exportação inválido. Use json ou csv.');
   const saved=await serial(snapshot),columns=['at','event','keyId','keyName','actor','action','resource','target','state'];
   async function* stream(){
    const rows=entries(saved);try{
     if(format==='json'){yield '{"exportedAt":'+JSON.stringify(saved.exportedAt)+',"settings":'+JSON.stringify(saved.settings)+',"events":[';let comma='';for await(const row of rows){yield comma+JSON.stringify(decorate(row));comma=',';}yield ']}\n';}
     else{yield '\uFEFF'+[...columns,'details'].map(csv).join(',')+'\r\n';for await(const row of rows){const event=decorate(row),details=Object.fromEntries(Object.entries(event).filter(([key])=>!columns.includes(key)));yield [...columns.map(key=>event[key]),details].map(csv).join(',')+'\r\n';}}
    }finally{await rows.return();await close(saved);}
   }
   return {stream:stream(),close:()=>close(saved),filename:'jubart-mcp-audit-'+saved.exportedAt.replaceAll(/[:.]/g,'-')+'.'+format,contentType:format==='json'?'application/json; charset=utf-8':'text/csv; charset=utf-8'};
  }
 };
}
