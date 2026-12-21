$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    if (!(Get-Command py -ErrorAction SilentlyContinue)) { throw 'Install Python 3.12 with the Python Launcher for Windows.' }
    py -3.12 -B -m launcher.install @args
    if ($LASTEXITCODE) { throw 'Installation failed. Check Python 3.12 and the error above.' }
    $bin = Join-Path $HOME '.local\bin'
    $old = [Environment]::GetEnvironmentVariable('Path','User')
    if (($old -split ';') -notcontains $bin) {
        [Environment]::SetEnvironmentVariable('Path', "$bin;$old", 'User')
    }
    if (($env:Path -split ";") -notcontains $bin) { $env:Path = "$bin;$env:Path" }
} finally { Pop-Location }
