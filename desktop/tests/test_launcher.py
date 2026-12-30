import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from desktop.launcher import ATALAIA_VERSION, ControlCenter, Settings


class ControlCenterSettingsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.center = ControlCenter(self.root)

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def test_saves_and_reads_settings(self) -> None:
        result = self.center.save_settings("4312", True)

        self.assertTrue(result["ok"])
        self.assertEqual(self.center.get_settings(), Settings(port=4312, demo=True, language="pt-BR"))

    def test_invalid_port_does_not_overwrite_saved_settings(self) -> None:
        self.center.save_settings(3100, False)

        with self.assertRaisesRegex(ValueError, "1 e 65535"):
            self.center.save_settings(0, True)

        self.assertEqual((self.root / "data" / "porta.txt").read_text(encoding="ascii"), "3100")
        self.assertEqual(
            json.loads((self.root / "data" / "atalaia-config.json").read_text(encoding="utf-8")),
            {"Demo": False, "language": "pt-BR", "updateMode": "notify"},
        )

    def test_saves_language_without_overwriting_other_settings(self) -> None:
        self.center.save_settings(3000, True)
        result = self.center.save_language("en")

        self.assertTrue(result["ok"])
        self.assertEqual(self.center.get_settings().language, "en")
        self.assertTrue(self.center.get_settings().demo)
        self.assertEqual(self.center.get_settings().port, 3000)

    def test_regular_settings_preserve_saved_language(self) -> None:
        self.center.save_settings(3000, True)
        self.center.save_language("en")
        self.center.save_settings(3100, False)

        settings = self.center.get_settings()
        self.assertEqual(settings.language, "en")
        self.assertEqual(settings.port, 3100)
        self.assertFalse(settings.demo)

    def test_rejects_unsupported_language(self) -> None:
        with self.assertRaisesRegex(ValueError, "Português"):
            self.center.save_language("fr")

    def test_rejects_corrupt_port_in_existing_settings(self) -> None:
        data_dir = self.root / "data"
        data_dir.mkdir()
        (data_dir / "porta.txt").write_text("bad", encoding="ascii")

        with self.assertRaisesRegex(ValueError, "porta salva"):
            self.center.get_settings()

    def test_port_file_with_bom_reports_a_friendly_error(self) -> None:
        data_dir = self.root / "data"
        data_dir.mkdir()
        (data_dir / "porta.txt").write_bytes(b"\xef\xbb\xbf3000")

        with self.assertRaisesRegex(ValueError, "porta salva"):
            self.center.get_settings()

    def test_invalid_config_aborts_before_writing_the_port(self) -> None:
        self.center.save_settings(3000, False)
        config_path = self.root / "data" / "atalaia-config.json"
        config_path.write_text("{configuração corrompida", encoding="utf-8")

        with self.assertRaisesRegex(ValueError, "ajustes do Atalaia"):
            self.center.save_settings(4312, True)

        port_path = self.root / "data" / "porta.txt"
        self.assertEqual(port_path.read_text(encoding="ascii"), "3000")
        self.assertFalse((self.root / "data" / "porta.txt.tmp").exists())

    def test_settings_are_written_atomically(self) -> None:
        self.center.save_settings(4312, True)

        data_dir = self.root / "data"
        self.assertFalse((data_dir / "porta.txt.tmp").exists())
        self.assertFalse((data_dir / "atalaia-config.json.tmp").exists())

    def test_dashboard_url_stays_local_and_uses_saved_token(self) -> None:
        self.center.save_settings(4312, False)
        (self.root / "data" / ".token").write_text("local-token", encoding="utf-8")

        with patch.object(ControlCenter, "_server_responding", return_value=True):
            self.assertEqual(
                self.center.get_dashboard_url(),
                "http://localhost:4312/?t=local-token",
            )

    def test_port_cannot_change_while_atalaia_is_running(self) -> None:
        self.center.save_settings(3000, False)

        with patch.object(ControlCenter, "_atalaia_process_running", return_value=True):
            with self.assertRaisesRegex(RuntimeError, "Pare o servidor"):
                self.center.save_settings(4312, False)

        self.assertEqual(self.center.get_settings().port, 3000)


class ControlCenterProcessTests(unittest.TestCase):
    """Testes com subprocessos mockados: nenhum PowerShell real é executado."""

    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.center = ControlCenter(self.root)
        self.scripts = self.root / "scripts" / "windows"
        self.scripts.mkdir(parents=True)

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    @staticmethod
    def _completed(stdout: str = "") -> subprocess.CompletedProcess[str]:
        return subprocess.CompletedProcess(args=["powershell.exe"], returncode=0, stdout=stdout, stderr="")

    def test_get_status_combines_process_and_server_checks(self) -> None:
        self.center.save_settings(4312, False)

        with patch.object(ControlCenter, "_atalaia_process_running", return_value=True), patch.object(
            ControlCenter, "_league_client_running", return_value=True
        ):
            status = self.center.get_status()

        self.assertEqual(
            status,
            {
                "serverRunning": True,
                "leagueRunning": True,
                "port": 4312,
                "demo": False,
                "language": "pt-BR",
                "updateMode": "notify",
                "atalaiaVersion": ATALAIA_VERSION,
            },
        )

    def test_get_status_reports_stopped_without_touching_the_network(self) -> None:
        self.center.save_settings(4312, False)

        with patch.object(ControlCenter, "_atalaia_process_running", return_value=False), patch.object(
            ControlCenter, "_server_responding", return_value=False
        ) as responding, patch.object(ControlCenter, "_league_client_running", return_value=False):
            status = self.center.get_status()

        self.assertFalse(status["serverRunning"])
        responding.assert_called_once_with(4312)

    def test_status_result_is_reused_for_a_few_seconds(self) -> None:
        self.center.save_settings(4312, False)

        with patch.object(ControlCenter, "_atalaia_process_running", return_value=True), patch.object(
            ControlCenter, "_league_client_running", return_value=True
        ):
            first = self.center.get_status()
            second = self.center.get_status()

        self.assertEqual(first, second)

    def test_start_server_launches_the_start_script(self) -> None:
        (self.scripts / "iniciar.vbs").write_text("' iniciar", encoding="utf-8")

        with patch.object(ControlCenter, "_atalaia_process_running", return_value=False), patch.object(
            ControlCenter, "_server_responding", return_value=False
        ), patch("desktop.launcher.subprocess.Popen") as popen:
            result = self.center.start_server(4312, True)

        self.assertTrue(result["ok"])
        self.assertIn("Iniciando", result["message"])
        arguments = popen.call_args.args[0]
        self.assertEqual(arguments[0], "wscript.exe")
        self.assertEqual(arguments[2], "demo")

    def test_start_server_does_nothing_when_already_running(self) -> None:
        data_dir = self.root / "data"
        data_dir.mkdir()
        (data_dir / "porta.txt").write_text("4312", encoding="ascii")

        with patch.object(ControlCenter, "_atalaia_process_running", return_value=True), patch(
            "desktop.launcher.subprocess.Popen"
        ) as popen:
            result = self.center.start_server(4312, False)

        popen.assert_not_called()
        self.assertIn("em execução", result["message"])

    def test_start_server_without_script_raises_a_friendly_error(self) -> None:
        with patch.object(ControlCenter, "_atalaia_process_running", return_value=False), patch.object(
            ControlCenter, "_server_responding", return_value=False
        ):
            with self.assertRaisesRegex(FileNotFoundError, "inicialização"):
                self.center.start_server(4312, False)

    def test_stop_server_runs_the_shared_stop_script(self) -> None:
        (self.scripts / "parar.ps1").write_text("param([switch]$Silent)", encoding="utf-8")

        with patch.object(ControlCenter, "_atalaia_process_running", return_value=True), patch(
            "desktop.launcher.subprocess.run", return_value=self._completed()
        ) as run:
            result = self.center.stop_server()

        self.assertTrue(result["ok"])
        self.assertIn("parado", result["message"])
        command = run.call_args.args[0]
        self.assertEqual(command[0], "powershell.exe")
        self.assertIn("ATALAIA_STOP_SCRIPT", command[-1])
        self.assertIn("-Silent", command[-1])

    def test_stop_server_reports_failure_without_raising_a_subprocess_error(self) -> None:
        (self.scripts / "parar.ps1").write_text("param([switch]$Silent)", encoding="utf-8")
        failure = subprocess.CalledProcessError(1, "powershell.exe", stderr="erro cru")

        with patch.object(ControlCenter, "_atalaia_process_running", return_value=True), patch(
            "desktop.launcher.subprocess.run", side_effect=failure
        ):
            with self.assertRaisesRegex(RuntimeError, "Não foi possível parar"):
                self.center.stop_server()

    def test_stop_server_when_already_stopped(self) -> None:
        with patch.object(ControlCenter, "_atalaia_process_running", return_value=False):
            result = self.center.stop_server()

        self.assertTrue(result["ok"])
        self.assertIn("parado", result["message"])

    def test_create_shortcut_success(self) -> None:
        (self.root / "Atalaia.bat").write_text("@echo off", encoding="ascii")

        with patch("desktop.launcher.subprocess.run", return_value=self._completed()) as run:
            result = self.center.create_shortcut()

        self.assertTrue(result["ok"])
        self.assertIn("Atalho criado", result["message"])
        command = run.call_args.args[0]
        self.assertIn("ATALAIA_SHORTCUT_TARGET", command[-1])

    def test_create_shortcut_without_target_raises(self) -> None:
        with self.assertRaisesRegex(FileNotFoundError, "Atalho"):
            self.center.create_shortcut()

    def test_get_pairing_url_uses_the_saved_language(self) -> None:
        self.center.save_settings(4312, True)
        self.center.save_language("en")

        with patch.object(ControlCenter, "_server_responding", return_value=True):
            self.assertEqual(
                self.center.get_pairing_url(),
                "http://localhost:4312/pareamento?lang=en",
            )
        with patch.object(ControlCenter, "_server_responding", return_value=False):
            self.assertIsNone(self.center.get_pairing_url())

    def test_process_check_failure_does_not_break_status(self) -> None:
        self.center.save_settings(4312, False)
        data_dir = self.root / "data"
        data_dir.mkdir(exist_ok=True)
        (data_dir / ".pid").write_text("4242\nsrc/agent.js", encoding="utf-8")

        with patch("desktop.launcher.subprocess.run", side_effect=subprocess.CalledProcessError(1, "powershell.exe")):
            self.assertFalse(self.center._atalaia_process_running())
            status = self.center.get_status()

        self.assertFalse(status["serverRunning"])
        self.assertFalse(status["leagueRunning"])

    def test_process_check_is_done_by_the_shared_stop_script(self) -> None:
        (self.scripts / "parar.ps1").write_text("param([switch]$Silent,[switch]$Check)", encoding="utf-8")
        data_dir = self.root / "data"
        data_dir.mkdir(exist_ok=True)
        (data_dir / ".pid").write_text("4242\nsrc/agent.js", encoding="utf-8")

        with patch("desktop.launcher.subprocess.run", return_value=self._completed("running\n")) as run:
            self.assertTrue(self.center._atalaia_process_running())

        command = run.call_args.args[0]
        self.assertIn("-Check", command[-1])
        environment = run.call_args.kwargs["env"]
        self.assertEqual(environment["ATALAIA_STOP_SCRIPT"], str(self.scripts / "parar.ps1"))

    def test_firewall_failure_returns_a_friendly_message(self) -> None:
        (self.scripts / "liberar-firewall.ps1").write_text("param([switch]$Silent)", encoding="utf-8")
        failure = subprocess.CalledProcessError(1, "powershell.exe", stderr="negado")

        with patch("desktop.launcher.subprocess.run", side_effect=failure):
            result = self.center.liberar_firewall()

        self.assertFalse(result["ok"])
        self.assertIn("permissão do Windows", result["message"])


class LauncherImportTests(unittest.TestCase):
    def test_webview_is_imported_lazily(self) -> None:
        source = (Path(__file__).resolve().parents[1] / "launcher.py").read_text(encoding="utf-8")
        before_main = source.split("def main(", 1)[0]

        self.assertNotIn("import webview", before_main)


if __name__ == "__main__":
    unittest.main()
