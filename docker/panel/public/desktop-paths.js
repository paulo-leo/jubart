// Pure conversion only: Docker still uses paths on its Linux host.
export function desktopDirectory(value,provider='linux'){
 if(typeof value!=='string'||!value.trim()||value.length>=1024||/[\x00-\x1f'"$`]/.test(value))throw new Error('Diretório inválido; não use aspas, variáveis ou caracteres de controle.');
 let directory=value,shared=false;
 const windows=/^[a-z]:[\\/]/i.test(value);
 if(windows){
  if(provider!=='wsl')throw new Error('Caminhos Windows exigem Jubart no WSL. Em Linux, informe uma pasta acessível ao servidor.');
  const drive=value[0].toLowerCase(),parts=value.slice(3).replaceAll('\\','/').split('/');
  if(parts.some(part=>part==='..'||part==='.'||part.includes(':')))throw new Error('Use um caminho Windows absoluto, sem .., dispositivos ou fluxos alternativos.');
  directory='/mnt/'+drive+'/'+parts.filter(Boolean).join('/');shared=true;
 }else if(value.includes('\\')||/^[a-z]:/i.test(value)||value.startsWith('//'))throw new Error('Use uma unidade Windows com caminho absoluto ou um caminho Linux. Caminhos UNC/dispositivos não são convertidos.');
 if(provider==='orbstack'&&/^\/(Users|Volumes)(\/|$)/.test(directory)){directory='/mnt/mac'+directory;shared=true;}
 if(provider==='orbstack'&&/^\/mnt\/mac(\/|$)/.test(directory)||provider==='wsl'&&/^\/mnt\/[a-z](\/|$)/.test(directory))shared=true;
 if(shared&&directory.split('/').some(part=>part==='.'||part==='..'))throw new Error('Use um caminho compartilhado sem segmentos de navegação relativos.');
 if(directory.includes(':'))throw new Error('Diretório inválido: informe uma pasta, sem protocolo ou porta.');
 return {directory,original:value,converted:directory!==value,shared};
}

export function desktopGuidance(provider){
 if(provider==='orbstack')return {title:'Projetos do macOS · OrbStack',example:'/Users/seu-usuario/Projects/minha-app',linuxExample:'/mnt/mac/Users/seu-usuario/Projects/minha-app',shareRoot:'/mnt/mac',documentation:'https://docs.orbstack.dev/machines/file-sharing',message:'Cole o caminho da pasta no Mac. O Jubart usa o compartilhamento do OrbStack; os arquivos continuam no macOS. /Volumes também é aceito, se o disco estiver montado e acessível.'};
 if(provider==='wsl')return {title:'Projetos do Windows · WSL',example:'C:\\Users\\seu-usuario\\Projects\\minha-app',linuxExample:'/mnt/c/Users/seu-usuario/Projects/minha-app',shareRoot:'/mnt',documentation:'https://learn.microsoft.com/en-us/windows/wsl/filesystems',message:'Cole o caminho absoluto da pasta no Windows (C:\\ ou D:\\). O Jubart usa a unidade compartilhada no WSL, sem copiar arquivos. Se alterou a raiz de automount, informe diretamente o caminho Linux real.'};
 return null;
}
