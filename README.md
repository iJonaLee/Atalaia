<div align="center">
  <img src="public/atalaia-mark.svg" alt="Símbolo do Atalaia" width="104">
  <h1>Atalaia</h1>
  <p><strong>Seu companion local de League of Legends, no computador e no celular.</strong></p>
  <p>Consulte informações do client, acompanhe a partida e use um guia contextual pelo celular na mesma rede Wi-Fi.</p>
  <p>
    <a href="https://ijonalee.github.io/Atalaia/"><strong>Página de download</strong></a>
    ·
    <a href="https://patreon.com/ProjetAtalaia?utm_medium=unknown&utm_source=join_link&utm_campaign=creatorshare_creator&utm_content=copyLink"><strong>Apoie no Patreon</strong></a>
    ·
    <a href="https://github.com/iJonaLee/Atalaia/releases/latest/download/Atalaia-Portable.exe"><strong>Baixar portátil</strong></a>
    ·
    <a href="https://github.com/iJonaLee/Atalaia/releases/latest/download/Atalaia-Setup.exe">Baixar instalador para Windows</a>
    ·
    <a href="https://github.com/iJonaLee/Atalaia/releases">Todas as versões</a>
  </p>
  <p>
    <a href="https://github.com/iJonaLee/Atalaia/actions/workflows/ci.yml">
      <img src="https://github.com/iJonaLee/Atalaia/actions/workflows/ci.yml/badge.svg?branch=main" alt="Verificações automatizadas">
    </a>
    <a href="https://github.com/iJonaLee/Atalaia/releases/latest">
      <img src="https://img.shields.io/github/v/release/iJonaLee/Atalaia?label=vers%C3%A3o" alt="Última versão publicada">
    </a>
  </p>
</div>

**Languages:** **English** · [Português (Brasil)](README.pt-BR.md)

---

## What is Atalaia?

**Atalaia** is a local companion for *League of Legends*. It connects the game client on your computer to a web interface made for your phone. That way you can check information and follow companion features from another device on the same Wi-Fi network, without installing an app on your phone.

The server and the interface run on your computer. Pairing with the phone is done through a QR code containing a local token; keep that code private and use Atalaia only on a trusted network.

> **Important:** Atalaia is an independent project with no affiliation, sponsorship, or endorsement from Riot Games. Recommendation features are heuristics and do not guarantee results.

## What you get

- **Client tracking:** queue, match alerts, champion select, loading, profile, and other information available in the League Client.
- **Phone interface:** pair via QR code and use the panel in the phone browser connected to the same Wi-Fi network as the computer.
- **Contextual coach:** matchup suggestions, a plan per game phase, items, and next purchases, all calculated locally on your PC.
- **My client:** profile information, rank, recent matches, party and queue, online friends, available champions, and the balances the client provides.
- **Demo mode:** explore the interface without connecting to the League client.
- **Local privacy:** the pairing token, settings, and logs stay in the `data/` folder, which is never sent to GitHub.

Atalaia only sends the client the action you request. Match confirmations, picks, champion locks, and purchases remain under your control.

## Languages

The desktop center (launcher) and the phone interface are available in **Portuguese (Brazil)** and **English**. Choose the language in **Settings → App language**: the preference is saved in `data/atalaia-config.json` and applied to the launcher, the panel opened on the PC, and the page on the phone. Texts without a translation are kept in the original language.

## Download

### Windows installer

Download [Atalaia-Setup.exe](https://github.com/iJonaLee/Atalaia/releases/latest/download/Atalaia-Setup.exe) from the [Releases](https://github.com/iJonaLee/Atalaia/releases) page. The 64-bit Windows installer bundles the Node.js runtimes and the desktop center, creates a Start menu shortcut, and offers an optional desktop shortcut. You do not need to install Node.js or Python separately. The center uses the Microsoft Edge WebView2 Runtime; it ships with Windows 11 and is installed on most Windows 10 computers. If it is not available, install it from the [Microsoft website](https://developer.microsoft.com/microsoft-edge/webview2/).

### Portable (single file)

[Atalaia-Portable.exe](https://github.com/iJonaLee/Atalaia/releases/latest/download/Atalaia-Portable.exe) installs nothing: it is a single icon with the whole package inside. On first run it extracts the files to `%LOCALAPPDATA%\Atalaia` (the `data/` folder with the token, port, and settings is preserved) and opens the desktop center. On later runs it detects the version and goes straight to the center. Node.js does not need to be installed: the runtime is bundled; only the Microsoft Edge WebView2 Runtime is required. If the QR code does not open on your phone, use the **Liberar firewall** (Release firewall) button on the pairing tab. The center's HTML, CSS, and JavaScript files live in `%LOCALAPPDATA%\Atalaia\Atalaia-Desktop\ui\` and can be edited without rebuilding.

### Verify your downloads

Every release also publishes a [`SHA256SUMS.txt`](https://github.com/iJonaLee/Atalaia/releases/latest/download/SHA256SUMS.txt) with the SHA-256 hash of both `.exe` files. To check that a download is intact, compare it with the hash calculated on your machine:

```powershell
# Windows (PowerShell)
(Get-FileHash .\Atalaia-Setup.exe -Algorithm SHA256).Hash
```

```bash
# Linux/macOS (or Git Bash)
sha256sum Atalaia-Setup.exe
```

The value (hexadecimal, without dashes) must match the corresponding line in `SHA256SUMS.txt`.

## Getting started on Windows

1. Download and run the [Atalaia installer](https://github.com/iJonaLee/Atalaia/releases/latest/download/Atalaia-Setup.exe).
2. Open Atalaia from the Start menu or the desktop shortcut.
3. In the Atalaia center, select **Iniciar Atalaia** (Start Atalaia). To test without League, enable demo mode in settings.
4. Open pairing from the QR code icon and scan it with your phone. The computer and the phone must be on the same Wi-Fi network.
5. Keep Atalaia and the League client open while you use the companion.

Port and demo mode options are saved locally in `data/` and applied on the next start. Uninstalling Atalaia does not remove that folder or your local data.

To run without installing anything, download and run the [portable](https://github.com/iJonaLee/Atalaia/releases/latest/download/Atalaia-Portable.exe); it extracts the files itself and opens the center. If it is not on the computer yet, install the [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).

## How the coach works

During the match, the guide is calculated on your PC and can show:

- **Matchup:** aggressive, balanced, or passive style, a plan per phase, and alerts about the opponent. The style can update with live data; if the enemy lane is not detected, you can select it manually.
- **Items:** suggestions based on the champion's style, the next purchase with components discounted, the missing gold, and situational items with the reason for the recommendation.
- **Runes:** reads the pages recommended by the client itself for the champion and lane. The **Usar no LoL** (Use in LoL) button creates or updates a temporary page named `Atalaia - Runas` and selects it in the client; this only happens when you tap the button.

The suggestions are **heuristics**, combining champion traits, Data Dragon data, and information available during the game. They are not global win-rate statistics nor performance guarantees. Items are tied to the current patch; if the client has no room left for rune pages, free one up before using this feature.

### Personal match history via Riot Match-V5 (optional)

The coach can compare the current champion and role with up to 10 recent Ranked Solo/Duo matches of your own, filtered to the same primary/secondary patch version. The sample is small: your observed personal rate and final items do not represent the meta, the purchase order, or causality. Without a key, a network, or enough data, the coach keeps the local heuristics.

To enable it:

1. Copy `.env.example` to `.env` in the project folder.
2. Enter your local Riot key and routing region:

   ```env
   RIOT_API_KEY=RGAPI-sua-chave-local
   RIOT_ROUTING_REGION=americas
   ```

3. Restart Atalaia.

Accepted regions: `americas`, `asia`, `europe`, and `sea`. For Brazil, use `americas`. The key is never sent to the phone or written to the logs; never publish or share it.

Atalaia does not scrape third-party sites. Using the Riot APIs and the League Client API is subject to the [Riot developer policies](https://developer.riotgames.com/policies/general), including product registration and auditing.

## Development

The server requires Node.js 18 or newer. To run the desktop center from source, use Python 3.12 and the Microsoft Edge WebView2 Runtime.

```sh
npm ci          # installs the locked dependencies
npm start       # starts the server connected to the League client
npm run demo    # starts the demo without connecting to the client
npm run check   # checks the syntax of the JS files
npm test        # runs the tests
python -m pip install -r desktop/requirements.txt
python desktop/launcher.py
```

### Project structure

- `src/` — server and companion logic.
- `public/` — web interface used on the phone.
- `desktop/` — launcher, dependencies, and desktop window interface (`ui/`).
- `test/` and `desktop/tests/` — server and desktop launcher tests.
- `scripts/windows/` — start, stop, and packaging scripts for Windows.
- `docs/` — public project page.
- `.github/workflows/` — CI and publishing automations for GitHub.
- `data/` — local settings, token, and logs; ignored by Git.
- `build/` and `dist/` — temporary files and generated packages; ignored by Git.

In the repository, `Atalaia.bat` remains the development shortcut to open the center; in the distributed package, the entry point is `Atalaia-Desktop\Atalaia-Desktop.exe`. The internal Windows scripts live in `scripts/windows/` (`.ps1`), and the root `.bat` files are only wrappers for local use. The distributed executable keeps the Python license and the licenses of every dependency in `desktop/requirements.txt` under `Atalaia-Desktop/THIRD-PARTY-LICENSES/`. To build the local center executable, install the dependencies above and run `powershell -ExecutionPolicy Bypass -File .\scripts\windows\build-desktop.ps1`.


## Privacy and local data

The QR code contains the local pairing token. Do not publish or share the QR code. The token, the server PID, the logs, and the local settings live in `data/`, a directory ignored by Git.

If you configure the optional Riot API, keep the key in `.env`. That file is also ignored by Git. Raw Match-V5 responses are not written to disk; the personal data the coach needs stays in memory for up to six hours.

## License

This project does not grant a license to use it. Public availability on GitHub does not automatically grant permission to reuse, modify, or redistribute the code.
