[CmdletBinding()]
param(
    [string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$projectPython = Join-Path $repoRoot '.venv\Scripts\python.exe'
if (Test-Path -LiteralPath $projectPython -PathType Leaf) {
    $pythonPath = $projectPython
} else {
    $python = Get-Command 'python.exe' -ErrorAction SilentlyContinue
    if ($python) {
        $pythonPath = $python.Source
    }
}
if (!$pythonPath) {
    throw 'Python 3.12 nao foi encontrado. Instale Python e PyInstaller usando desktop\requirements.txt.'
}
$pythonVersion = (& $pythonPath -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')").Trim()
if ($LASTEXITCODE -ne 0 -or $pythonVersion -ne '3.12') {
    throw "O build requer Python 3.12; encontrado: $pythonVersion"
}

$requirements = Join-Path $repoRoot 'desktop\requirements.txt'
$entryPoint = Join-Path $repoRoot 'desktop\launcher.py'
$uiDirectory = Join-Path $repoRoot 'desktop\ui'
$iconFile = Join-Path $uiDirectory 'atalaia.ico'
if ([string]::IsNullOrWhiteSpace($OutputDirectory)) {
    $OutputDirectory = Join-Path $repoRoot 'dist\desktop'
} elseif (![IO.Path]::IsPathRooted($OutputDirectory)) {
    $OutputDirectory = Join-Path $repoRoot $OutputDirectory
}
$OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)

if (!(Test-Path -LiteralPath $requirements -PathType Leaf)) {
    throw "Arquivo de dependencias nao encontrado: $requirements"
}
if (!(Test-Path -LiteralPath $uiDirectory -PathType Container)) {
    throw "Interface desktop nao encontrada: $uiDirectory"
}
if (!(Test-Path -LiteralPath $iconFile -PathType Leaf)) {
    throw "Icone da Atalaia nao encontrado: $iconFile"
}

$buildDirectory = Join-Path $repoRoot 'build\pyinstaller'
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
New-Item -ItemType Directory -Path $buildDirectory -Force | Out-Null

& $pythonPath -m PyInstaller `
    --noconfirm `
    --clean `
    --windowed `
    --icon $iconFile `
    --name Atalaia-Desktop `
    --distpath $OutputDirectory `
    --workpath $buildDirectory `
    --specpath $buildDirectory `
    $entryPoint
if ($LASTEXITCODE -ne 0) {
    throw "O PyInstaller falhou com codigo $LASTEXITCODE."
}

$bundleDirectory = Join-Path $OutputDirectory 'Atalaia-Desktop'
$bundledUi = Join-Path $bundleDirectory 'ui'
if (!(Test-Path -LiteralPath (Join-Path $bundleDirectory 'Atalaia-Desktop.exe') -PathType Leaf)) {
    throw 'O executavel Atalaia-Desktop.exe nao foi gerado.'
}
if (Test-Path -LiteralPath $bundledUi) {
    Remove-Item -LiteralPath $bundledUi -Recurse -Force
}
Copy-Item -LiteralPath $uiDirectory -Destination $bundledUi -Recurse

$pythonPrefix = (& $pythonPath -c "import sys; print(sys.prefix)").Trim()
if ($LASTEXITCODE -ne 0) {
    throw 'Nao consegui localizar os pacotes Python para incluir as licencas.'
}
$sitePackages = Join-Path $pythonPrefix 'Lib\site-packages'
$licenseDirectory = Join-Path $bundleDirectory 'THIRD-PARTY-LICENSES'
New-Item -ItemType Directory -Path $licenseDirectory -Force | Out-Null
$licensedDistributions = @(
    'altgraph-*.dist-info',
    'bottle-*.dist-info',
    'cffi-*.dist-info',
    'clr_loader-*.dist-info',
    'packaging-*.dist-info',
    'pefile-*.dist-info',
    'pycparser-*.dist-info',
    'pyinstaller-*.dist-info',
    'pyinstaller-hooks-contrib-*.dist-info',
    'pythonnet-*.dist-info',
    'pywebview-*.dist-info',
    'pywin32_ctypes-*.dist-info',
    'setuptools-*.dist-info',
    'typing_extensions-*.dist-info'
)
foreach ($pattern in $licensedDistributions) {
    $distribution = Get-ChildItem -LiteralPath $sitePackages -Directory -Filter $pattern | Select-Object -First 1
    if (!$distribution) {
        continue
    }
    $files = @()
    $licenses = Join-Path $distribution.FullName 'licenses'
    if (Test-Path -LiteralPath $licenses -PathType Container) {
        $files += Get-ChildItem -LiteralPath $licenses -Recurse -File
    }
    $files += Get-ChildItem -LiteralPath $distribution.FullName -File |
        Where-Object { $_.Name -match '^(LICENSE|COPYING|NOTICE)' }
    if ($files.Count -eq 0) {
        continue
    }

    $destination = Join-Path $licenseDirectory $distribution.Name
    New-Item -ItemType Directory -Path $destination -Force | Out-Null
    foreach ($file in $files) {
        $relativePath = if ($file.FullName.StartsWith($licenses, [StringComparison]::OrdinalIgnoreCase)) {
            $file.FullName.Substring($licenses.Length).TrimStart('\')
        } else {
            $file.Name
        }
        $destinationPath = Join-Path $destination $relativePath
        $destinationParent = Split-Path -Parent $destinationPath
        New-Item -ItemType Directory -Path $destinationParent -Force | Out-Null
        Copy-Item -LiteralPath $file.FullName -Destination $destinationPath -Force
    }
}

$pythonBasePrefix = (& $pythonPath -c "import sys; print(sys.base_prefix)").Trim()
if ($LASTEXITCODE -ne 0) {
    throw 'Nao consegui localizar a instalacao base do Python.'
}
$pythonLicense = Join-Path $pythonBasePrefix 'LICENSE.txt'
if (!(Test-Path -LiteralPath $pythonLicense -PathType Leaf)) {
    throw "A licenca redistribuivel do Python nao foi encontrada: $pythonLicense"
}
Copy-Item -LiteralPath $pythonLicense -Destination (Join-Path $licenseDirectory 'Python-LICENSE.txt') -Force
$proxyToolsLicense = Join-Path $repoRoot 'desktop\licenses\proxy_tools-LICENSE.txt'
if (!(Test-Path -LiteralPath $proxyToolsLicense -PathType Leaf)) {
    throw "A licenca redistribuivel de proxy_tools nao foi encontrada: $proxyToolsLicense"
}
$proxyToolsLicenseDirectory = Join-Path $licenseDirectory 'proxy_tools-0.1.0'
New-Item -ItemType Directory -Path $proxyToolsLicenseDirectory -Force | Out-Null
Copy-Item -LiteralPath $proxyToolsLicense -Destination (Join-Path $proxyToolsLicenseDirectory 'LICENSE.txt') -Force
Write-Output "Aplicativo desktop criado: $bundleDirectory"
