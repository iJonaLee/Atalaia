[CmdletBinding()]
param(
    [switch]$Silent,
    [switch]$Check
)

$ErrorActionPreference = 'Stop'

$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$pidFile = Join-Path $root 'data\.pid'
if (!(Test-Path -LiteralPath $pidFile)) {
    $pidFile = Join-Path $root '.pid'
}
$hasPidFile = Test-Path -LiteralPath $pidFile

$rows = @()
if ($hasPidFile) {
    $rows = @(Get-Content -LiteralPath $pidFile)
}

$targetPid = 0
$hasPid = $rows.Count -gt 0 -and [int]::TryParse([string]$rows[0], [ref]$targetPid) -and $targetPid -gt 0

# Validacao unica do PID: usada aqui para encerrar e pelo launcher
# (desktop/launcher.py) com -Check para apenas verificar o estado.
$isNode = $false
if ($hasPid) {
    $proc = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $targetPid) -ErrorAction SilentlyContinue
    $isNode = $proc -and $proc.Name -match '^node(\.exe)?$' -and $proc.CommandLine -match 'agent\.js'
    if ($isNode) {
        $expected = Join-Path $root 'src\agent.js'
        if ($rows.Count -gt 1 -and -not [string]::IsNullOrWhiteSpace([string]$rows[1])) {
            $candidate = [string]$rows[1]
            if (![IO.Path]::IsPathRooted($candidate)) {
                $candidate = Join-Path $root $candidate
            }
            try {
                $expected = [IO.Path]::GetFullPath($candidate)
            } catch {
                $expected = Join-Path $root 'src\agent.js'
            }
        }
        $isNode = $proc.CommandLine.IndexOf($expected, [StringComparison]::OrdinalIgnoreCase) -ge 0
    }
}

if ($Check) {
    if ($isNode) { Write-Output 'running' } else { Write-Output 'stopped' }
    exit 0
}

if (!$hasPidFile) {
    Write-Host 'Atalaia ja esta parado.'
    if (!$Silent) { Read-Host 'Pressione Enter para fechar' }
    exit 0
}

if (!$hasPid) {
    Remove-Item -LiteralPath $pidFile -Force
    Write-Host 'Arquivo de processo invalido removido.'
    if (!$Silent) { Read-Host 'Pressione Enter para fechar' }
    exit 0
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
