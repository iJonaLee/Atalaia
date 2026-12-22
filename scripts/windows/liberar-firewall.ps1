[CmdletBinding()]
param(
    [switch]$Silent
)

$ErrorActionPreference = 'Stop'

function Test-Administrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (!(Test-Administrator)) {
    # Repassa -Silent: sem isso a janela elevada trava em Read-Host.
    $arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $PSCommandPath + '"'
    if ($Silent) { $arguments = $arguments + ' -Silent' }
    Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $arguments
    exit 0
}

$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$portFile = Join-Path $root 'data\porta.txt'
$port = 3000
if ($env:PORT -match '^\d{1,5}$' -and [int]$env:PORT -gt 0) {
    $port = [int]$env:PORT
} elseif (Test-Path -LiteralPath $portFile) {
    $value = (Get-Content -LiteralPath $portFile -Raw).Trim()
    if ($value -match '^\d{1,5}$' -and [int]$value -gt 0) { $port = [int]$value }
}

if ($port -lt 1 -or $port -gt 65535) {
    Write-Host 'Porta invalida.'
    if (!$Silent) { Read-Host 'Pressione Enter para fechar' }
    exit 1
}

netsh advfirewall firewall delete rule name='Atalaia' | Out-Null
netsh advfirewall firewall add rule name='Atalaia' dir=in action=allow protocol=TCP localport=$port profile=any remoteip=localsubnet | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Nao foi possivel configurar o firewall.'
    if (!$Silent) { Read-Host 'Pressione Enter para fechar' }
    exit 1
}

Write-Host ('Porta ' + $port + ' liberada para o Atalaia. Tente escanear o QR code de novo.')
if (!$Silent) { Read-Host 'Pressione Enter para fechar' }
