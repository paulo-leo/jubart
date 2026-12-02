# Executar com PowerShell em Windows. Não cria distros, não baixa arquivos e não altera PATH.
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$desktop = Join-Path $root 'distribution/desktop'
Get-ChildItem $desktop -Filter '*.ps1' | ForEach-Object {
    $tokens = $null; $parseErrors = $null
    [Management.Automation.Language.Parser]::ParseFile($_.FullName, [ref]$tokens, [ref]$parseErrors) | Out-Null
    if ($parseErrors.Count) { throw ($parseErrors | Out-String) }
}
$global:desktopCalls = [Collections.Generic.List[object]]::new()
$global:desktopOwner = 'jubart-desktop-v1:wsl'
function global:wsl.exe {
    $global:desktopCalls.Add(@($args))
    $global:LASTEXITCODE = 0
    if ($args -contains '--quiet') { return 'JubartDev' }
    if ($args -contains 'cat') { return $global:desktopOwner }
    if ($args -contains 'wslpath') { return '/tmp/jubart-test-bootstrap.sh' }
}
function Assert-True($condition, $message) { if (-not $condition) { throw $message } }
$wrapper = Join-Path $desktop 'jubart-windows.ps1'
$payload = @('app', 'update', 'main', '--name', 'Nome com espaços; $(não executar)')
& $wrapper @payload
$call = @($global:desktopCalls[0])
Assert-True ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($call[-1].Substring(1))) -ceq $payload[-1]) 'Argumento com espaços foi alterado.'
Assert-True ($call -contains '/usr/local/lib/jubart-desktop/launch.sh') 'Wrapper não chamou o transporte argv no Linux.'
Assert-True (-not ($call -contains '-c')) 'Wrapper montou uma linha de shell.'
$global:desktopCalls.Clear()
& $wrapper desktop stop
Assert-True ((@($global:desktopCalls[0]) -join '|') -eq '--terminate|JubartDev') 'Stop atingiu outra distro.'
$temp = Join-Path ([IO.Path]::GetTempPath()) ('jubart-desktop-test-' + [guid]::NewGuid().ToString('N'))
$savedProcessPath = $env:Path
$savedUserPath = [Environment]::GetEnvironmentVariable('Path', 'User')
$savedTestCommands = $env:JUBART_TEST_COMMANDS
try {
    $global:desktopCalls.Clear()
    & (Join-Path $desktop 'install-windows.ps1') -BinDir $temp -Check
    Assert-True (-not (Test-Path $temp)) 'Preflight escreveu no destino.'
    Assert-True (-not (@($global:desktopCalls | ForEach-Object { $_ -join '|' }) -match 'import|terminate|prepare|install')) 'Preflight modificou uma distro.'
    $global:desktopOwner = 'unrelated'
    $rejected = $false
    try { & (Join-Path $desktop 'install-windows.ps1') -BinDir $temp -Check } catch { $rejected = $true }
    Assert-True $rejected 'Instalador reutilizou distro desconhecida.'
    $global:desktopOwner = 'jubart-desktop-v1:wsl'
    $commands = Join-Path $temp "commands 'with spaces"
    $messages = (& (Join-Path $desktop 'install-windows.ps1') -BinDir $commands -NoPath) -join "`n"
    Assert-True (Test-Path (Join-Path $commands 'jubart.cmd')) 'Atalho global .cmd não foi criado.'
    Assert-True (Test-Path (Join-Path $commands 'jubart.ps1')) 'Atalho PowerShell não foi criado.'
    Assert-True (Test-Path (Join-Path $commands 'jubart')) 'Atalho Git Bash não foi criado.'
    Assert-True (-not [IO.File]::ReadAllText((Join-Path $commands 'jubart')).Contains("`r")) 'Atalho Git Bash contém CRLF.'
    Assert-True ([Environment]::GetEnvironmentVariable('Path', 'User') -ceq $savedUserPath) '-NoPath modificou o PATH persistente.'
    Assert-True ($messages.Contains('Git Bash') -and $messages.Contains('cygpath -u')) 'Orientação para Git Bash ausente.'
    Assert-True ($messages.Contains('VS Code') -and $messages.Contains('jubart.cmd version')) 'Orientação para novos terminais ausente.'
    $activate = @($messages -split "`n" | Where-Object { $_.StartsWith('  $env:Path = ') })[0]
    $tokens = $null; $parseErrors = $null
    [Management.Automation.Language.Parser]::ParseInput($activate, [ref]$tokens, [ref]$parseErrors) | Out-Null
    Assert-True ($parseErrors.Count -eq 0) 'Comando de ativação PowerShell inválido.'
    & ([scriptblock]::Create($activate))
    Assert-True ($env:Path.StartsWith($commands + ';')) 'Comando de ativação alterou o diretório com espaços/aspas.'
    $git = Get-Command git.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($git) {
        $gitRoot = Split-Path (Split-Path $git.Source -Parent) -Parent
        $gitBash = Join-Path $gitRoot 'bin\bash.exe'
        if (Test-Path $gitBash) {
            $probe = Join-Path $temp 'check-global-command.sh'
            $probeBody = '#!/bin/bash' + "`n" + 'set -eu' + "`n" + 'export PATH="$(cygpath -u "$JUBART_TEST_COMMANDS"):$PATH"' + "`n" + 'command -v jubart' + "`n"
            [IO.File]::WriteAllText($probe, $probeBody, (New-Object System.Text.UTF8Encoding($false)))
            $env:JUBART_TEST_COMMANDS = $commands
            $found = (& $gitBash --noprofile --norc $probe) -join ''
            Assert-True ($LASTEXITCODE -eq 0 -and $found.EndsWith('/jubart')) 'Git Bash não localizou o comando global instalado.'
        }
    }
} finally {
    $env:Path = $savedProcessPath
    $env:JUBART_TEST_COMMANDS = $savedTestCommands
    Remove-Item function:\wsl.exe -ErrorAction SilentlyContinue
    if (Test-Path $temp) { Remove-Item -LiteralPath $temp -Recurse -Force }
}
Write-Output 'Windows: sintaxe, argumentos, seleção do Docker, preflight, orientação PATH e preservação de distro validados.'
