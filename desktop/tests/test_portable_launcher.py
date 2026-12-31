"""Testes do stub portatil (scripts/windows/portable-launcher.py).

O modulo fica fora de um pacote Python, entao e carregado por importlib a
partir do caminho do arquivo. Cobre a extracao (preservando `data/`), a
deteccao de extracao completa, a leitura da versao embutida e o
`portable-source.txt` (caminho do stub lido por desktop/launcher.py no modo
portatil).
"""

import importlib.util
import os
import shutil
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

LAUNCHER_PATH = Path(__file__).resolve().parents[2] / "scripts" / "windows" / "portable-launcher.py"


def load_launcher():
    spec = importlib.util.spec_from_file_location("portable_launcher", LAUNCHER_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# Instancia unica compartilhada por todas as classes de teste.
portable = load_launcher()


def make_payload(path: Path, entries: dict[str, str]) -> None:
    with zipfile.ZipFile(path, "w") as archive:
        for name, content in entries.items():
            archive.writestr(name, content)


BASE_PAYLOAD = {
    "src/agent.js": "// novo",
    "public/index.html": "<html>novo</html>",
    "Atalaia-Desktop/Atalaia-Desktop.exe": "exe",
    "runtime/node.exe": "node",
}


class PortableLauncherTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.launcher = portable

    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def make_payload(self, entries: dict[str, str]) -> Path:
        payload = self.root / "portable-payload.zip"
        with zipfile.ZipFile(payload, "w") as archive:
            for name, content in entries.items():
                archive.writestr(name, content)
        return payload

    def test_extracts_everything_except_user_data(self) -> None:
        target = self.root / "Atalaia"
        target.mkdir()
        data_dir = target / "data"
        data_dir.mkdir()
        (data_dir / "porta.txt").write_text("3100", encoding="ascii")

        payload = self.make_payload(
            {
                "src/agent.js": "novo",
                "Atalaia-Desktop/Atalaia-Desktop.exe": "exe",
                "data/porta.txt": "3000",
                "data/atalaia-config.json": "{}",
            }
        )

        self.launcher.extract_payload(payload, target)

        self.assertEqual((target / "src" / "agent.js").read_text(encoding="utf-8"), "novo")
        self.assertEqual((data_dir / "porta.txt").read_text(encoding="ascii"), "3100")
        self.assertFalse((data_dir / "atalaia-config.json").exists())
        self.assertFalse((target / self.launcher.STAGING_NAME).exists())

    def test_replaces_stale_files_from_a_previous_version(self) -> None:
        target = self.root / "Atalaia"
        (target / "src").mkdir(parents=True)
        (target / "src" / "antigo.js").write_text("velho", encoding="utf-8")

        payload = self.make_payload({"src/agent.js": "atual"})

        self.launcher.extract_payload(payload, target)

        self.assertEqual((target / "src" / "agent.js").read_text(encoding="utf-8"), "atual")
        self.assertFalse((target / "src" / "antigo.js").exists())

    def test_reextracts_only_when_the_embedded_version_changes(self) -> None:
        target = self.root / "Atalaia"
        (target / "Atalaia-Desktop").mkdir(parents=True)
        (target / "Atalaia-Desktop" / "Atalaia-Desktop.exe").write_text("exe", encoding="utf-8")
        (target / "src").mkdir()
        (target / "src" / "agent.js").write_text("agente", encoding="utf-8")
        (target / "public").mkdir()

        self.assertFalse(self.launcher.already_unpacked(target, "0.1.6"))

        (target / self.launcher.MARKER_NAME).write_text("0.1.6\n", encoding="utf-8")
        self.assertTrue(self.launcher.already_unpacked(target, "0.1.6"))
        self.assertFalse(self.launcher.already_unpacked(target, "0.1.7"))
        self.assertFalse(self.launcher.already_unpacked(target, ""))

        (target / "Atalaia-Desktop" / "Atalaia-Desktop.exe").unlink()
        self.assertFalse(self.launcher.already_unpacked(target, "0.1.6"))

    def test_reextracts_when_a_required_entry_is_missing(self) -> None:
        target = self.root / "Atalaia"
        (target / "Atalaia-Desktop").mkdir(parents=True)
        (target / "Atalaia-Desktop" / "Atalaia-Desktop.exe").write_text("exe", encoding="utf-8")
        (target / "src").mkdir()
        (target / "src" / "agent.js").write_text("agente", encoding="utf-8")
        (target / "public").mkdir()
        (target / self.launcher.MARKER_NAME).write_text("0.1.6\n", encoding="utf-8")

        self.assertTrue(self.launcher.already_unpacked(target, "0.1.6"))

        (target / "src" / "agent.js").unlink()
        self.assertFalse(self.launcher.already_unpacked(target, "0.1.6"))

        (target / "src" / "agent.js").write_text("agente", encoding="utf-8")
        (target / "public").rename(target / "public-old")
        self.assertFalse(self.launcher.already_unpacked(target, "0.1.6"))

    def test_runtime_is_required_only_when_the_payload_has_it(self) -> None:
        with_runtime = self.make_payload({"src/agent.js": "x", "runtime/node.exe": "node"})
        self.assertIn(
            Path("runtime") / "node.exe",
            self.launcher.payload_requirements(with_runtime),
        )

        without_runtime = self.make_payload({"src/agent.js": "x", "public/index.html": "<html>"})
        requirements = self.launcher.payload_requirements(without_runtime)
        self.assertNotIn(Path("runtime") / "node.exe", requirements)
        self.assertIn(Path("src") / "agent.js", requirements)
        self.assertIn(Path("public"), requirements)

    def test_reads_the_embedded_version(self) -> None:
        bundle = self.root / "bundle"
        bundle.mkdir()
        (bundle / self.launcher.VERSION_NAME).write_text("0.1.6", encoding="ascii")

        with patch.object(self.launcher, "bundle_dir", return_value=bundle):
            self.assertEqual(self.launcher.read_version(), "0.1.6")

        with patch.object(self.launcher, "bundle_dir", return_value=self.root):
            self.assertEqual(self.launcher.read_version(), "")

    def test_reports_a_missing_payload_instead_of_crashing(self) -> None:
        with patch.object(self.launcher, "bundle_dir", return_value=self.root), patch.object(
            self.launcher, "messagebox"
        ) as messagebox:
            self.assertEqual(self.launcher.main(), 1)

        messagebox.assert_called_once()
        self.assertIn("portable-payload.zip", messagebox.call_args.args[0])


class AppDirTests(unittest.TestCase):
    def test_app_dir_uses_localappdata(self) -> None:
        with patch.dict(os.environ, {"LOCALAPPDATA": r"C:\Users\demo\AppData\Local"}):
            self.assertEqual(
                portable.app_dir(),
                Path(r"C:\Users\demo\AppData\Local") / "Atalaia",
            )


class ExtractPayloadEdgeTests(unittest.TestCase):
    """Casos de borda da extracao alem do contrato coberto acima."""

    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.target = Path(self.temp_dir.name) / "Atalaia"
        self.target.mkdir()
        self.payload = Path(self.temp_dir.name) / "portable-payload.zip"

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def test_root_files_missing_from_the_payload_survive(self) -> None:
        # O extract substitui so o que veio no zip; sobras na raiz (geradas
        # em execucoes anteriores) nao sao tocadas — o portable-source.txt e
        # regravado depois da extracao.
        data_dir = self.target / "data"
        data_dir.mkdir()
        (data_dir / "atalaia-config.json").write_text('{"que": "salvo"}', encoding="utf-8")
        (self.target / "obsoleto.txt").write_text("velho", encoding="utf-8")
        make_payload(self.payload, BASE_PAYLOAD)

        portable.extract_payload(self.payload, self.target)

        self.assertEqual(
            (data_dir / "atalaia-config.json").read_text(encoding="utf-8"),
            '{"que": "salvo"}',
        )
        self.assertEqual(
            (self.target / "src" / "agent.js").read_text(encoding="utf-8"), "// novo"
        )
        self.assertTrue((self.target / "obsoleto.txt").exists())
        self.assertFalse((self.target / portable.STAGING_NAME).exists())

    def test_failed_extraction_cleans_the_staging_dir(self) -> None:
        self.payload.write_bytes(b"nao e um zip")
        with self.assertRaises(zipfile.BadZipFile):
            portable.extract_payload(self.payload, self.target)
        self.assertFalse((self.target / portable.STAGING_NAME).exists())


class PayloadRequirementsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.payload = Path(self.temp_dir.name) / "portable-payload.zip"

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def test_broken_payload_falls_back_to_base_requirements(self) -> None:
        self.payload.write_bytes(b"lixo")
        self.assertEqual(portable.payload_requirements(self.payload), portable.BASE_REQUIREMENTS)


class MainTests(unittest.TestCase):
    """Execucao do stub: extrai, reabre a central e registra o caminho proprio.

    O portable-source.txt e a parte que o atualizador (desktop/launcher.py,
    modo portatil) depende para trocar o Atalaia-Portable.exe.
    """

    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        base = Path(self.temp_dir.name)
        self.bundle = base / "bundle"
        self.target = base / "Atalaia"
        self.bundle.mkdir()
        self.target.mkdir()
        make_payload(self.bundle / portable.PAYLOAD_NAME, BASE_PAYLOAD)
        (self.bundle / portable.VERSION_NAME).write_text("9.9.9\n", encoding="utf-8")
        # Dados do usuario de uma execucao anterior.
        data_dir = self.target / "data"
        data_dir.mkdir()
        (data_dir / ".token").write_text("segredo", encoding="utf-8")

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def run_main(self):
        with (
            patch.object(portable, "bundle_dir", return_value=self.bundle),
            patch.object(portable, "app_dir", return_value=self.target),
            patch.object(portable, "messagebox") as messagebox,
            patch.object(portable.subprocess, "Popen") as popen,
        ):
            code = portable.main()
        return code, messagebox, popen

    def test_first_run_extracts_launches_and_records_the_stub_path(self) -> None:
        code, messagebox, popen = self.run_main()

        self.assertEqual(code, 0)
        messagebox.assert_not_called()
        popen.assert_called_once()
        self.assertEqual(
            popen.call_args.args[0],
            [str(self.target / "Atalaia-Desktop" / "Atalaia-Desktop.exe")],
        )
        self.assertEqual(popen.call_args.kwargs.get("cwd"), str(self.target))
        # O caminho do stub e o que o atualizador troca no modo portatil.
        source = (self.target / portable.SOURCE_NAME).read_text(encoding="utf-8").strip()
        self.assertEqual(source, str(Path(sys.executable).resolve()))
        self.assertEqual(
            (self.target / portable.MARKER_NAME).read_text(encoding="utf-8").strip(),
            "9.9.9",
        )
        self.assertEqual((self.target / "data" / ".token").read_text(encoding="utf-8"), "segredo")

    def test_second_run_skips_extraction_but_refreshes_the_stub_path(self) -> None:
        self.run_main()
        stub = Path(self.temp_dir.name) / "movido" / "Atalaia-Portable.exe"
        stub.parent.mkdir()
        stub.write_bytes(b"stub")
        (self.target / portable.SOURCE_NAME).write_text(f"{stub}\n", encoding="utf-8")

        with (
            patch.object(portable, "bundle_dir", return_value=self.bundle),
            patch.object(portable, "app_dir", return_value=self.target),
            patch.object(portable, "messagebox"),
            patch.object(portable.subprocess, "Popen") as popen,
            patch.object(portable, "extract_payload") as extract,
        ):
            code = portable.main()

        self.assertEqual(code, 0)
        extract.assert_not_called()
        popen.assert_called_once()
        # Reescrito a cada abertura: aponta para o stub que rodou agora.
        source = (self.target / portable.SOURCE_NAME).read_text(encoding="utf-8").strip()
        self.assertEqual(source, str(Path(sys.executable).resolve()))

    def test_missing_desktop_exe_shows_an_error_and_launches_nothing(self) -> None:
        make_payload(
            self.bundle / portable.PAYLOAD_NAME,
            {k: v for k, v in BASE_PAYLOAD.items() if not k.startswith("Atalaia-Desktop/")},
        )

        code, messagebox, popen = self.run_main()

        self.assertEqual(code, 1)
        messagebox.assert_called_once()
        popen.assert_not_called()
        self.assertFalse((self.target / portable.SOURCE_NAME).exists())


if __name__ == "__main__":
    unittest.main()
