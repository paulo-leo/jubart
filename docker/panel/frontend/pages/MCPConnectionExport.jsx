import React,{useEffect,useRef,useState} from 'react';
import {usePanel,Button,IconButton,Field,Modal} from '../ui.jsx';
import {createConnectionProfile,serializeConnectionProfile,encodeConnectionProfile,connectionProfileFilename} from '../../public/mcp-connection-profile.js';

export function MCPConnectionExport({created,address,onClose}){
 const panel=usePanel(),api=panel.api;
 const [show,setShow]=useState(false),[projectName,setProjectName]=useState(''),[composeProject,setComposeProject]=useState(''),[url,setUrl]=useState(address),[metadataError,setMetadataError]=useState(false),[manual,setManual]=useState(null);
 const manualInput=useRef(null);
 useEffect(()=>{
  let disposed=false;
  api('/mcp/connection-info').then(info=>{
   if(disposed)return;
   setComposeProject(value=>value||info.composeProject);
   setProjectName(value=>value||info.composeProject);
  }).catch(()=>{if(!disposed)setMetadataError(true);});
  return ()=>{disposed=true;};
 },[api]);
 let profile,error='';
 try{profile=createConnectionProfile({projectName,composeProject,url,token:created.token,key:created.key});}catch(e){error=e.message;}
 async function copy(text,title){
  try{await navigator.clipboard.writeText(text);setManual(null);panel.notify(title+' copiado.','success');}
  catch{setManual({title,text});requestAnimationFrame(()=>{manualInput.current?.focus();manualInput.current?.select();});}
 }
 async function exportProfile(kind){
  if(!profile)return;
  if(!await panel.confirm({title:kind==='file'?'Exportar conexão MCP?':'Copiar código de conexão?',summary:[['Projeto',profile.project.name],['Destino',profile.connection.url]],execution:kind==='file'?'Baixar um arquivo JSON contendo a chave completa.':'Copiar um código contendo a chave completa e os dados da conexão.',impact:'O conteúdo permite usar as permissões desta chave. Base64 não é criptografia. Guarde em local protegido e compartilhe somente com a ferramenta que vai se conectar.'}))return;
  if(kind==='code'){await copy(encodeConnectionProfile(profile),'Código de conexão');return;}
  const download=URL.createObjectURL(new Blob([serializeConnectionProfile(profile)],{type:'application/json'}));
  const link=document.createElement('a');link.href=download;link.download=connectionProfileFilename(profile);link.click();
  setTimeout(()=>URL.revokeObjectURL(download),1000);
  panel.notify('Arquivo de conexão gerado. Guarde em local protegido.','success');
 }
 return <Modal id="mcp-secret" title="Chave criada · guarde a conexão" onClose={onClose}>
  <p className="muted">Copie a chave ou exporte a conexão completa. A chave só aparece agora; o servidor guarda apenas seu hash.</p>
  <div className="mcp-export-secret"><input id="mcp-created-token" aria-label="Chave de API recém-criada" className="form-control" readOnly type={show?'text':'password'} value={created.token}/><IconButton icon={show?'eye-off':'eye'} label={show?'Ocultar chave':'Exibir chave'} onClick={()=>setShow(value=>!value)}/><IconButton icon="copy" label="Copiar somente a chave" onClick={async()=>{if(await panel.confirm({title:'Copiar chave de API?',execution:'Copiar a chave para a área de transferência.',impact:'Outros programas podem acessar a área de transferência.'}))await copy(created.token,'Chave');}}/></div>
  <div className="mcp-export-fields">
   <Field label="Nome do projeto" value={projectName} maxLength={160} onChange={event=>setProjectName(event.target.value)} placeholder="Meu projeto"/>
   <Field label="Endereço para a conexão" value={url} maxLength={2048} onChange={event=>setUrl(event.target.value)} placeholder="https://painel.exemplo.com" help="Use IP ou domínio com a porta, se necessária. Este endereço deve ser alcançável pela outra ferramenta. Se usa túnel SSH, localhost exige um túnel no computador do cliente."/>
   {metadataError&&<Field label="Identificador do projeto Compose" value={composeProject} maxLength={63} onChange={event=>setComposeProject(event.target.value)} help="Não foi possível consultar o Docker. Informe o nome real do projeto Compose; isso não muda a instalação."/>}
  </div>
  {error&&<p className="muted" role="status">{!projectName||!composeProject?'Informe o projeto e aguarde a identificação da instalação ou preencha-a se a consulta falhar.':error}</p>}
  {profile&&<p className="muted mcp-export-destination">{profile.project.composeProject} · {profile.connection.url}</p>}
  <p className="muted">O arquivo JSON e o código incluem a chave completa, sem criptografia. A ferramenta precisa aceitar o formato de conexão Jubart; o Bearer atual continua funcionando.</p>
  {manual&&<div className="mcp-export-manual"><label>{manual.title} · selecione e use Ctrl+C ou ⌘C<textarea ref={manualInput} className="form-control" rows={4} readOnly spellCheck={false} autoComplete="off" value={manual.text} onFocus={event=>event.target.select()}/></label><Button onClick={()=>setManual(null)}>Ocultar conteúdo</Button></div>}
  <div className="editor-actions"><IconButton icon="download" label="Baixar conexão JSON" disabled={!profile} onClick={()=>exportProfile('file')}/><IconButton icon="copy" label="Copiar código de conexão" disabled={!profile} onClick={()=>exportProfile('code')}/><Button icon="check" primary onClick={onClose}>Já guardei</Button></div>
 </Modal>;
}
