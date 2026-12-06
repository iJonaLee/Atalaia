$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$launcher = Join-Path $repoRoot 'Atalaia.bat'
if (!(Test-Path -LiteralPath $launcher -PathType Leaf)) {
    throw "Nao encontrei a central visual do Atalaia: $launcher"
}
Start-Process -FilePath $launcher -WorkingDirectory $repoRoot
