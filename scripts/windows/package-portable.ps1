[CmdletBinding()]
param(
    [string]$OutputPath,
    [string]$DesktopBundleDirectory
)

$ErrorActionPreference = 'Stop'

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$package = Get-Content -LiteralPath (Join-Path $repoRoot 'package.json') -Raw | ConvertFrom-Json
$version = [string]$package.version
if ([string]::IsNullOrWhiteSpace($version)) {
    throw 'Nao encontrei a versao do Atalaia em package.json.'
}

if ([string]::IsNullOrWhiteSpace($OutputPath)) {
    $OutputPath = Join-Path $repoRoot 'dist\Atalaia-Portable.zip'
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
if (Test-Path -LiteralPath $OutputPath) {
    throw "O arquivo de destino ja existe: $OutputPath"
}
if (!(Test-Path -LiteralPath (Join-Path $DesktopBundleDirectory 'Atalaia-Desktop.exe') -PathType Leaf)) {
    throw "O aplicativo desktop nao foi criado. Execute scripts\windows\build-desktop.ps1 antes de empacotar."
}

$outputDirectory = Split-Path -Parent $OutputPath
if (!(Test-Path -LiteralPath $outputDirectory)) {
    New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
}

$tempRoot = Join-Path ([IO.Path]::GetTempPath()) ('atalaia-portable-' + [guid]::NewGuid().ToString('N'))
$stagingRoot = Join-Path $tempRoot 'package'
$requiredFiles = @(
    '.env.example',
    'public\atalaia-mark.svg',
    'public\index.html',
    'scripts\windows\iniciar.vbs',
    'scripts\windows\parar.ps1',
    'scripts\windows\liberar-firewall.ps1'
)

try {
    New-Item -ItemType Directory -Path $stagingRoot -Force | Out-Null
    foreach ($relativePath in $requiredFiles) {
        $sourcePath = Join-Path $repoRoot $relativePath
        if (!(Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
            throw "Arquivo necessario nao encontrado: $relativePath"
        }

        $destinationPath = Join-Path $stagingRoot $relativePath
        $destinationDirectory = Split-Path -Parent $destinationPath
        if (!(Test-Path -LiteralPath $destinationDirectory)) {
            New-Item -ItemType Directory -Path $destinationDirectory -Force | Out-Null
        }
        Copy-Item -LiteralPath $sourcePath -Destination $destinationPath
    }

    Copy-Item -LiteralPath (Join-Path $repoRoot 'src') -Destination (Join-Path $stagingRoot 'src') -Recurse
    $sourceModules = @(Get-ChildItem -LiteralPath (Join-Path $stagingRoot 'src') -Filter '*.js' -File)
    if ($sourceModules.Count -eq 0) {
        throw 'Nenhum modulo JavaScript foi copiado para o pacote portatil.'
    }

    Copy-Item -LiteralPath $DesktopBundleDirectory -Destination (Join-Path $stagingRoot 'Atalaia-Desktop') -Recurse

    $qrPackage = Join-Path $repoRoot 'node_modules\qrcode-terminal'
    if (!(Test-Path -LiteralPath (Join-Path $qrPackage 'vendor\QRCode\index.js') -PathType Leaf)) {
        throw 'A dependencia qrcode-terminal nao foi instalada. Execute npm ci antes de empacotar.'
    }
    $stagedQrPackage = Join-Path $stagingRoot 'node_modules\qrcode-terminal'
    New-Item -ItemType Directory -Path $stagedQrPackage -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $qrPackage 'vendor') -Destination $stagedQrPackage -Recurse
    Copy-Item -LiteralPath (Join-Path $qrPackage 'package.json') -Destination $stagedQrPackage
    Copy-Item -LiteralPath (Join-Path $qrPackage 'LICENSE') -Destination $stagedQrPackage

    $readme = @"
ATALAIA PORTATIL - versao $version

REQUISITOS
- Windows
- Node.js 18 ou mais recente: https://nodejs.org/en/download/
- Microsoft Edge WebView2 Runtime: https://developer.microsoft.com/microsoft-edge/webview2/
- Client do League of Legends instalado no computador

COMO INICIAR
1. Extraia todos os arquivos deste ZIP para uma pasta.
2. Execute Atalaia-Desktop\Atalaia-Desktop.exe.
3. Na central do Atalaia, clique em Iniciar Atalaia.
4. Para usar no celular, abra a aba de pareamento e escaneie o QR code.
   O computador e o celular precisam estar na mesma rede Wi-Fi.
   Se o QR nao abrir no celular, clique em Liberar firewall na aba de pareamento.

Para experimentar sem o client, ative o modo demonstracao nos ajustes.
As configuracoes e os dados de pareamento ficam na pasta data, ao lado deste arquivo.
Os arquivos HTML, CSS e JavaScript da central ficam em Atalaia-Desktop\ui\ e podem ser editados sem recompilar.
Nao compartilhe o QR code: ele contem o token local de acesso.
"@
    Set-Content -LiteralPath (Join-Path $stagingRoot 'LEIA-ME.txt') -Value $readme -Encoding UTF8

    Compress-Archive -Path (Join-Path $stagingRoot '*') -DestinationPath $OutputPath -CompressionLevel Optimal
    Write-Output "Pacote portatil criado: $OutputPath"
} finally {
    if (Test-Path -LiteralPath $tempRoot) {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force
    }
}
