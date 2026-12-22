[CmdletBinding()]
param(
    [string]$OutputPath,
    [string]$DesktopBundleDirectory,
    [string]$NodeRuntimeDirectory,
    [string]$PythonPath
)

# Gera o Atalaia-Portable.exe: um único ícone que embute o pacote inteiro,
# extrai para %LOCALAPPDATA%\Atalaia (preservando data/) e abre a central.
$ErrorActionPreference = 'Stop'

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$package = Get-Content -LiteralPath (Join-Path $repoRoot 'package.json') -Raw | ConvertFrom-Json
$version = [string]$package.version
if ([string]::IsNullOrWhiteSpace($version)) {
    throw 'Nao encontrei a versao do Atalaia em package.json.'
}

if ([string]::IsNullOrWhiteSpace($OutputPath)) {
    $OutputPath = Join-Path $repoRoot 'dist\Atalaia-Portable.exe'
} elseif (![IO.Path]::IsPathRooted($OutputPath)) {
    $OutputPath = Join-Path $repoRoot $OutputPath
}
$OutputPath = [IO.Path]::GetFullPath($OutputPath)

if ([string]::IsNullOrWhiteSpace($DesktopBundleDirectory)) {
    $DesktopBundleDirectory = Join-Path $repoRoot 'dist\desktop\Atalaia-Desktop'
} elseif (![IO.Path]::IsPathRooted($DesktopBundleDirectory)) {
    $DesktopBundleDirectory = Join-Path $repoRoot $DesktopBundleDirectory
}
$DesktopBundleDirectory = [IO.Path]::GetFullPath($DesktopBundleDirectory)

if ([string]::IsNullOrWhiteSpace($PythonPath)) {
    $venvPython = Join-Path $repoRoot '.venv\Scripts\python.exe'
    if (Test-Path -LiteralPath $venvPython -PathType Leaf) {
        $PythonPath = $venvPython
    } else {
        # Sem .venv usamos o python.exe do PATH; a validação de versão abaixo
        # pega o alias da Microsoft Store (que não tem PyInstaller).
        $pythonCommand = Get-Command 'python.exe' -ErrorAction SilentlyContinue
        if ($pythonCommand) {
            $PythonPath = $pythonCommand.Source
        }
    }
}
if ([string]::IsNullOrWhiteSpace($PythonPath)) {
    throw 'Python 3.12 nao foi encontrado. Instale Python e PyInstaller usando desktop\requirements.txt.'
}
$pythonVersion = (& $PythonPath -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')") | Select-Object -First 1
if ($LASTEXITCODE -ne 0 -or "$pythonVersion".Trim() -ne '3.12') {
    throw "O empacotamento portatil requer Python 3.12; encontrado: $pythonVersion"
}
$pyinstallerVersion = (& $PythonPath -c "import PyInstaller; print(PyInstaller.__version__)") | Select-Object -First 1
if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace("$pyinstallerVersion".Trim())) {
    throw 'PyInstaller nao esta instalado. Instale as dependencias de desktop\requirements.txt.'
}
if ([string]::IsNullOrWhiteSpace($NodeRuntimeDirectory)) {
    $nodeCommand = Get-Command 'node.exe' -ErrorAction SilentlyContinue
    if ($nodeCommand) {
        $NodeRuntimeDirectory = Split-Path -Parent $nodeCommand.Source
    }
}
if ($NodeRuntimeDirectory) {
    $NodeRuntimeDirectory = [IO.Path]::GetFullPath($NodeRuntimeDirectory)
}

$iconFile = Join-Path $repoRoot 'desktop\ui\atalaia.ico'
$launcherFile = Join-Path $PSScriptRoot 'portable-launcher.py'
$qrcodeVendor = Join-Path $repoRoot 'node_modules\qrcode-terminal\vendor'

foreach ($required in @($DesktopBundleDirectory, $iconFile, $launcherFile, $qrcodeVendor)) {
    if (!(Test-Path -LiteralPath $required)) {
        throw "Nao encontrei: $required"
    }
}
if (!(Test-Path -LiteralPath (Join-Path $DesktopBundleDirectory 'Atalaia-Desktop.exe') -PathType Leaf)) {
    throw "Central desktop incompleta: $DesktopBundleDirectory\Atalaia-Desktop.exe nao existe."
}

$tempRoot = Join-Path ([IO.Path]::GetTempPath()) ('atalaia-portable-' + [guid]::NewGuid().ToString('N'))
$stageRoot = Join-Path $tempRoot 'stage'
$workRoot = Join-Path $tempRoot 'work'
$distRoot = Join-Path $tempRoot 'dist'

try {
    New-Item -ItemType Directory -Path $stageRoot,$workRoot,$distRoot -Force | Out-Null
    $outputDirectory = Split-Path -Parent $OutputPath
    if (!(Test-Path -LiteralPath $outputDirectory)) {
        New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
    }

    # --- 1) payload -------------------------------------------------------
    Copy-Item -LiteralPath (Join-Path $repoRoot 'src') -Destination (Join-Path $stageRoot 'src') -Recurse -Force
    Copy-Item -LiteralPath (Join-Path $repoRoot 'public') -Destination (Join-Path $stageRoot 'public') -Recurse -Force

    $scriptsDestination = Join-Path $stageRoot 'scripts\windows'
    New-Item -ItemType Directory -Path $scriptsDestination -Force | Out-Null
    Get-ChildItem -LiteralPath $PSScriptRoot -File |
        Where-Object { $_.Extension -in '.ps1', '.vbs' } |
        ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $scriptsDestination $_.Name) -Force }

    Copy-Item -LiteralPath $DesktopBundleDirectory -Destination (Join-Path $stageRoot 'Atalaia-Desktop') -Recurse -Force
    Copy-Item -LiteralPath $qrcodeVendor -Destination (Join-Path $stageRoot 'node_modules\qrcode-terminal\vendor') -Recurse -Force
    Copy-Item -LiteralPath (Join-Path $repoRoot '.env.example') -Destination $stageRoot -Force

    if ($NodeRuntimeDirectory) {
        $nodeSource = Join-Path $NodeRuntimeDirectory 'node.exe'
        if (!(Test-Path -LiteralPath $nodeSource -PathType Leaf)) {
            throw "node.exe nao encontrado em $NodeRuntimeDirectory"
        }
        $runtimeDestination = Join-Path $stageRoot 'runtime'
        New-Item -ItemType Directory -Path $runtimeDestination -Force | Out-Null
        Copy-Item -LiteralPath $nodeSource -Destination $runtimeDestination -Force
        Copy-Item -LiteralPath (Join-Path $NodeRuntimeDirectory 'vcruntime140.dll') -Destination $runtimeDestination -Force -ErrorAction SilentlyContinue
        Copy-Item -LiteralPath (Join-Path $NodeRuntimeDirectory 'vcruntime140_1.dll') -Destination $runtimeDestination -Force -ErrorAction SilentlyContinue
    }

    $bats = @(Get-ChildItem -LiteralPath $stageRoot -Recurse -File -Filter '*.bat')
    if ($bats.Count -gt 0) {
        throw ('O pacote portatil nao pode conter .bat: ' + (($bats | ForEach-Object { $_.Name }) -join ', '))
    }

    $payloadZip = Join-Path $tempRoot 'portable-payload.zip'
    Compress-Archive -Path (Join-Path $stageRoot '*') -DestinationPath $payloadZip -CompressionLevel Optimal

    # --- 2) o exe que embute o payload -----------------------------------
    $versionFile = Join-Path $tempRoot 'portable-version.txt'
    Set-Content -LiteralPath $versionFile -Value $version -Encoding ascii -NoNewline

    & $PythonPath -m PyInstaller `
        --noconfirm `
        --clean `
        --onefile `
        --windowed `
        --icon $iconFile `
        --name Atalaia-Portable `
        --distpath $distRoot `
        --workpath $workRoot `
        --specpath $workRoot `
        --add-data "$payloadZip;." `
        --add-data "$versionFile;." `
        $launcherFile
    if ($LASTEXITCODE -ne 0) {
        throw "O PyInstaller falhou com codigo $LASTEXITCODE."
    }

    $builtPortable = Join-Path $distRoot 'Atalaia-Portable.exe'
    if (!(Test-Path -LiteralPath $builtPortable -PathType Leaf)) {
        throw 'O Atalaia-Portable.exe nao foi gerado.'
    }
    Copy-Item -LiteralPath $builtPortable -Destination $OutputPath -Force

    Write-Output "Pacote portatil criado: $OutputPath"
    Write-Output ("Versao: {0} | Node embutido: {1}" -f $version, [bool]$NodeRuntimeDirectory)
} finally {
    Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
}
