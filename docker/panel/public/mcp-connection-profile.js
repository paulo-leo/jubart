// Portable connection metadata. This is a credential, not encryption or a JWT.
export const connectionProfilePrefix='jubart-connect-v1.';
const maxBytes=16384;
const fail=message=>{throw new Error(message);};
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
const label=(value,max)=>{
 if(typeof value!=='string'||!value.trim()||value.length>max||/[\x00-\x1f\x7f-\x9f]/.test(value))fail('Nome do projeto ou da integração inválido.');
 return value.trim();
};
const timestamp=value=>{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString()!==value)fail('Data do perfil de conexão inválida.');
 return value;
};
export function connectionEndpoint(value){
 if(typeof value!=='string'||value.length>2048||!/^https?:\/\//i.test(value.trim())||/[\x00-\x20\x7f\\?#]/.test(value.trim()))fail('Use um endereço HTTP/HTTPS sem credenciais ou parâmetros.');
 let url;try{url=new URL(value.trim());}catch{fail('Endereço do MCP inválido.');}
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password||!['/','/mcp','/mcp/'].includes(url.pathname))fail('Informe o endereço do painel ou o endpoint /mcp, sem credenciais ou outros caminhos.');
 return url.origin+'/mcp';
}
function validate(value){
 if(!object(value)||value.format!=='jubart-mcp-connection'||value.version!==1)fail('Formato ou versão de perfil de conexão não suportado.');
 const {project,connection,authentication,key}=value;
 if(!object(project)||!object(connection)||!object(authentication)||!object(key))fail('Perfil de conexão incompleto.');
 if(typeof project.composeProject!=='string'||!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(project.composeProject))fail('Identificador do projeto Compose inválido.');
 if(connection.transport!=='streamable-http'||authentication.type!=='bearer')fail('Transporte ou autenticação não suportado.');
 const match=typeof authentication.token==='string'&&/^ic_mcp_([a-f0-9]{16})_[A-Za-z0-9_-]{43}$/.exec(authentication.token);
 if(!match||key.id!==match[1])fail('Chave do perfil de conexão inválida.');
 return {
  format:'jubart-mcp-connection',version:1,
  project:{name:label(project.name,160),composeProject:project.composeProject},
  connection:{name:label(connection.name,80),transport:'streamable-http',url:connectionEndpoint(connection.url)},
  authentication:{type:'bearer',token:authentication.token},
  key:{id:key.id,expiresAt:timestamp(key.expiresAt)},createdAt:timestamp(value.createdAt)
 };
}
export function createConnectionProfile({projectName,composeProject,url,token,key,createdAt=new Date().toISOString()}){
 return validate({format:'jubart-mcp-connection',version:1,project:{name:projectName,composeProject},connection:{name:key?.name,transport:'streamable-http',url},authentication:{type:'bearer',token},key:{id:key?.id,expiresAt:key?.expiresAt},createdAt});
}
function base64url(bytes){
 return btoa(Array.from(bytes,byte=>String.fromCharCode(byte)).join('')).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
export function serializeConnectionProfile(profile){
 const json=JSON.stringify(validate(profile),null,2)+'\n';
 if(new TextEncoder().encode(json).length>maxBytes)fail('Perfil de conexão excede o limite de 16 KiB.');
 return json;
}
export function encodeConnectionProfile(profile){
 const bytes=new TextEncoder().encode(serializeConnectionProfile(profile));
 return connectionProfilePrefix+base64url(bytes);
}
export function decodeConnectionProfile(input){
 if(typeof input!=='string'||input.length>maxBytes*2)fail('Perfil de conexão inválido ou muito grande.');
 let json=input.trim();
 if(json.startsWith(connectionProfilePrefix)){
  const payload=json.slice(connectionProfilePrefix.length);
  if(!/^[A-Za-z0-9_-]+$/.test(payload)||payload.length>Math.ceil(maxBytes*4/3))fail('Código de conexão inválido.');
  try{
   const bytes=Uint8Array.from(atob(payload.replaceAll('-','+').replaceAll('_','/')),char=>char.charCodeAt(0));
   if(bytes.length>maxBytes||base64url(bytes)!==payload)fail('invalid');
   json=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  }catch{fail('Código de conexão inválido.');}
 }
 if(new TextEncoder().encode(json).length>maxBytes)fail('Perfil de conexão excede o limite de 16 KiB.');
 let parsed;try{parsed=JSON.parse(json);}catch{fail('JSON do perfil de conexão inválido.');}
 return validate(parsed);
}
export function connectionProfileFilename(profile){
 const normalized=validate(profile),slug=normalized.project.composeProject;
 return `jubart-${slug}-${normalized.key.id}.mcp.json`;
}
