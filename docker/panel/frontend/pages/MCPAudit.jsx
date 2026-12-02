import React,{useState} from 'react';
import {usePanel,useResource,Load,Section,IconButton,SwitchField,Icon,Table,Badge,date} from '../ui.jsx';

export function MCPAudit({active}){
 const panel=usePanel(),resource=useResource('/mcp/audit',active,5000),[saving,setSaving]=useState(false);
 return <Load resource={resource}>{data=><div className="mcp-audit-workspace">
  <div className="mcp-audit-controls card">
   <div className="mcp-audit-storage"><SwitchField name="mcp-audit-enabled" label="Armazenar auditoria MCP" checked={data.settings.enabled} disabled={saving} onChange={async event=>{
    const enabled=event.target.checked;setSaving(true);
    try{await panel.mutate('/mcp/audit/settings',{enabled,revision:data.settings.revision});}catch{}finally{setSaving(false);}
   }}/><p>{data.settings.enabled?'Novos eventos estão sendo registrados.':'Gravação desativada. O histórico existente foi preservado.'}</p></div>
   <div className="mcp-audit-actions"><Badge tone={data.settings.enabled?'success':'warning'}>{data.settings.enabled?'Gravação ativa':'Gravação desativada'}</Badge><span className="mcp-audit-action-divider" aria-hidden="true"/>
    {['json','csv'].map(format=><a key={format} className="icon-button mcp-audit-export" href={'/api/mcp/audit/export?format='+format} download aria-label={'Exportar todo o histórico MCP em '+format.toUpperCase()} title={'Exportar todo o histórico em '+format.toUpperCase()}><Icon name="download"/><span>{format.toUpperCase()}</span></a>)}
    <IconButton id="mcp-audit-clear" icon="trash" tone="red" danger label="Apagar todo o histórico MCP" onClick={()=>panel.mutate('/mcp/audit/clear',{})}/>
   </div>
  </div>
  <Section title="Histórico de integração" description="Até 200 eventos recentes. A exportação inclui todo o histórico retido, inclusive arquivos anteriores. Apagar remove esses registros; novos eventos podem aparecer se a gravação estiver ativa.">
   <Table id="mcp-audit" label="eventos MCP" rows={data.events.map((event,index)=>({...event,id:index}))} states={event=>[event.event,event.state||'Sem estado']} columns={[
    {title:'DATA',render:event=>date(event.at)},
    {title:'EVENTO',render:event=>event.event},
    {title:'TOKEN / AUTOR',render:event=>event.keyId?<><strong>{event.keyName||event.keyId}</strong>{event.keyName&&<div className="muted">ID: {event.keyId}</div>}{event.actor&&<div className="muted">Por: {event.actor}</div>}</>:event.actor||'Não autenticado'},
    {title:'AÇÃO / DESTINO',render:event=><>{event.action||event.resource||'—'}<div className="muted">{event.target||event.requestId||event.operationId||''}</div></>},
    {title:'ESTADO',render:event=>event.state||'—'}
   ]}/>
  </Section>
 </div>}</Load>;
}
