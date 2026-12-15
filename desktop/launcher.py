from __future__ import annotations

import ctypes
import json
import os
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlencode

import webview


def _find_app_root() -> Path:
    if not getattr(sys, "frozen", False):
        return Path(__file__).resolve().parents[1]

    executable_dir = Path(sys.executable).resolve().parent
    # Portable/installed builds keep Atalaia-Desktop inside the application
    # directory. Search upward instead of assuming a fixed nesting depth.
    for candidate in (executable_dir, *executable_dir.parents):
        if (
            (candidate / "src" / "agent.js").is_file()
            and (candidate / "scripts" / "windows" / "iniciar.vbs").is_file()
        ):
            return candidate
    return executable_dir.parent


def _find_ui_root() -> Path:
    if not getattr(sys, "frozen", False):
        return Path(__file__).resolve().parent / "ui"

    executable_dir = Path(sys.executable).resolve().parent
    bundle_dir = Path(getattr(sys, "_MEIPASS", executable_dir))
    candidates = (executable_dir / "ui", bundle_dir / "ui")
    for candidate in candidates:
        if (candidate / "index.html").is_file():
            return candidate
    return candidates[0]


APP_ROOT = _find_app_root()
UI_ROOT = _find_ui_root()

DATA_FILES = (
    ".token",
    ".pid",
    ".atalaia-rune-page.json",
    "porta.txt",
    "atalaia-config.json",
    "atalaia.log",
    "ip.txt",
)


class ControlCenter:
    def __init__(self, app_root: Path | None = None) -> None:
        self.root = app_root or APP_ROOT
        self.data_dir = self.root / "data"

    def _ensure_data_dir(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        for name in DATA_FILES:
            old_path = self.root / name
            new_path = self.data_dir / name
            if old_path.is_file() and not new_path.exists():
                shutil.move(str(old_path), str(new_path))

    def get_settings(self) -> dict[str, int | bool | str]:
        self._ensure_data_dir()
        port_path = self.data_dir / "porta.txt"
        port_text = port_path.read_text(encoding="ascii").strip() if port_path.exists() else "3000"
        try:
            port = int(port_text)
        except ValueError as exc:
            raise ValueError("A porta salva nao e um numero valido.") from exc
        if not 1 <= port <= 65535:
            raise ValueError("A porta salva precisa estar entre 1 e 65535.")

        config_path = self.data_dir / "atalaia-config.json"
        demo = False
        language = "pt-BR"
        if config_path.exists():
            try:
                config = json.loads(config_path.read_text(encoding="utf-8-sig"))
            except json.JSONDecodeError as exc:
                raise ValueError("O arquivo de ajustes do Atalaia esta invalido.") from exc
            if not isinstance(config, dict) or not isinstance(config.get("Demo", False), bool):
                raise ValueError("O modo demonstracao salvo nos ajustes e invalido.")
            demo = config.get("Demo", False)
            language = config.get("language", "pt-BR")
            if language not in ("pt-BR", "en"):
                raise ValueError("O idioma salvo nos ajustes e invalido.")
        return {"port": port, "demo": demo, "language": language}

    def save_settings(self, port: str | int, demo: bool) -> dict[str, str | int | bool]:
        if isinstance(port, bool):
            raise ValueError("Informe uma porta entre 1 e 65535.")
        try:
            parsed_port = int(str(port).strip())
        except ValueError as exc:
            raise ValueError("Informe uma porta entre 1 e 65535.") from exc
        if not 1 <= parsed_port <= 65535:
            raise ValueError("Informe uma porta entre 1 e 65535.")
        if not isinstance(demo, bool):
            raise ValueError("O modo demonstracao precisa ser ativado ou desativado.")

        self._ensure_data_dir()
        port_path = self.data_dir / "porta.txt"
        current_port: int | None = 3000
        if port_path.exists():
            try:
                current_port = int(port_path.read_text(encoding="ascii").strip())
            except ValueError:
                current_port = None
        if current_port != parsed_port:
            server_running = self._atalaia_process_running()
            if not server_running and current_port is not None:
                server_running = self._server_responding(current_port)
            if server_running:
                raise RuntimeError("Pare o servidor antes de alterar a porta.")

        port_path.write_text(str(parsed_port), encoding="ascii")
        config_path = self.data_dir / "atalaia-config.json"
        config = json.loads(config_path.read_text(encoding="utf-8-sig")) if config_path.exists() else {}
        language = config.get("language", "pt-BR") if isinstance(config, dict) else "pt-BR"
        if language not in ("pt-BR", "en"):
            language = "pt-BR"
        config_path.write_text(
            json.dumps({"Demo": demo, "language": language}, ensure_ascii=False),
            encoding="utf-8",
        )
        return {"ok": True, "message": "Ajustes salvos.", "port": parsed_port, "demo": demo, "language": language}

    def save_language(self, language: str) -> dict[str, str | bool]:
        if language not in ("pt-BR", "en"):
            raise ValueError("Selecione Português (Brasil) ou English.")
        settings = self.get_settings()
        config_path = self.data_dir / "atalaia-config.json"
        config_path.write_text(
            json.dumps({"Demo": bool(settings["demo"]), "language": language}, ensure_ascii=False),
            encoding="utf-8",
        )
        return {
            "ok": True,
            "language": language,
            "message": "Idioma salvo. A interface do celular será atualizada na próxima sincronização.",
        }

    def _atalaia_process_running(self) -> bool:
        pid_path = self.data_dir / ".pid"
        if not pid_path.exists():
            return False
        rows = pid_path.read_text(encoding="utf-8-sig").splitlines()
        try:
            process_id = int(rows[0].strip())
        except (IndexError, ValueError):
            return False
        if process_id < 1:
            return False

        environment = os.environ.copy()
        environment["ATALAIA_PID"] = str(process_id)
        environment["ATALAIA_AGENT"] = str(self.root / "src" / "agent.js")
        command = (
            "$ErrorActionPreference = 'Stop'; "
            "$target = 0; "
            "if (-not [int]::TryParse($env:ATALAIA_PID, [ref]$target)) { 'stopped'; exit 0 }; "
            "$process = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $target) "
            "-ErrorAction SilentlyContinue; "
            "$running = $process -and $process.Name -match '^node(\\.exe)?$' "
            "-and $process.CommandLine -match 'agent\\.js'; "
            "if ($running) { "
            "$expected = [IO.Path]::GetFullPath($env:ATALAIA_AGENT); "
            "$running = $process.CommandLine.IndexOf($expected, [StringComparison]::OrdinalIgnoreCase) -ge 0 "
            "}; "
            "if ($running) { 'running' } else { 'stopped' }"
        )
        result = subprocess.run(
            [
                "powershell.exe",
                "-NoLogo",
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                command,
            ],
            cwd=self.root,
            env=environment,
            check=True,
            capture_output=True,
            text=True,
            timeout=5,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        return result.stdout.strip() == "running"

    @staticmethod
    def _server_responding(port: int) -> bool:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/teste", timeout=1) as response:
                return "Atalaia:" in response.read(4096).decode("utf-8", errors="replace")
        except (OSError, TimeoutError, urllib.error.URLError):
            return False

    @staticmethod
    def _league_client_running() -> bool:
        result = subprocess.run(
            ["tasklist.exe", "/FI", "IMAGENAME eq LeagueClientUx.exe", "/FO", "CSV", "/NH"],
            check=True,
            capture_output=True,
            text=True,
            timeout=5,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        return '"LeagueClientUx.exe"' in result.stdout

    def get_status(self) -> dict[str, int | bool | str]:
        settings = self.get_settings()
        port = int(settings["port"])
        server_running = self._atalaia_process_running() or self._server_responding(port)
        return {
            "serverRunning": server_running,
            "leagueRunning": self._league_client_running(),
            "port": port,
            "demo": bool(settings["demo"]),
            "language": str(settings["language"]),
        }

    def start_server(self, port: str | int, demo: bool) -> dict[str, str | bool]:
        settings = self.save_settings(port, demo)
        if self._atalaia_process_running() or self._server_responding(int(settings["port"])):
            return {"ok": True, "message": "O Atalaia ja esta em execucao."}

        start_script = self.root / "scripts" / "windows" / "iniciar.vbs"
        if not start_script.is_file():
            raise FileNotFoundError(f"Script de inicializacao nao encontrado: {start_script}")
        subprocess.Popen(
            ["wscript.exe", str(start_script), "demo" if demo else "interface"],
            cwd=self.root,
            creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP,
        )
        return {"ok": True, "message": "Iniciando o servidor Atalaia..."}

    def stop_server(self) -> dict[str, str | bool]:
        if not self._atalaia_process_running():
            return {"ok": True, "message": "O servidor Atalaia ja esta parado."}

        stop_script = self.root / "scripts" / "windows" / "parar.ps1"
        if not stop_script.is_file():
            raise FileNotFoundError(f"Script de encerramento nao encontrado: {stop_script}")
        environment = os.environ.copy()
        environment["ATALAIA_STOP_SCRIPT"] = str(stop_script)
        subprocess.run(
            [
                "powershell.exe",
                "-NoLogo",
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                "& $env:ATALAIA_STOP_SCRIPT -Silent",
            ],
            cwd=self.root,
            env=environment,
            check=True,
            capture_output=True,
            text=True,
            timeout=15,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        return {"ok": True, "message": "Servidor Atalaia parado."}

    def liberar_firewall(self) -> dict[str, str | bool]:
        script = self.root / "scripts" / "windows" / "liberar-firewall.ps1"
        if not script.is_file():
            raise FileNotFoundError(f"Script de firewall nao encontrado: {script}")
        environment = os.environ.copy()
        environment["ATALAIA_FIREWALL_SCRIPT"] = str(script)
        try:
            subprocess.run(
                [
                    "powershell.exe",
                    "-NoLogo",
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-Command",
                    "& $env:ATALAIA_FIREWALL_SCRIPT -Silent",
                ],
                cwd=self.root,
                env=environment,
                check=True,
                capture_output=True,
                text=True,
                timeout=20,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
        except subprocess.CalledProcessError:
            return {
                "ok": False,
                "message": "Nao foi possivel abrir a permissao do Windows. Tente de novo.",
            }
        return {
            "ok": True,
            "message": "Confirme a permissao do Windows para liberar a porta.",
        }

    def get_pairing_url(self) -> str | None:
        port = int(self.get_settings()["port"])
        if not self._server_responding(port):
            return None
        return f"http://localhost:{port}/pareamento"

    def get_dashboard_url(self) -> str | None:
        port = int(self.get_settings()["port"])
        if not self._server_responding(port):
            return None
        token_path = self.data_dir / ".token"
        token = token_path.read_text(encoding="utf-8").strip() if token_path.exists() else ""
        if not token:
            return None
        return f"http://localhost:{port}/?{urlencode({'t': token})}"

    def create_shortcut(self) -> dict[str, str | bool]:
        if getattr(sys, "frozen", False):
            target = Path(sys.executable).resolve()
        else:
            target = self.root / "Atalaia.bat"
        if not target.is_file():
            raise FileNotFoundError(f"Atalho nao criado: arquivo nao encontrado em {target}")
        environment = os.environ.copy()
        environment["ATALAIA_SHORTCUT_TARGET"] = str(target)
        environment["ATALAIA_SHORTCUT_WORKDIR"] = str(self.root)
        command = (
            "$shell = New-Object -ComObject WScript.Shell; "
            "$shortcut = $shell.CreateShortcut([IO.Path]::Combine("
            "[Environment]::GetFolderPath('Desktop'), 'Atalaia.lnk')); "
            "$shortcut.TargetPath = $env:ATALAIA_SHORTCUT_TARGET; "
            "$shortcut.WorkingDirectory = $env:ATALAIA_SHORTCUT_WORKDIR; "
            "$shortcut.Description = 'Abrir o Atalaia'; "
            "$shortcut.Save()"
        )
        subprocess.run(
            [
                "powershell.exe",
                "-NoLogo",
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                command,
            ],
            cwd=self.root,
            env=environment,
            check=True,
            capture_output=True,
            text=True,
            timeout=15,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        return {"ok": True, "message": "Atalho criado na area de trabalho."}


def _webview2_installed() -> bool:
    import winreg

    key_path = r"Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    locations = (
        (winreg.HKEY_LOCAL_MACHINE, key_path, winreg.KEY_WOW64_64KEY),
        (winreg.HKEY_LOCAL_MACHINE, key_path, winreg.KEY_WOW64_32KEY),
        (winreg.HKEY_CURRENT_USER, key_path, 0),
    )
    for hive, path, view in locations:
        try:
            with winreg.OpenKey(hive, path, 0, winreg.KEY_READ | view) as key:
                version, _ = winreg.QueryValueEx(key, "pv")
        except OSError:
            continue
        if isinstance(version, str) and version not in ("", "0.0.0.0"):
            return True
    return False


def _show_message(message: str, title: str = "Atalaia") -> None:
    ctypes.windll.user32.MessageBoxW(None, message, title, 0x10)


def main() -> int:
    if os.name != "nt":
        print("A central visual do Atalaia requer Windows.")
        return 1
    if not _webview2_installed():
        _show_message(
            "O Microsoft Edge WebView2 Runtime nao foi encontrado.\n\n"
            "Instale o runtime oficial e abra o Atalaia novamente:\n"
            "https://developer.microsoft.com/microsoft-edge/webview2/",
            "Runtime necessario",
        )
        return 1

    try:
        control_center = ControlCenter()
        # Read the saved language before WebView2 creates the window, so the
        # interface starts in the correct language instead of switching later.
        language = str(control_center.get_settings()["language"])
        ui_url = (UI_ROOT / "index.html").as_uri() + "?" + urlencode({"lang": language})
        webview.create_window(
            "Atalaia",
            ui_url,
            js_api=control_center,
            width=1080,
            height=740,
            min_size=(900, 620),
            background_color="#0c0a1d",
        )
        webview.start(gui="edgechromium", debug=False, icon=str(UI_ROOT / "atalaia.ico"))
    except Exception as exc:
        data_dir = APP_ROOT / "data"
        try:
            data_dir.mkdir(parents=True, exist_ok=True)
            with (data_dir / "desktop.log").open("a", encoding="utf-8") as log:
                log.write(f"{type(exc).__name__}: {exc}\n")
        except OSError as log_error:
            _show_message(
                f"Nao foi possivel iniciar a central do Atalaia: {exc}\n\n"
                f"Tambem nao foi possivel gravar o log: {log_error}",
                "Falha ao iniciar",
            )
            return 1
        _show_message(
            f"Nao foi possivel iniciar a central do Atalaia: {exc}\n\n"
            f"Detalhes salvos em {data_dir / 'desktop.log'}.",
            "Falha ao iniciar",
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
