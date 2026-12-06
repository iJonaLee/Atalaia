$launcher = Join-Path $PSScriptRoot 'Atalaia.bat'
if (!(Test-Path -LiteralPath $launcher -PathType Leaf)) {
    throw "Nao encontrei a central visual do Atalaia: $launcher"
}
Start-Process -FilePath $launcher -WorkingDirectory $PSScriptRoot
