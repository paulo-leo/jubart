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
try {
    $global:desktopCalls.Clear()
    & (Join-Path $desktop 'install-windows.ps1') -BinDir $temp -Check
    Assert-True (-not (Test-Path $temp)) 'Preflight escreveu no destino.'
    Assert-True (-not (@($global:desktopCalls | ForEach-Object { $_ -join '|' }) -match 'import|terminate|prepare|install')) 'Preflight modificou uma distro.'
    $global:desktopOwner = 'unrelated'
    $rejected = $false
    try { & (Join-Path $desktop 'install-windows.ps1') -BinDir $temp -Check } catch { $rejected = $true }
    Assert-True $rejected 'Instalador reutilizou distro desconhecida.'
} finally {
    Remove-Item function:\wsl.exe -ErrorAction SilentlyContinue
    if (Test-Path $temp) { Remove-Item -LiteralPath $temp -Recurse -Force }
}
Write-Output 'Windows: sintaxe, argumentos, seleção do Docker, preflight e preservação de distro validados.'
