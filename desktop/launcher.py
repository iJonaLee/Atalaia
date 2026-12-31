from __future__ import annotations

import ctypes
import hashlib
import json
import os
import re
import shutil
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlencode, urlsplit

# O pywebview é importado dentro de main(): os testes unitários da central
# não devem exigir a biblioteca instalada.


if getattr(sys, "frozen", False):
    APP_ROOT = Path(sys.executable).resolve().parent.parent
    UI_ROOT = Path(sys.executable).resolve().parent / "ui"
else:
    APP_ROOT = Path(__file__).resolve().parents[1]
    UI_ROOT = Path(__file__).resolve().parent / "ui"

DATA_FILES = (
    ".token",
    ".pid",
    ".atalaia-rune-page.json",
    "porta.txt",
    "atalaia-config.json",
    "atalaia.log",
    "ip.txt",
)

# Quanto tempo um status consultado vale ser reaproveitado (segundos).
STATUS_CACHE_SECONDS = 5.0
# Tempo máximo de espera pelo token do painel antes de reportar "pendente".
DASHBOARD_WAIT_SECONDS = 4.0

# Versao atual do Atalaia (sincronizada com package.json).
ATALAIA_VERSION = "0.1.8"
# Repositorio do GitHub usado para deteccao de atualizacoes.
GITHUB_REPO = "iJonaLee/Atalaia"
GITHUB_API_LATEST = f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest"
# Tempo limite para requisicoes de atualizacao (segundos).
UPDATE_REQUEST_TIMEOUT = 15
# Modos de atualizacao suportados.
UPDATE_MODES = ("automatic", "manual", "notify")
# Asset que cada distribuicao consome no GitHub Releases. Quem roda a partir
# do codigo ('dev') nao tem download direto: a UI abre a pagina de releases.
UPDATE_ASSETS = {"portable": "Atalaia-Portable.exe", "installed": "Atalaia-Setup.exe"}
# Arquivo de hashes publicado junto dos assets em cada release.
CHECKSUMS_ASSET_NAME = "SHA256SUMS.txt"
# Enderecos que a central pode abrir no navegador (API open_url).
UPDATE_URL_ALLOWLIST = ("https://github.com/iJonaLee/Atalaia",)
# Hash no formato sha256sum: 64 digitos hexadecimais.
_SHA256_HEX = re.compile(r"^[0-9a-fA-F]{64}$")
# Linha do sha256sum: "hash  arquivo" ou "hash *arquivo" (modo binario).
_SHA256_LINE = re.compile(r"^([0-9a-fA-F]{64})[ \t]+\*?(.+)$")


def parse_sha256_sums(text: str, filename: str) -> str | None:
    """Extrai o SHA-256 de ``filename`` de um arquivo no formato sha256sum.

    Aceita as duas saidas do utilitario (``hash  arquivo`` e ``hash *arquivo``
    no modo binario), ignora as demais linhas e devolve None quando nao acha.
    """
    for line in text.splitlines():
        match = _SHA256_LINE.match(line.strip())
        if match and match.group(2) == filename:
            return match.group(1).lower()
    return None


def detect_distribution(
    executable: Path | str | None = None,
    environ: dict[str, str] | None = None,
) -> str:
    """Classifica a copia em execucao: 'portable', 'installed' ou 'dev'.

    O portatil extrai para ``%LOCALAPPDATA%\\Atalaia`` e o instalador grava em
    ``%LOCALAPPDATA%\\Programs\\Atalaia``; qualquer outra localizacao (por
    exemplo o repositorio de desenvolvimento) nao tem asset proprio.
    """
    exe = Path(executable if executable is not None else sys.executable).resolve()
    env = environ if environ is not None else os.environ
    base = Path(env.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
    for kind, root in (
        ("installed", base / "Programs" / "Atalaia"),
        ("portable", base / "Atalaia"),
    ):
        try:
            exe.relative_to(root.resolve())
        except ValueError:
            continue
        return kind
    return "dev"


def is_allowed_update_url(url: str) -> bool:
    """True quando ``url`` esta sob um dos prefixos permitidos do open_url."""
    return any(
        url == prefix
        or url.startswith(prefix + "/")
        or url.startswith(prefix + "?")
        or url.startswith(prefix + "#")
        for prefix in UPDATE_URL_ALLOWLIST
    )


def _ps_quote(value: str) -> str:
    """Envolve um valor em aspas simples do PowerShell (escapa as internas)."""
    return "'" + value.replace("'", "''") + "'"


@dataclass(frozen=True)
class Settings:
    """Ajustes locais validados do Atalaia."""

    port: int
    demo: bool
    language: str = "pt-BR"
    update_mode: str = "notify"


class PowerShellFailure(RuntimeError):
    """Falha de subprocesso do Windows traduzida em mensagem amigável."""


class ControlCenter:
    def __init__(self, app_root: Path | None = None) -> None:
        self.root = app_root or APP_ROOT
        self.data_dir = self.root / "data"
        self._status_cache: dict[str, int | bool | str] | None = None
        self._status_cache_at = 0.0

    # ------------------------------------------------------------------
    # Infraestrutura
    # ------------------------------------------------------------------
    def _log(self, message: str) -> None:
        """Registra um detalhe técnico em data/desktop.log sem derrubar a UI."""
        try:
            self.data_dir.mkdir(parents=True, exist_ok=True)
            with (self.data_dir / "desktop.log").open("a", encoding="utf-8") as log:
                log.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {message}\n")
        except OSError:
            pass

    def _ensure_data_dir(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        for name in DATA_FILES:
            old_path = self.root / name
            new_path = self.data_dir / name
            if old_path.is_file() and not new_path.exists():
                try:
                    shutil.move(str(old_path), str(new_path))
                except OSError as exc:
                    self._log(f"nao consegui mover {old_path} para {new_path}: {exc}")

    def _atomic_write(self, path: Path, text: str, encoding: str) -> None:
        """Grava em um arquivo temporário e troca de forma atômica."""
        temp_path = path.with_name(path.name + ".tmp")
        try:
            temp_path.write_text(text, encoding=encoding)
            os.replace(temp_path, path)
        except OSError as exc:
            self._log(f"nao consegui gravar {path}: {exc}")
            try:
                temp_path.unlink()
            except OSError:
                pass
            raise RuntimeError("Não foi possível salvar os ajustes no computador.") from exc

    def _run_checked(
        self,
        args: list[str],
        *,
        timeout: int,
        env: dict[str, str] | None,
        failure: str,
    ) -> subprocess.CompletedProcess[str]:
        """Executa um comando de console sem janela, com erro amigável."""
        try:
            return subprocess.run(
                args,
                cwd=self.root,
                env=env,
                check=True,
                capture_output=True,
                text=True,
                # PowerShell 5.1 emite OEM no pipe; sem fixar o encoding uma saída
                # inesperada derrubaria com UnicodeDecodeError (não tratado abaixo).
                encoding="utf-8",
                errors="replace",
                timeout=timeout,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except subprocess.CalledProcessError as exc:
            detail = ((exc.stderr or "") + (exc.stdout or "")).strip()
            self._log(f"comando falhou ({args[0]}, codigo {exc.returncode}): {detail[:500]}")
            raise PowerShellFailure(failure) from exc
        except subprocess.TimeoutExpired as exc:
            self._log(f"comando excedeu {timeout}s: {args[0]}")
            raise PowerShellFailure(failure) from exc
        except OSError as exc:
            self._log(f"nao consegui executar {args[0]}: {exc}")
            raise PowerShellFailure(failure) from exc

    def _run_powershell(
        self,
        command: str,
        *,
        timeout: int = 15,
        env: dict[str, str] | None = None,
        failure: str,
    ) -> subprocess.CompletedProcess[str]:
        return self._run_checked(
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
            timeout=timeout,
            env=env,
            failure=failure,
        )

    def _invalidate_status_cache(self) -> None:
        self._status_cache = None

    # ------------------------------------------------------------------
    # Ajustes
    # ------------------------------------------------------------------
    def _read_port(self, default: int | None = 3000) -> int | None:
        """Lê a porta salva; None quando o arquivo está ilegível ou inválido."""
        port_path = self.data_dir / "porta.txt"
        if not port_path.is_file():
            return default
        try:
            text = port_path.read_text(encoding="ascii").strip()
        except (OSError, UnicodeDecodeError) as exc:
            self._log(f"nao consegui ler a porta salva: {exc}")
            return None
        try:
            return int(text)
        except ValueError:
            return None

    def _read_config(self) -> dict:
        """Lê data/atalaia-config.json; nunca deixa exceção crua escapar."""
        config_path = self.data_dir / "atalaia-config.json"
        if not config_path.is_file():
            return {}
        try:
            raw = config_path.read_text(encoding="utf-8-sig")
        except (OSError, UnicodeDecodeError) as exc:
            self._log(f"nao consegui ler os ajustes: {exc}")
            raise ValueError("O arquivo de ajustes do Atalaia está inválido.") from exc
        try:
            config = json.loads(raw)
        except json.JSONDecodeError as exc:
            self._log(f"ajustes corrompidos: {exc}")
            raise ValueError("O arquivo de ajustes do Atalaia está inválido.") from exc
        if not isinstance(config, dict):
            raise ValueError("O arquivo de ajustes do Atalaia está inválido.")
        return config

    def _write_config(self, config: dict) -> None:
        self._atomic_write(
            self.data_dir / "atalaia-config.json",
            json.dumps(config, ensure_ascii=False),
            "utf-8",
        )

    def get_settings(self) -> Settings:
        self._ensure_data_dir()
        port = self._read_port()
        if port is None:
            raise ValueError("A porta salva não é um número válido.")
        if not 1 <= port <= 65535:
            raise ValueError("A porta salva precisa estar entre 1 e 65535.")

        config = self._read_config()
        demo = config.get("Demo", False)
        if not isinstance(demo, bool):
            raise ValueError("O modo demonstração salvo nos ajustes é inválido.")
        language = config.get("language", "pt-BR")
        if language not in ("pt-BR", "en"):
            raise ValueError("O idioma salvo nos ajustes é inválido.")
        update_mode = config.get("updateMode", "notify")
        if update_mode not in UPDATE_MODES:
            update_mode = "notify"
        return Settings(port=port, demo=demo, language=language, update_mode=update_mode)

    def _apply_settings(self, port: str | int, demo: bool) -> Settings:
        """Valida tudo antes de qualquer escrita e grava de forma atômica."""
        if isinstance(port, bool):
            raise ValueError("Informe uma porta entre 1 e 65535.")
        try:
            parsed_port = int(str(port).strip())
        except ValueError as exc:
            raise ValueError("Informe uma porta entre 1 e 65535.") from exc
        if not 1 <= parsed_port <= 65535:
            raise ValueError("Informe uma porta entre 1 e 65535.")
        if not isinstance(demo, bool):
            raise ValueError("O modo demonstração precisa ser ativado ou desativado.")

        self._ensure_data_dir()
        # Os ajustes sao lidos (e validados) antes de gravar a porta.
        config = self._read_config()
        language = config.get("language", "pt-BR")
        if language not in ("pt-BR", "en"):
            language = "pt-BR"
        update_mode = config.get("updateMode", "notify")
        if update_mode not in UPDATE_MODES:
            update_mode = "notify"

        current_port = self._read_port()
        if current_port != parsed_port:
            server_running = self._atalaia_process_running()
            if not server_running and current_port is not None:
                server_running = self._server_responding(current_port)
            if server_running:
                raise RuntimeError("Pare o servidor antes de alterar a porta.")

        self._atomic_write(self.data_dir / "porta.txt", str(parsed_port), "ascii")
        self._write_config({"Demo": demo, "language": language, "updateMode": update_mode})
        self._invalidate_status_cache()
        return Settings(port=parsed_port, demo=demo, language=language, update_mode=update_mode)

    def save_settings(self, port: str | int, demo: bool) -> dict[str, str | int | bool]:
        settings = self._apply_settings(port, demo)
        return {
            "ok": True,
            "message": "Ajustes salvos.",
            "port": settings.port,
            "demo": settings.demo,
            "language": settings.language,
            "updateMode": settings.update_mode,
        }

    def save_language(self, language: str) -> dict[str, str | bool]:
        if language not in ("pt-BR", "en"):
            raise ValueError("Selecione Português (Brasil) ou English.")
        settings = self.get_settings()
        self._write_config({"Demo": settings.demo, "language": language, "updateMode": settings.update_mode})
        self._invalidate_status_cache()
        return {
            "ok": True,
            "language": language,
            "message": "Idioma salvo. O launcher, o painel do PC e o celular usarão o idioma selecionado.",
        }

    def save_update_mode(self, update_mode: str) -> dict[str, str | bool]:
        if update_mode not in UPDATE_MODES:
            raise ValueError("Selecione um modo de atualização válido.")
        settings = self.get_settings()
        self._write_config({"Demo": settings.demo, "language": settings.language, "updateMode": update_mode})
        self._invalidate_status_cache()
        return {
            "ok": True,
            "updateMode": update_mode,
            "message": "Modo de atualização salvo.",
        }

    # ------------------------------------------------------------------
    # Processos e servidor
    # ------------------------------------------------------------------
    def _atalaia_process_running(self) -> bool:
        """Confere se o PID salvo ainda é o processo do Atalaia.

        A validação mora em scripts/windows/parar.ps1 (-Check), que é a
        mesma fonte de verdade usada para encerrar o servidor.
        """
        pid_path = self.data_dir / ".pid"
        if not pid_path.exists():
            return False
        try:
            rows = pid_path.read_text(encoding="utf-8-sig").splitlines()
        except (OSError, UnicodeDecodeError) as exc:
            self._log(f"nao consegui ler o pid salvo: {exc}")
            return False
        try:
            process_id = int(rows[0].strip())
        except (IndexError, ValueError):
            return False
        if process_id < 1:
            return False

        stop_script = self.root / "scripts" / "windows" / "parar.ps1"
        if not stop_script.is_file():
            self._log(f"script de encerramento nao encontrado: {stop_script}")
            return False

        environment = os.environ.copy()
        environment["ATALAIA_STOP_SCRIPT"] = str(stop_script)
        try:
            result = self._run_powershell(
                "& $env:ATALAIA_STOP_SCRIPT -Check -Silent",
                timeout=5,
                env=environment,
                failure="Não foi possível verificar o processo do Atalaia.",
            )
        except PowerShellFailure:
            return False
        lines = [line.strip() for line in result.stdout.splitlines() if line.strip()]
        return bool(lines) and lines[-1] == "running"

    @staticmethod
    def _server_responding(port: int) -> bool:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/teste", timeout=1) as response:
                return "Atalaia:" in response.read(4096).decode("utf-8", errors="replace")
        except (OSError, TimeoutError, urllib.error.URLError):
            return False

    def _league_client_running(self) -> bool:
        # Uma falha aqui não pode derrubar a consulta de status (a cada 4 s).
        try:
            result = self._run_checked(
                ["tasklist.exe", "/FI", "IMAGENAME eq LeagueClientUx.exe", "/FO", "CSV", "/NH"],
                timeout=5,
                env=None,
                failure="Não foi possível verificar o League Client.",
            )
        except PowerShellFailure:
            return False
        return '"LeagueClientUx.exe"' in result.stdout

    def get_status(self) -> dict[str, int | bool | str]:
        now = time.monotonic()
        if self._status_cache is not None and now - self._status_cache_at < STATUS_CACHE_SECONDS:
            return dict(self._status_cache)

        settings = self.get_settings()
        # Sonda barata primeiro: quando o servidor responde (caso comum) não
        # precisamos spawnar o PowerShell/tasklist só para confirmar que ele vive.
        server_running = self._server_responding(settings.port) or self._atalaia_process_running()
        status: dict[str, int | bool | str] = {
            "serverRunning": server_running,
            "leagueRunning": self._league_client_running(),
            "port": settings.port,
            "demo": settings.demo,
            "language": settings.language,
            "updateMode": settings.update_mode,
            "atalaiaVersion": ATALAIA_VERSION,
        }
        self._status_cache = status
        self._status_cache_at = now
        return dict(status)

    def start_server(self, port: str | int, demo: bool) -> dict[str, str | bool]:
        settings = self._apply_settings(port, demo)
        if self._atalaia_process_running() or self._server_responding(settings.port):
            return {"ok": True, "message": "O Atalaia já está em execução."}

        start_script = self.root / "scripts" / "windows" / "iniciar.vbs"
        if not start_script.is_file():
            self._log(f"script de inicializacao nao encontrado: {start_script}")
            raise FileNotFoundError("Script de inicialização não encontrado.")
        try:
            subprocess.Popen(
                ["wscript.exe", str(start_script), "demo" if demo else "interface"],
                cwd=self.root,
                creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP,
            )
        except OSError as exc:
            self._log(f"nao consegui abrir o script de inicializacao: {exc}")
            raise PowerShellFailure("Não foi possível iniciar o servidor Atalaia.") from exc
        self._invalidate_status_cache()
        return {"ok": True, "message": "Iniciando o servidor Atalaia..."}

    def stop_server(self) -> dict[str, str | bool]:
        if not self._atalaia_process_running():
            return {"ok": True, "message": "O servidor Atalaia já está parado."}

        stop_script = self.root / "scripts" / "windows" / "parar.ps1"
        if not stop_script.is_file():
            self._log(f"script de encerramento nao encontrado: {stop_script}")
            raise FileNotFoundError("Script de encerramento não encontrado.")
        environment = os.environ.copy()
        environment["ATALAIA_STOP_SCRIPT"] = str(stop_script)
        self._run_powershell(
            "& $env:ATALAIA_STOP_SCRIPT -Silent",
            timeout=15,
            env=environment,
            failure="Não foi possível parar o servidor Atalaia.",
        )
        self._invalidate_status_cache()
        return {"ok": True, "message": "Servidor Atalaia parado."}

    # ------------------------------------------------------------------
    # Atualizacoes via GitHub Releases
    # ------------------------------------------------------------------
    def _http_get_bytes(self, url: str, *, timeout: int, accept: str) -> bytes:
        """GET com retry; a mensagem de falha final e estatica (traduzivel)."""
        ctx = ssl.create_default_context()
        for attempt in range(3):
            try:
                req = urllib.request.Request(
                    url,
                    headers={"Accept": accept, "User-Agent": "Atalaia-Updater"},
                )
                with urllib.request.urlopen(req, timeout=timeout, context=ctx) as response:
                    return response.read()
            except (urllib.error.URLError, OSError, TimeoutError) as exc:
                self._log(f"falha ao consultar {url} (tentativa {attempt + 1}/3): {exc}")
                if attempt < 2:
                    time.sleep(0.5 * (attempt + 1))
        # Mensagem estática (traduzível no dicionário); o detalhe do erro já
        # foi para o log em cada tentativa acima.
        raise RuntimeError("Não foi possível consultar o GitHub.")

    def _http_get_json(self, url: str, *, timeout: int = UPDATE_REQUEST_TIMEOUT) -> dict:
        """GET que devolve o JSON decodificado (release do GitHub)."""
        raw = self._http_get_bytes(url, timeout=timeout, accept="application/vnd.github+json")
        try:
            return json.loads(raw.decode("utf-8", errors="replace"))
        except json.JSONDecodeError as exc:
            self._log(f"resposta invalida de {url}: {exc}")
            raise RuntimeError("Não foi possível consultar o GitHub.") from exc

    def _http_get_text(self, url: str, *, timeout: int = UPDATE_REQUEST_TIMEOUT) -> str:
        """GET que devolve texto (usado no SHA256SUMS.txt da release)."""
        raw = self._http_get_bytes(url, timeout=timeout, accept="text/plain")
        return raw.decode("utf-8", errors="replace")

    def _parse_version(self, tag: str) -> tuple[int, ...]:
        """Converte uma tag tipo 'v0.1.8' ou '0.1.8' em uma tupla de inteiros."""
        cleaned = tag.strip().lstrip("vV")
        parts = []
        for part in cleaned.split("."):
            try:
                parts.append(int(part))
            except ValueError:
                parts.append(0)
        return tuple(parts)

    def _version_greater(self, a: str, b: str) -> bool:
        return self._parse_version(a) > self._parse_version(b)

    def _distribution(self) -> str:
        """Distribuicao em execucao: 'portable', 'installed' ou 'dev'."""
        return detect_distribution()

    def check_for_update(self) -> dict[str, str | bool]:
        """Consulta o GitHub pela versao mais recente e compara com a local."""
        try:
            release = self._http_get_json(GITHUB_API_LATEST)
        except RuntimeError as exc:
            return {"ok": False, "updateAvailable": False, "message": str(exc)}

        tag_name = str(release.get("tag_name", ""))
        if not tag_name:
            return {"ok": False, "updateAvailable": False, "message": "Nenhuma versão encontrada no GitHub."}

        try:
            update_available = self._version_greater(tag_name, ATALAIA_VERSION)
        except Exception:
            update_available = False

        # Cada distribuicao consome um asset diferente do release; 'dev' nao
        # tem download direto e a UI abre a pagina de releases no lugar.
        distribution = self._distribution()
        asset_name = UPDATE_ASSETS.get(distribution, "")
        assets = release.get("assets", [])
        download_url = ""
        checksums_url = ""
        label_sha256 = ""
        for asset in assets:
            name = str(asset.get("name", "") or "")
            url = str(asset.get("browser_download_url", "") or "")
            if asset_name and name == asset_name:
                download_url = url
                label = str(asset.get("label") or "").strip()
                label_sha256 = label if _SHA256_HEX.match(label) else ""
            elif name == CHECKSUMS_ASSET_NAME:
                checksums_url = url

        # O workflow nunca define label nos assets: sem ler o SHA256SUMS.txt
        # a verificacao de integridade nunca rodava na pratica.
        asset_sha256 = label_sha256
        if update_available and download_url and not asset_sha256 and checksums_url:
            try:
                sums = self._http_get_text(checksums_url)
                asset_sha256 = parse_sha256_sums(sums, asset_name) or ""
            except RuntimeError as exc:
                self._log(f"nao consegui ler o {CHECKSUMS_ASSET_NAME}: {exc}")
                asset_sha256 = ""

        return {
            "ok": True,
            "updateAvailable": update_available,
            "latestVersion": tag_name,
            "currentVersion": ATALAIA_VERSION,
            "downloadUrl": download_url,
            "assetSha256": asset_sha256,
            "checksumsUrl": checksums_url,
            "releaseUrl": str(release.get("html_url", "") or ""),
            "applyKind": distribution,
            "releaseNotes": str(release.get("body", "") or ""),
            "publishedAt": str(release.get("published_at", "") or ""),
        }

    def _download_with_retry(
        self,
        url: str,
        dest_path: Path,
        expected_sha256: str | None = None,
        timeout: int = UPDATE_REQUEST_TIMEOUT,
    ) -> None:
        """Baixa um arquivo com retry e, opcionalmente, verifica SHA256."""
        ctx = ssl.create_default_context()
        last_error: Exception | None = None
        for attempt in range(3):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "Atalaia-Updater"})
                with urllib.request.urlopen(req, timeout=timeout, context=ctx) as response:
                    total = int(response.headers.get("Content-Length", "0") or "0")
                    downloaded = 0
                    with dest_path.open("wb") as out_file:
                        while True:
                            chunk = response.read(65536)
                            if not chunk:
                                break
                            out_file.write(chunk)
                            downloaded += len(chunk)
                if expected_sha256:
                    actual_sha256 = hashlib.sha256(dest_path.read_bytes()).hexdigest()
                    if actual_sha256.lower() != expected_sha256.lower():
                        dest_path.unlink(missing_ok=True)
                        raise RuntimeError(
                            f"Checksum SHA256 nao confere: esperado {expected_sha256}, obtido {actual_sha256}"
                        )
                return
            except (urllib.error.URLError, OSError, TimeoutError, RuntimeError) as exc:
                last_error = exc
                self._log(f"falha ao baixar {url} (tentativa {attempt + 1}/3): {exc}")
                try:
                    dest_path.unlink(missing_ok=True)
                except OSError:
                    pass
                if attempt < 2:
                    time.sleep(0.5 * (attempt + 1))
        # Estática de propósito: vira "message" na UI e precisa casar com o
        # dicionário i18n (o detalhe do erro fica no log de cada tentativa).
        raise RuntimeError("Não foi possível baixar a atualização.")

    def download_update(self, download_url: str, expected_sha256: str | None = None) -> dict[str, str | bool]:
        """Baixa o asset da atualizacao para uma pasta temporaria."""
        if not download_url:
            return {"ok": False, "message": "URL de download não informada."}

        try:
            temp_dir = Path(tempfile.mkdtemp(prefix="atalaia-update-"))
            # O nome vem da propria URL: o asset nao e o exe em execucao
            # (portatil baixa Atalaia-Portable.exe, instalado baixa o Setup).
            asset_name = Path(urlsplit(download_url).path).name or "Atalaia-Update.exe"
            dest_path = temp_dir / asset_name
            self._download_with_retry(download_url, dest_path, expected_sha256)
            return {
                "ok": True,
                "message": "Atualização baixada com sucesso.",
                "downloadedPath": str(dest_path),
                "tempDir": str(temp_dir),
            }
        except RuntimeError as exc:
            return {"ok": False, "message": str(exc)}

    def apply_update(self, downloaded_path: str) -> dict[str, str | bool]:
        """Aplica a atualizacao baixada e reinicia a central.

        O Windows nao permite substituir um .exe em execucao: paramos o
        servidor, gravamos um script que espera a central encerrar e o
        executamos desanexado da janela. O script troca os arquivos conforme
        a distribuicao (instalador silencioso ou stub portatil) e reabre o
        Atalaia.
        """
        src = Path(downloaded_path)
        if not src.is_file():
            return {"ok": False, "message": "Arquivo de atualização não encontrado."}

        distribution = self._distribution()
        if distribution == "dev":
            return {
                "ok": False,
                "message": "Atualização automática indisponível nesta cópia de desenvolvimento.",
            }

        if distribution == "portable":
            # O stub que extraiu esta copia registrou o proprio caminho ao
            # abrir a central (scripts/windows/portable-launcher.py).
            stub: Path | None = None
            try:
                recorded = (self.root / "portable-source.txt").read_text(encoding="utf-8").strip()
                if recorded:
                    stub = Path(recorded)
            except (OSError, UnicodeDecodeError):
                stub = None
            if stub is None or not stub.is_file():
                return {
                    "ok": False,
                    "message": "Não encontrei o Atalaia portátil para atualizar. Baixe a nova versão manualmente.",
                }
            current_exe = stub
        else:
            if getattr(sys, "frozen", False):
                current_exe = Path(sys.executable).resolve()
            else:
                current_exe = self.root / "Atalaia-Desktop.exe"
            if not current_exe.exists():
                return {"ok": False, "message": "Executável atual não encontrado."}

        self.data_dir.mkdir(parents=True, exist_ok=True)
        update_script = self.data_dir / "atalaia-update.ps1"
        lines = [
            "$ErrorActionPreference = 'Stop'",
            f"$src = {_ps_quote(str(src))}",
            "# Espera a central (e o restante do Atalaia) encerrar",
            "while (Get-Process Atalaia* -ErrorAction SilentlyContinue) {",
            "    Start-Sleep -Seconds 1",
            "}",
            "Start-Sleep -Seconds 1",
        ]
        if distribution == "portable":
            lines += [
                f"$dst = {_ps_quote(str(current_exe))}",
                "# Troca o stub portatil (encerrado acima) e reabre o Atalaia",
                "if (Test-Path -LiteralPath $dst) {",
                "    Move-Item -LiteralPath $src -Destination $dst -Force",
                "} else {",
                "    Copy-Item -LiteralPath $src -Destination $dst -Force",
                "}",
                "Start-Process -FilePath $dst",
            ]
        else:
            lines += [
                "# Instala por cima sem interface (por usuario, sem pedir admin)",
                "Start-Process -FilePath $src -ArgumentList '/VERYSILENT','/NOCANCEL','/SUPPRESSMSGBOXES' -Wait",
                "# Reabre a central instalada",
                f"Start-Process -FilePath {_ps_quote(str(current_exe))}",
            ]
        script_content = "\n".join(lines) + "\n"
        try:
            self._atomic_write(update_script, script_content, "utf-8")
        except RuntimeError as exc:
            return {"ok": False, "message": str(exc)}

        # O servidor Node foi desanexado no start e sobreviveria ao fechar a
        # janela: para antes de trocar os arquivos.
        try:
            self.stop_server()
        except (OSError, RuntimeError) as exc:
            self._log(f"nao consegui parar o servidor antes da atualizacao: {exc}")

        try:
            self._spawn_update_script(update_script)
        except OSError as exc:
            self._log(f"nao consegui executar o script de atualizacao: {exc}")
            return {"ok": False, "message": "Não foi possível preparar a atualização."}

        self._log(f"script de atualizacao gravado em {update_script}")
        return {
            "ok": True,
            "message": "Atualização preparada. O Atalaia será reiniciado para aplicar.",
            "updateScript": str(update_script),
        }

    def _spawn_update_script(self, script: Path) -> None:
        """Executa o script de atualizacao desanexado (sobrevive a janela)."""
        subprocess.Popen(
            [
                "powershell.exe",
                "-NoLogo",
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-WindowStyle",
                "Hidden",
                "-File",
                str(script),
            ],
            cwd=str(self.data_dir),
            creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            stdin=subprocess.DEVNULL,
        )

    def open_url(self, url: str) -> dict[str, str | bool]:
        """Abre uma URL externa no navegador padrao com allowlist restrita."""
        target = str(url or "")
        if not is_allowed_update_url(target):
            self._log(f"open_url bloqueado: {target[:80]}")
            return {"ok": False, "message": "Endereço não permitido."}
        try:
            os.startfile(target)
        except OSError as exc:
            self._log(f"nao consegui abrir {target}: {exc}")
            return {"ok": False, "message": "Não foi possível abrir o endereço."}
        return {"ok": True, "message": "Abrindo o navegador..."}

    def liberar_firewall(self) -> dict[str, str | bool]:
        script = self.root / "scripts" / "windows" / "liberar-firewall.ps1"
        if not script.is_file():
            self._log(f"script de firewall nao encontrado: {script}")
            raise FileNotFoundError("Script de firewall não encontrado.")
        environment = os.environ.copy()
        environment["ATALAIA_FIREWALL_SCRIPT"] = str(script)
        try:
            self._run_powershell(
                "& $env:ATALAIA_FIREWALL_SCRIPT -Silent",
                timeout=20,
                env=environment,
                failure="Não foi possível abrir a permissão do Windows. Tente de novo.",
            )
        except PowerShellFailure:
            return {
                "ok": False,
                "message": "Não foi possível abrir a permissão do Windows. Tente de novo.",
            }
        return {
            "ok": True,
            "message": "Confirme a permissão do Windows para liberar a porta.",
        }

    def get_pairing_url(self) -> str | None:
        settings = self.get_settings()
        if not self._server_responding(settings.port):
            return None
        language = "en" if settings.language == "en" else "pt-BR"
        return f"http://localhost:{settings.port}/pareamento?lang={language}"

    def get_dashboard_url(self) -> str | None:
        settings = self.get_settings()
        port = settings.port
        token_path = self.data_dir / ".token"

        # O processo Node pode aparecer como ativo antes de terminar de iniciar
        # o servidor HTTP e gerar o token. Aguarda ambos ficarem disponíveis.
        deadline = time.monotonic() + DASHBOARD_WAIT_SECONDS
        while time.monotonic() < deadline:
            if self._server_responding(port):
                try:
                    token = token_path.read_text(encoding="utf-8").strip()
                except (OSError, UnicodeDecodeError):
                    token = ""
                if token:
                    return f"http://localhost:{port}/?{urlencode({'t': token})}"
            time.sleep(0.25)

        return None

    def create_shortcut(self) -> dict[str, str | bool]:
        if getattr(sys, "frozen", False):
            target = Path(sys.executable).resolve()
        else:
            target = self.root / "Atalaia.bat"
        if not target.is_file():
            self._log(f"atalho nao criado: arquivo nao encontrado em {target}")
            raise FileNotFoundError("Atalho não criado: arquivo de inicialização não encontrado.")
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
        self._run_powershell(
            command,
            timeout=15,
            env=environment,
            failure="Não foi possível criar o atalho na área de trabalho.",
        )
        return {"ok": True, "message": "Atalho criado na área de trabalho."}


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

    try:
        import webview
    except ImportError:
        _show_message(
            "O pywebview não foi encontrado. Instale as dependências de desktop/requirements.txt para abrir a central.",
            "Falha ao iniciar",
        )
        return 1

    if not _webview2_installed():
        _show_message(
            "O Microsoft Edge WebView2 Runtime não foi encontrado. Instale o runtime oficial em https://developer.microsoft.com/microsoft-edge/webview2/ e abra o Atalaia novamente.",
            "Runtime necessário",
        )
        return 1

    try:
        webview.create_window(
            "Atalaia",
            str(UI_ROOT / "index.html"),
            js_api=ControlCenter(),
            width=1080,
            height=740,
            min_size=(900, 620),
            background_color="#0c0a1d",
        )
        webview.start(gui="edgechromium", debug=False, icon=str(UI_ROOT / "atalaia.ico"))
    except Exception as exc:
        data_dir = APP_ROOT / "data"
        # Frases estáticas na frente (traduzíveis); os detalhes dinâmicos vêm
        # depois em texto puro, para o dicionário i18n casar com a frase inteira.
        opening = "Não foi possível iniciar a central do Atalaia."
        log_failed = "Também não foi possível gravar o log."
        try:
            data_dir.mkdir(parents=True, exist_ok=True)
            with (data_dir / "desktop.log").open("a", encoding="utf-8") as log:
                log.write(f"{type(exc).__name__}: {exc}\n")
        except OSError as log_error:
            _show_message(
                f"{opening}\n\n{type(exc).__name__}: {exc}\n\n{log_failed}\n\n{type(log_error).__name__}: {log_error}",
                "Falha ao iniciar",
            )
            return 1
        _show_message(
            f"{opening}\n\nDetalhes salvos em {data_dir / 'desktop.log'}.",
            "Falha ao iniciar",
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
