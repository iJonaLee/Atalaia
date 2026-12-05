[CmdletBinding()]
param(
    [string]$OutputPath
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
if (Test-Path -LiteralPath $OutputPath) {
    throw "O arquivo de destino ja existe: $OutputPath"
}

$outputDirectory = Split-Path -Parent $OutputPath
if (!(Test-Path -LiteralPath $outputDirectory)) {
    New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
}

$tempRoot = Join-Path ([IO.Path]::GetTempPath()) ('atalaia-portable-' + [guid]::NewGuid().ToString('N'))
$stagingRoot = Join-Path $tempRoot 'package'
$requiredFiles = @(
    'Atalaia.bat',
    '.env.example',
    'public\atalaia-mark.svg',
    'public\index.html',
    'scripts\windows\Atalaia-Interface.ps1',
    'scripts\windows\iniciar.vbs',
    'scripts\windows\parar.bat',
    'src\agent.js',
    'src\coach.js',
    'src\riot-match.js'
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

    $readme = @"
ATALAIA PORTATIL - versao $version

REQUISITOS
- Windows
- Node.js 18 ou mais recente: https://nodejs.org/en/download/
- Client do League of Legends instalado no computador

COMO INICIAR
1. Extraia todos os arquivos deste ZIP para uma pasta.
2. Execute Atalaia.bat.
3. Na central do Atalaia, clique em Iniciar Atalaia.
4. Para usar no celular, abra a aba de pareamento e escaneie o QR code.
   O computador e o celular precisam estar na mesma rede Wi-Fi.

Para experimentar sem o client, ative o modo demonstracao nos ajustes.
As configuracoes e os dados de pareamento ficam na pasta data, ao lado deste arquivo.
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
