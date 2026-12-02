import React from 'react';
import './desktop-directory.css';
import {Field} from '../ui.jsx';
import {desktopDirectory,desktopGuidance} from '../../public/desktop-paths.js';

export function DesktopDirectoryField({value,onChange,environment}){
 const guidance=environment?.guidance;
 let preview=null,error='';try{preview=desktopDirectory(value,environment?.provider||'linux');}catch(e){if(value)error=e.message;}
 return <div className="desktop-directory-field">
  <Field label={guidance?'Pasta no '+(environment.provider==='orbstack'?'macOS':'Windows / Linux'):'Diretório no host'} name="directory" value={value} onChange={onChange} required placeholder={guidance?.example} help="Alterar o apontamento não move arquivos. Salve as configurações antes de editar o .env de outra pasta."/>
  {guidance&&<p className="desktop-directory-note">{guidance.message}</p>}
  {preview?.converted&&<p className="desktop-directory-note">Docker usará: <code>{preview.directory}</code></p>}
  <details className="desktop-directory-guide" data-directory-sharing-help>
   <summary>Windows ou macOS? Veja como informar a pasta</summary>
   <div className="desktop-directory-instructions">
    <p>O caminho precisa estar acessível no <strong>Linux que executa o Docker</strong>. Os arquivos podem continuar no computador quando há compartilhamento com WSL ou OrbStack.</p>
    {environment?.provider==='linux'&&<p className="desktop-directory-current">Este Jubart está em Linux. Uma pasta de outro Windows/Mac precisa estar montada neste servidor antes de ser usada. Informar o caminho do computador no navegador não disponibiliza seus arquivos ao servidor.</p>}
    {['orbstack','wsl'].map(provider=>{const help=desktopGuidance(provider);return <section key={provider}><strong>{help.title}</strong><p>Informe <code>{help.example}</code>.</p><p>O Docker lê <code>{help.linuxExample}</code>.</p><p>{provider==='orbstack'?'O OrbStack compartilha o Mac por /mnt/mac. Confira as permissões de arquivos do OrbStack no macOS; discos em /Volumes precisam estar montados.':'A unidade Windows precisa estar montada no WSL. C: usa /mnt/c e D: usa /mnt/d por padrão. Para automount personalizado ou rede, informe o caminho Linux já montado.'}</p><a href={help.documentation} target="_blank" rel="noreferrer">Documentação do {provider==='orbstack'?'OrbStack':'WSL'}</a></section>;})}
    <section><strong>Dar acesso ao painel</strong><p>Compartilhamento atual: <code>{environment?.panelProjectsDirectory||'consulte PANEL_PROJECTS_DIRECTORY no .env da infraestrutura'}</code>. A pasta da aplicação precisa estar dentro desse compartilhamento.</p><p>Nas instalações desktop, configure <code>PANEL_PROJECTS_DIRECTORY</code> com <code>/mnt/mac</code> para OrbStack ou <code>/mnt</code> para WSL; prefira uma subpasta de projetos para limitar o acesso. Depois, no Linux do Jubart e na pasta da infraestrutura, recrie somente o painel:</p><code className="desktop-directory-command">docker compose up -d --no-deps panel</code><p>A recriação interrompe brevemente o painel. Alterar o campo não copia arquivos, não monta discos nem altera permissões do computador. Bancos e volumes continuam no Linux.</p></section>
   </div>
  </details>
  {error&&<p className="muted" role="status">{error}</p>}
 </div>;
}
