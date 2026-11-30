# Atalho: executa sempre como jubart, dentro da distro dedicada WSL2.
$ErrorActionPreference = 'Stop'
$commandArgs = @($args)
if ($commandArgs.Count -gt 0 -and $commandArgs[0] -eq 'desktop') {
    $verb = if ($commandArgs.Count -gt 1) { $commandArgs[1] } else { 'help' }
    switch ($verb) {
        'status' { & wsl.exe --list --verbose; exit $LASTEXITCODE }
        'start' { & wsl.exe --distribution JubartDev --user jubart --exec /bin/true; exit $LASTEXITCODE }
        'stop' { & wsl.exe --terminate JubartDev; exit $LASTEXITCODE }
        'shell' { & wsl.exe --distribution JubartDev --user jubart --cd /home/jubart --exec /bin/bash -l; exit $LASTEXITCODE }
        { $_ -in 'help', '--help' } {
            Write-Output 'jubart desktop status  Consultar as distros WSL'
            Write-Output 'jubart desktop start   Iniciar a distro JubartDev'
            Write-Output 'jubart desktop stop    Parar a distro e seus serviços de desenvolvimento'
            Write-Output 'jubart desktop shell   Abrir Bash dentro do Linux'
            exit 0
        }
        default { throw 'Use jubart desktop help.' }
    }
}
$encodedArgs = @($commandArgs | ForEach-Object {
    $value = [string]$_
    if ($value.IndexOf([char]0) -ge 0) { throw 'Argumento não pode conter NUL.' }
    'a' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($value))
})
& wsl.exe --distribution JubartDev --user jubart --cd /home/jubart/jubart --exec /bin/bash /usr/local/lib/jubart-desktop/launch.sh @encodedArgs
exit $LASTEXITCODE
