[CmdletBinding()]
param(
    [switch]$Silent
)

$ErrorActionPreference = 'Stop'

$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$pidFile = Join-Path $root 'data\.pid'
if (!(Test-Path -LiteralPath $pidFile)) {
    $pidFile = Join-Path $root '.pid'
}
if (!(Test-Path -LiteralPath $pidFile)) {
    Write-Host 'Atalaia ja esta parado.'
    if (!$Silent) { Read-Host 'Pressione Enter para fechar' }
    exit 0
}

$rows = @(Get-Content -LiteralPath $pidFile)
$targetPid = 0
if ($rows.Count -eq 0 -or !([int]::TryParse([string]$rows[0], [ref]$targetPid))) {
    Remove-Item -LiteralPath $pidFile -Force
    Write-Host 'Arquivo de processo invalido removido.'
    if (!$Silent) { Read-Host 'Pressione Enter para fechar' }
    exit 0
}

$proc = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $targetPid) -ErrorAction SilentlyContinue
$isNode = $proc -and $proc.Name -match '^node(\.exe)?$' -and $proc.CommandLine -match 'agent\.js'
if ($rows.Count -gt 1 -and $isNode) {
    $expected = [IO.Path]::GetFullPath([string]$rows[1])
    $isNode = $proc.CommandLine.IndexOf($expected, [StringComparison]::OrdinalIgnoreCase) -ge 0
}

if ($isNode) {
    Stop-Process -Id $targetPid -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 700
    Write-Host 'Atalaia parado.'
} else {
    Write-Host 'O processo salvo nao e o Atalaia; nao encerrei outro programa.'
}

if (Test-Path -LiteralPath $pidFile) {
    $check = @(Get-Content -LiteralPath $pidFile)
    if ($check.Count -eq 0 -or $check[0] -eq [string]$targetPid) {
        Remove-Item -LiteralPath $pidFile -Force
    }
}

if (!$Silent) { Read-Host 'Pressione Enter para fechar' }
