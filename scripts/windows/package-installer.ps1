[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$NodeRuntimeDirectory,
    [Parameter(Mandatory = $true)]
    [string]$DesktopBundleDirectory,
    [string]$OutputPath
)

$ErrorActionPreference = 'Stop'

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$runtimeRoot = [IO.Path]::GetFullPath($NodeRuntimeDirectory)
$desktopBundleRoot = [IO.Path]::GetFullPath($DesktopBundleDirectory)
if (!(Test-Path -LiteralPath (Join-Path $runtimeRoot 'node.exe') -PathType Leaf)) {
    throw "Node.js nao encontrado em: $runtimeRoot"
}
if (!(Test-Path -LiteralPath (Join-Path $desktopBundleRoot 'Atalaia-Desktop.exe') -PathType Leaf)) {
    throw "O aplicativo desktop nao foi criado. Execute scripts\windows\build-desktop.ps1 antes de empacotar."
}

$package = Get-Content -LiteralPath (Join-Path $repoRoot 'package.json') -Raw | ConvertFrom-Json
$version = [string]$package.version
if ([string]::IsNullOrWhiteSpace($version)) {
    throw 'Nao encontrei a versao do Atalaia em package.json.'
}

if ([string]::IsNullOrWhiteSpace($OutputPath)) {
    $OutputPath = Join-Path $repoRoot 'dist\Atalaia-Setup.exe'
} elseif (![IO.Path]::IsPathRooted($OutputPath)) {
    $OutputPath = Join-Path $repoRoot $OutputPath
}
$OutputPath = [IO.Path]::GetFullPath($OutputPath)
$outputDirectory = Split-Path -Parent $OutputPath
if (!(Test-Path -LiteralPath $outputDirectory)) {
    New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
}

$isccCandidates = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 7\ISCC.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'),
    (Join-Path $env:ProgramFiles 'Inno Setup 7\ISCC.exe'),
    (Join-Path $env:ProgramFiles 'Inno Setup 6\ISCC.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 7\ISCC.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe')
)
$iscc = Get-Command 'ISCC.exe' -ErrorAction SilentlyContinue
if ($iscc) {
    $isccPath = $iscc.Source
} else {
    $isccPath = $isccCandidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
}
if (!$isccPath) {
    $uninstallRoots = @(
        'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall',
        'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall',
        'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall'
    )
    foreach ($root in $uninstallRoots) {
        $entry = Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue |
            ForEach-Object { Get-ItemProperty -LiteralPath $_.PSPath -ErrorAction SilentlyContinue } |
            Where-Object { $_.DisplayName -like 'Inno Setup*' -and $_.InstallLocation } |
            Select-Object -First 1
        if ($entry) {
            $candidate = Join-Path $entry.InstallLocation 'ISCC.exe'
            if (Test-Path -LiteralPath $candidate -PathType Leaf) {
                $isccPath = $candidate
                break
            }
        }
    }
}
if (!$isccPath) {
    throw 'Inno Setup (ISCC.exe) nao foi encontrado.'
}

$tempRoot = Join-Path ([IO.Path]::GetTempPath()) ('atalaia-installer-' + [guid]::NewGuid().ToString('N'))
$stagingRoot = Join-Path $tempRoot 'package'

try {
    New-Item -ItemType Directory -Path $stagingRoot -Force | Out-Null
    foreach ($relativePath in @(
        '.env.example',
        'public',
        'src',
        'scripts\windows\iniciar.vbs',
        'scripts\windows\parar.ps1',
        'scripts\windows\liberar-firewall.ps1'
    )) {
        $sourcePath = Join-Path $repoRoot $relativePath
        if (!(Test-Path -LiteralPath $sourcePath)) {
            throw "Arquivo ou pasta necessario nao encontrado: $relativePath"
        }
        $destinationPath = Join-Path $stagingRoot $relativePath
        $destinationDirectory = Split-Path -Parent $destinationPath
        if (!(Test-Path -LiteralPath $destinationDirectory)) {
            New-Item -ItemType Directory -Path $destinationDirectory -Force | Out-Null
        }
        Copy-Item -LiteralPath $sourcePath -Destination $destinationPath -Recurse
    }

    Copy-Item -LiteralPath $desktopBundleRoot -Destination (Join-Path $stagingRoot 'Atalaia-Desktop') -Recurse

    # Só o pacote de QR code é necessário (src/pairing.js usa vendor/QRCode),
    # igual ao pacote portátil: levar o node_modules inteiro só infla o instalador.
    $qrcodeSource = Join-Path $repoRoot 'node_modules\qrcode-terminal'
    $qrcodeDestination = Join-Path $stagingRoot 'node_modules\qrcode-terminal'
    if (Test-Path -LiteralPath $qrcodeSource -PathType Container) {
        New-Item -ItemType Directory -Path $qrcodeDestination -Force | Out-Null
        Copy-Item -LiteralPath (Join-Path $qrcodeSource 'vendor') -Destination $qrcodeDestination -Recurse -Force
        $qrcodeLicense = Join-Path $qrcodeSource 'LICENSE'
        if (Test-Path -LiteralPath $qrcodeLicense -PathType Leaf) {
            Copy-Item -LiteralPath $qrcodeLicense -Destination (Join-Path $qrcodeDestination 'LICENSE') -Force
        }
    }

    $stagedRuntime = Join-Path $stagingRoot 'runtime'
    New-Item -ItemType Directory -Path $stagedRuntime -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $runtimeRoot 'node.exe') -Destination $stagedRuntime
    Get-ChildItem -LiteralPath $runtimeRoot -Filter 'vcruntime*.dll' -File | Copy-Item -Destination $stagedRuntime
    $nodeLicense = Join-Path $runtimeRoot 'LICENSE'
    if (Test-Path -LiteralPath $nodeLicense -PathType Leaf) {
        Copy-Item -LiteralPath $nodeLicense -Destination (Join-Path $stagedRuntime 'NODE-LICENSE.txt')
    }

    $installerScript = Join-Path $PSScriptRoot 'installer.iss'
    $previousErrorAction = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $isccOutput = & $isccPath "/DAppVersion=$version" "/DSourceDir=$stagingRoot" "/DOutputDir=$outputDirectory" $installerScript 2>&1
    $isccExitCode = $LASTEXITCODE
    $ErrorActionPreference = $previousErrorAction
    $isccOutput | ForEach-Object { Write-Output ([string]$_) }
    if ($isccExitCode -ne 0) {
        $detail = ($isccOutput | ForEach-Object { [string]$_ }) -join ' | '
        throw "O Inno Setup falhou com codigo $isccExitCode. $detail"
    }

    $builtInstaller = Join-Path $outputDirectory 'Atalaia-Setup.exe'
    if (!(Test-Path -LiteralPath $builtInstaller -PathType Leaf)) {
        throw "O instalador esperado nao foi criado: $builtInstaller"
    }
    if ($builtInstaller -ne $OutputPath) {
        Move-Item -LiteralPath $builtInstaller -Destination $OutputPath -Force
    }
    Write-Output "Instalador criado: $OutputPath"
} finally {
    if (Test-Path -LiteralPath $tempRoot) {
        # SilentlyContinue: a limpeza nunca pode mascarar o erro original.
        Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}
