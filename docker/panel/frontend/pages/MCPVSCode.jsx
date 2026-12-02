import React from 'react';
import {Button,Icon,Field} from '../ui.jsx';

export const officialExtension={
 name:'Jubart Connect',id:'jubart-connect.jubart-connect',
 url:'https://marketplace.visualstudio.com/items?itemName=jubart-connect.jubart-connect'
};
const features=[
 ['services','Sua infraestrutura no editor','Serviços, aplicações, logs e métricas em um só lugar.'],
 ['metrics','Incidentes em tempo real','Monitoramento e eventos SSE das instalações conectadas.'],
 ['shield','Ações com prévia','Confirmação e histórico, conforme as permissões da chave.'],
 ['databases','SQL somente leitura','Conexões salvas e consultas autorizadas, sem liberar escrita.'],
 ['mcp','IA quando você quiser','Integrações com Codex e Claude Code. A gestão não exige um modelo de IA.'],
 ['key','Várias instalações','Perfis por servidor e credenciais no SecretStorage do VS Code.']
];

export function MCPVSCode({onCreate,onManual,address,onAddressChange,endpoint,valid,CopyAction}){
 return <div className="mcp-extension-workspace" id="mcp-extension-workspace">
  <section className="mcp-extension-overview card" aria-label="Extensão oficial Jubart Connect">
   <div className="mcp-extension-intro"><div className="mcp-extension-brand"><span className="mcp-extension-logo"><img src="/whale.svg" alt="" width="62" height="62"/></span><div><span className="mcp-extension-official"><Icon name="shield"/> Extensão oficial para VS Code</span><h3>{officialExtension.name}</h3></div></div><p>Leve o Jubart para o seu editor.<br/><strong>Monitore, consulte e opere sem trocar de janela.</strong></p><div className="mcp-extension-links"><a className="mcp-marketplace-link" href={officialExtension.url} target="_blank" rel="noreferrer"><Icon name="download"/> Instalar pelo Marketplace <span aria-hidden="true">↗</span></a><button type="button" className="mcp-text-link" onClick={onManual}>Prefiro configurar manualmente <span aria-hidden="true">→</span></button></div><div className="mcp-extension-platforms"><span>Linux</span><span>Windows</span><span>macOS</span><span className="mcp-extension-optional">IA opcional</span></div></div>
   <div className="mcp-extension-features">{features.map(([icon,title,description])=><article key={title}><span className="mcp-extension-feature-icon"><Icon name={icon}/></span><div><h4>{title}</h4><p>{description}</p></div></article>)}</div>
   <footer><Icon name="help"/><span>Os recursos disponíveis dependem da versão do Jubart e das permissões da sua chave. O servidor continua executando em Linux.</span></footer>
  </section>
  <aside className="mcp-extension-onboarding card" aria-label="Começar com o Jubart Connect">
   <div className="mcp-extension-onboarding-title"><span className="mcp-kicker">DO PAINEL AO EDITOR</span><h3>Três passos. Uma conexão.</h3></div>
   <ol className="mcp-onboarding-steps">
    <li><span className="mcp-step-index">01</span><div><h4>Instale o Jubart Connect</h4><p>Abra o Marketplace e instale a extensão no VS Code.</p><a href={officialExtension.url} target="_blank" rel="noreferrer">Abrir extensão oficial <span aria-hidden="true">↗</span></a></div></li>
    <li><span className="mcp-step-index">02</span><div><h4>Escolha o acesso</h4><p>Use uma chave existente ou crie uma com as ações que deseja permitir.</p><Button icon="key" onClick={onCreate}>Criar chave</Button></div></li>
    <li><span className="mcp-step-index">03</span><div><h4>Adicione seu servidor</h4><p>No VS Code, execute <strong>Jubart: Abrir painel</strong> e escolha <strong>Adicionar servidor</strong>.</p><Field label="Endereço do painel" value={address} onChange={event=>onAddressChange(event.target.value)} placeholder="https://painel.exemplo.com"/>{!valid&&<p className="mcp-validation" role="alert">Use uma URL HTTP/HTTPS sem caminho, credenciais ou parâmetros.</p>}<div className="mcp-extension-endpoint"><code>{endpoint}</code><CopyAction text={endpoint} label="Copiar endpoint para o Jubart Connect" disabled={!valid}/></div><p className="mcp-extension-key-note">Cole essa URL e sua chave na extensão. Com túnel SSH, mantenha o túnel aberto.</p></div></li>
   </ol>
  </aside>
 </div>;
}
