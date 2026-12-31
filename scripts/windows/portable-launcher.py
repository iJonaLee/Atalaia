#!/usr/bin/env python3
"""Atalaia portátil.

Este arquivo é o stub que vira o `Atalaia-Portable.exe` (PyInstaller onefile).
Ele carrega o pacote embutido (`portable-payload.zip`), extrai para
`%LOCALAPPDATA%\\Atalaia` preservando a pasta `data/` e abre a central
desktop (`Atalaia-Desktop\\Atalaia-Desktop.exe`).

Uso do empacotamento (ver scripts/windows/package-portable.ps1):

    pyinstaller --onefile --windowed --icon desktop/ui/atalaia.ico \
        --name Atalaia-Portable \
        --add-data "portable-payload.zip;." \
        --add-data "portable-version.txt;." \
        scripts/windows/portable-launcher.py
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

APP_NAME = 'Atalaia'
PAYLOAD_NAME = 'portable-payload.zip'
VERSION_NAME = 'portable-version.txt'
DATA_DIR_NAME = 'data'
MARKER_NAME = '.portable-unpacked.txt'
STAGING_NAME = '.portable-staging'
# Caminho deste stub, lido pelo atualizador para troca-lo pelo novo.
SOURCE_NAME = 'portable-source.txt'
DESKTOP_EXE = Path('Atalaia-Desktop') / 'Atalaia-Desktop.exe'
# Arquivos que precisam existir para o pacote extraído estar completo.
BASE_REQUIREMENTS = (Path('src') / 'agent.js', Path('public'))

MB_OK = 0x0
MB_ICONERROR = 0x10
MB_ICONINFORMATION = 0x40
MB_SETFOREGROUND = 0x10000
MB_TOPMOST = 0x40000


def bundle_dir() -> Path:
    """Diretório com os arquivos embutidos pelo PyInstaller."""
    if getattr(sys, 'frozen', False):
        return Path(getattr(sys, '_MEIPASS', Path(sys.executable).resolve().parent))
    return Path(__file__).resolve().parent


def app_dir() -> Path:
    base = os.environ.get('LOCALAPPDATA') or str(Path.home())
    return Path(base) / APP_NAME


def messagebox(text: str, title: str = 'Atalaia portátil', flags: int = MB_OK) -> None:
    try:
        import ctypes

        ctypes.windll.user32.MessageBoxW(
            0, text, title, flags | MB_SETFOREGROUND | MB_TOPMOST
        )
    except Exception:
        print(f'{title}: {text}', file=sys.stderr)


def read_version() -> str:
    try:
        return (bundle_dir() / VERSION_NAME).read_text(encoding='utf-8').strip()
    except OSError:
        return ''


def already_unpacked(
    target: Path,
    version: str,
    requirements: tuple[Path, ...] = BASE_REQUIREMENTS,
) -> bool:
    """Só reextrai quando a versão muda ou quando falta algum arquivo."""
    if not version:
        return False
    try:
        marker = (target / MARKER_NAME).read_text(encoding='utf-8').strip()
    except OSError:
        return False
    if marker != version:
        return False
    if not (target / DESKTOP_EXE).is_file():
        return False
    # Marcador presente não basta: uma extração interrompida (ou uma pasta
    # apagada à mão) precisa ser refeita.
    return all((target / entry).exists() for entry in requirements)


def payload_requirements(payload: Path) -> tuple[Path, ...]:
    """Arquivos mínimos do payload que precisam existir em disco."""
    requirements = list(BASE_REQUIREMENTS)
    try:
        with zipfile.ZipFile(payload) as archive:
            has_runtime = any(
                name.replace('\\', '/').startswith('runtime/')
                for name in archive.namelist()
            )
    except (OSError, zipfile.BadZipFile):
        has_runtime = False
    if has_runtime:
        requirements.append(Path('runtime') / 'node.exe')
    return tuple(requirements)


def extract_payload(payload: Path, target: Path) -> None:
    """Extrai o pacote sem mexer na pasta `data/` (dados do usuário)."""
    staging = target / STAGING_NAME
    if staging.exists():
        shutil.rmtree(staging, ignore_errors=True)
    staging.mkdir(parents=True, exist_ok=True)

    try:
        with zipfile.ZipFile(payload) as archive:
            archive.extractall(staging)

        data_dir = target / DATA_DIR_NAME
        data_dir.mkdir(parents=True, exist_ok=True)

        for entry in sorted(staging.iterdir()):
            if entry.name == DATA_DIR_NAME:
                continue
            destination = target / entry.name
            if destination.exists():
                if destination.is_dir():
                    shutil.rmtree(destination, ignore_errors=True)
                else:
                    destination.unlink()
            shutil.move(str(entry), str(destination))
    finally:
        shutil.rmtree(staging, ignore_errors=True)


def main() -> int:
    payload = bundle_dir() / PAYLOAD_NAME
    if not payload.is_file():
        messagebox(
            'O pacote portátil está incompleto (portable-payload.zip ausente).\n'
            'Baixe novamente o Atalaia-Portable.exe.',
            flags=MB_ICONERROR,
        )
        return 1

    target = app_dir()
    version = read_version()

    try:
        requirements = payload_requirements(payload)
        if not already_unpacked(target, version, requirements):
            extract_payload(payload, target)
            if version:
                (target / MARKER_NAME).write_text(version + '\n', encoding='utf-8')
    except Exception as error:  # noqa: BLE001 - qualquer falha vira aviso visual
        messagebox(
            'Não consegui preparar a Atalaia neste computador:\n\n'
            f'{error}\n\n'
            'Tente novamente ou reinstale o Atalaia-Portable.exe.',
            flags=MB_ICONERROR,
        )
        return 1

    desktop = target / DESKTOP_EXE
    if not desktop.is_file():
        messagebox(
            f'A central desktop não foi encontrada em:\n{desktop}\n\n'
            'Apague a pasta Atalaia em Dados de Aplicativos Local e abra o '
            'Atalaia-Portable.exe de novo.',
            flags=MB_ICONERROR,
        )
        return 1

    # Registra onde este stub mora (gravado a cada abertura, depois da
    # extracao, que apaga os arquivos da raiz): o atualizador le o caminho
    # para substituir o Atalaia-Portable.exe pelo novo.
    try:
        (target / SOURCE_NAME).write_text(
            str(Path(sys.executable).resolve()) + '\n', encoding='utf-8'
        )
    except OSError:
        pass

    try:
        subprocess.Popen([str(desktop)], cwd=str(target))
    except OSError as error:
        messagebox(f'Não consegui abrir a central desktop:\n{error}', flags=MB_ICONERROR)
        return 1

    return 0


if __name__ == '__main__':
    sys.exit(main())
