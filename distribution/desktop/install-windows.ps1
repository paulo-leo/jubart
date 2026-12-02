<# Instalação de desenvolvimento em WSL2 exclusivo; não reutiliza a distro do usuário. #>
[CmdletBinding()]
param(
    [ValidatePattern('^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$')][string]$Ref = 'main',
    [string]$BinDir = (Join-Path $env:LOCALAPPDATA 'Jubart\bin'),
    [switch]$Check,
    [switch]$NoPath,
    [switch]$Help
)
$ErrorActionPreference = 'Stop'
if ($Help) {
    Write-Output 'Uso: .\distribution\desktop\install-windows.ps1 [-Ref REF] [-BinDir DIRETORIO] [-Check] [-NoPath]'
    Write-Output 'Prepara Ubuntu 24.04 em JubartDev/WSL2. -Check verifica requisitos sem instalar.'
    Write-Output '-NoPath instala os atalhos sem alterar o PATH persistente do usuário; mostra a configuração manual.'
    exit 0
}
if ($env:OS -ne 'Windows_NT') { throw 'Este instalador é exclusivo do Windows.' }
if ($Ref.Contains('..')) { throw 'Referência Git inválida.' }
if (-not [IO.Path]::IsPathRooted($BinDir) -or $BinDir -match '[;\r\n]') { throw '-BinDir precisa ser absoluto, sem ponto e vírgula ou quebras de linha.' }
if (-not (Get-Command wsl.exe -ErrorAction SilentlyContinue)) {
    throw 'Instale WSL2 com wsl --install --no-distribution, reinicie se solicitado e execute novamente.'
}
& wsl.exe --status
if ($LASTEXITCODE -ne 0) { throw 'WSL indisponível. Habilite WSL2/virtualização antes de instalar o Jubart.' }
$sourceRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$bootstrap = Join-Path $sourceRoot 'scripts\desktop\bootstrap-linux.sh'
$wrapper = Join-Path $PSScriptRoot 'jubart-windows.ps1'
$gitWrapper = Join-Path $PSScriptRoot 'jubart-git-bash.sh'
$target = Join-Path $BinDir 'jubart.ps1'
$cmdTarget = Join-Path $BinDir 'jubart.cmd'
$gitTarget = Join-Path $BinDir 'jubart'
$cmdBody = "@echo off`r`npowershell.exe -NoProfile -ExecutionPolicy Bypass -File `"%~dp0jubart.ps1`" %*`r`nexit /b %ERRORLEVEL%`r`n"
if ((Test-Path $target) -and (Get-FileHash $target).Hash -ne (Get-FileHash $wrapper).Hash) {
    throw 'Já existe outro jubart.ps1 no destino. Escolha outro -BinDir.'
}
if ((Test-Path $cmdTarget) -and [IO.File]::ReadAllText($cmdTarget) -ne $cmdBody) {
    throw 'Já existe outro jubart.cmd no destino. Escolha outro -BinDir.'
}
$gitBody = [IO.File]::ReadAllText($gitWrapper).Replace("`r`n", "`n")
if ((Test-Path $gitTarget) -and [IO.File]::ReadAllText($gitTarget).Replace("`r`n", "`n") -cne $gitBody) {
    throw 'Já existe outro comando jubart para Git Bash no destino. Escolha outro -BinDir.'
}
$distros = @(& wsl.exe --list --quiet | ForEach-Object { ($_ -replace "`0", '').Trim() })
if ($LASTEXITCODE -ne 0) { throw 'Não foi possível listar as distros WSL.' }
$exists = $distros -contains 'JubartDev'
if ($exists) {
    $owner = (& wsl.exe --distribution JubartDev --user root --exec cat /etc/jubart-desktop 2>$null) -join ''
    if ($LASTEXITCODE -ne 0 -or $owner.Trim() -ne 'jubart-desktop-v1:wsl') {
        throw 'JubartDev já existe e não pertence ao instalador. Distro preservada.'
    }
}
if ($Check) { Write-Output "Requisitos conferidos. Destino: JubartDev/WSL2; comando: $target"; exit 0 }
if (-not $exists) {
    $architecture = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    $arch = switch ($architecture) { 'AMD64' { 'amd64' }; 'ARM64' { 'arm64' }; default { throw 'Use Windows AMD64 ou ARM64.' } }
    $baseUrl = 'https://cloud-images.ubuntu.com/wsl/releases/noble/current'
    $filename = "ubuntu-noble-wsl-$arch-wsl.rootfs.tar.gz"
    $downloadDir = Join-Path ([IO.Path]::GetTempPath()) ('jubart-rootfs-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $downloadDir | Out-Null
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        $sums = (Invoke-WebRequest -UseBasicParsing -Uri "$baseUrl/SHA256SUMS").Content
        if ($sums -is [byte[]]) { $sums = [Text.Encoding]::ASCII.GetString($sums) }
        $matchesHash = [regex]::Matches($sums, ('(?m)^([a-fA-F0-9]{64})\s+\*?' + [regex]::Escape($filename) + '\r?$'))
        if ($matchesHash.Count -ne 1) { throw 'Checksum oficial ausente ou ambíguo.' }
        $archive = Join-Path $downloadDir $filename
        Invoke-WebRequest -UseBasicParsing -Uri "$baseUrl/$filename" -OutFile $archive
        if ((Get-FileHash -Algorithm SHA256 $archive).Hash -ne $matchesHash[0].Groups[1].Value) { throw 'Checksum do Ubuntu inválido; importação cancelada.' }
        $machineDir = Join-Path $env:LOCALAPPDATA 'Jubart\machines\JubartDev'
        if (Test-Path $machineDir) { throw 'Diretório da máquina já existe; dados preservados. Revise-o antes de tentar novamente.' }
        New-Item -ItemType Directory -Path $machineDir -Force | Out-Null
        & wsl.exe --import JubartDev $machineDir $archive --version 2
        if ($LASTEXITCODE -ne 0) { throw 'Falha ao importar Ubuntu. Nenhuma outra distro foi alterada.' }
    } finally { Remove-Item -LiteralPath $downloadDir -Recurse -Force }
}
$linuxBootstrap = (& wsl.exe --distribution JubartDev --user root --exec wslpath -a -u $bootstrap) -join ''
if ($LASTEXITCODE -ne 0) { throw 'Não foi possível acessar o bootstrap dentro do WSL.' }
# Lê o script do checkout, sem copiar .env, chaves ou projetos do Windows.
& wsl.exe --distribution JubartDev --user root --exec bash $linuxBootstrap prepare wsl
if ($LASTEXITCODE -ne 0) { throw 'Preparação incompleta. Consulte a saída; a distro foi preservada.' }
& wsl.exe --distribution JubartDev --user root --exec test -d /run/systemd/system
if ($LASTEXITCODE -ne 0) {
    & wsl.exe --terminate JubartDev
    if ($LASTEXITCODE -ne 0) { throw 'Não foi possível reiniciar a distro JubartDev.' }
}
& wsl.exe --distribution JubartDev --user root --exec bash $linuxBootstrap install wsl $Ref
if ($LASTEXITCODE -ne 0) { throw 'Instalação incompleta. Consulte a saída; a distro foi preservada.' }
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
Copy-Item -LiteralPath $wrapper -Destination $target
[IO.File]::WriteAllText($cmdTarget, $cmdBody, [Text.Encoding]::ASCII)
[IO.File]::WriteAllText($gitTarget, $gitBody, (New-Object System.Text.UTF8Encoding($false)))
$pathConfigured = $false
if (-not $NoPath) {
    try {
        $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
        if ($null -eq $userPath) { $userPath = '' }
        if (@($userPath -split ';') -notcontains $BinDir) {
            [Environment]::SetEnvironmentVariable('Path', (($userPath.TrimEnd(';') + ';' + $BinDir).TrimStart(';')), 'User')
        }
        $pathConfigured = $true
    } catch {
        Write-Warning 'Os atalhos foram instalados, mas não foi possível salvar o PATH do usuário. Use a orientação manual abaixo.'
    }
}
if (@($env:Path -split ';') -notcontains $BinDir) {
    $env:Path = if ([string]::IsNullOrEmpty($env:Path)) { $BinDir } else { $env:Path.TrimEnd(';') + ';' + $BinDir }
}
$psDirectory = "'" + $BinDir.Replace("'", "''") + "'"
$psCommand = "'" + $cmdTarget.Replace("'", "''") + "'"
$gitDirectory = "'" + $BinDir.Replace("'", "'\''") + "'"
Write-Output "Comando instalado: $cmdTarget"
Write-Output 'Painel: http://localhost:9090. Use jubart panel para consultar o endereço efetivo.'
if ($pathConfigured) {
    Write-Output 'PATH salvo para seu usuário. PowerShell, CMD e Git Bash novos poderão localizar o comando.'
} else {
    Write-Output "Para tornar o comando persistente, adicione $BinDir ao PATH das variáveis de ambiente do usuário no Windows."
}
Write-Output 'Para ativar agora em outro PowerShell já aberto, execute:'
Write-Output ('  $env:Path = ' + $psDirectory + ' + '';'' + $env:Path')
Write-Output 'Se a política do PowerShell bloquear jubart.ps1, use jubart.cmd (sem alterar a política global).'
Write-Output 'No Git Bash já aberto, execute:'
Write-Output ('  export PATH="$(cygpath -u ' + $gitDirectory + '):$PATH"')
Write-Output 'Para usar sem depender do PATH, no PowerShell:'
Write-Output ('  & ' + $psCommand + ' version')
Write-Output 'Abra um novo terminal e confira: jubart.cmd version (PowerShell/CMD) ou jubart version (Git Bash).'
Write-Output 'No VS Code, feche e reabra o aplicativo inteiro para atualizar o ambiente dos terminais.'
Write-Output 'Use jubart em minúsculas. Não precisa definir senhas ou tokens em variáveis globais.'
Write-Output 'Use jubart desktop shell para acessar o Linux como o usuário jubart.'
