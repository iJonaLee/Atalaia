import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from desktop.launcher import ControlCenter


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
        self.assertEqual(self.center.get_settings(), {"port": 4312, "demo": True, "language": "pt-BR"})

    def test_invalid_port_does_not_overwrite_saved_settings(self) -> None:
        self.center.save_settings(3100, False)

        with self.assertRaisesRegex(ValueError, "1 e 65535"):
            self.center.save_settings(0, True)

        self.assertEqual((self.root / "data" / "porta.txt").read_text(encoding="ascii"), "3100")
        self.assertEqual(
            json.loads((self.root / "data" / "atalaia-config.json").read_text(encoding="utf-8")),
            {"Demo": False, "language": "pt-BR"},
        )

    def test_saves_language_without_overwriting_other_settings(self) -> None:
        self.center.save_settings(3000, True)
        result = self.center.save_language("en")

        self.assertTrue(result["ok"])
        self.assertEqual(self.center.get_settings()["language"], "en")
        self.assertEqual(self.center.get_settings()["demo"], True)
        self.assertEqual(self.center.get_settings()["port"], 3000)

    def test_regular_settings_preserve_saved_language(self) -> None:
        self.center.save_settings(3000, True)
        self.center.save_language("en")
        self.center.save_settings(3100, False)

        settings = self.center.get_settings()
        self.assertEqual(settings["language"], "en")
        self.assertEqual(settings["port"], 3100)
        self.assertFalse(settings["demo"])

    def test_rejects_unsupported_language(self) -> None:
        with self.assertRaisesRegex(ValueError, "Português"):
            self.center.save_language("fr")

    def test_rejects_corrupt_port_in_existing_settings(self) -> None:
        data_dir = self.root / "data"
        data_dir.mkdir()
        (data_dir / "porta.txt").write_text("bad", encoding="ascii")

        with self.assertRaisesRegex(ValueError, "porta salva"):
            self.center.get_settings()

    def test_dashboard_url_stays_local_and_uses_saved_token(self) -> None:
        self.center.save_settings(4312, False)
        (self.root / "data" / ".token").write_text("local-token", encoding="utf-8")

        with patch.object(ControlCenter, "_server_responding", return_value=True):
            self.assertEqual(
                self.center.get_dashboard_url(),
                "http://localhost:4312/?t=local-token",
            )


    def test_frozen_app_root_is_found_from_nested_desktop_folder(self) -> None:
        app_root = self.root / "Atalaia"
        executable_dir = app_root / "Atalaia-Desktop"
        (app_root / "src").mkdir(parents=True)
        (app_root / "src" / "agent.js").write_text("", encoding="utf-8")
        (app_root / "scripts" / "windows").mkdir(parents=True)
        (app_root / "scripts" / "windows" / "iniciar.vbs").write_text("", encoding="utf-8")
        executable_dir.mkdir()
        executable = executable_dir / "Atalaia-Desktop.exe"

        with patch.object(sys, "frozen", True, create=True), patch.object(sys, "executable", str(executable)):
            from desktop.launcher import _find_app_root
            self.assertEqual(_find_app_root(), app_root)

    def test_frozen_ui_root_uses_ui_next_to_executable(self) -> None:
        executable_dir = self.root / "Atalaia-Desktop"
        ui_dir = executable_dir / "ui"
        ui_dir.mkdir(parents=True)
        (ui_dir / "index.html").write_text("", encoding="utf-8")
        executable = executable_dir / "Atalaia-Desktop.exe"

        with patch.object(sys, "frozen", True, create=True), patch.object(sys, "executable", str(executable)):
            from desktop.launcher import _find_ui_root
            self.assertEqual(_find_ui_root(), ui_dir)

    def test_port_cannot_change_while_atalaia_is_running(self) -> None:
        self.center.save_settings(3000, False)

        with patch.object(ControlCenter, "_atalaia_process_running", return_value=True):
            with self.assertRaisesRegex(RuntimeError, "Pare o servidor"):
                self.center.save_settings(4312, False)

        self.assertEqual(self.center.get_settings()["port"], 3000)


if __name__ == "__main__":
    unittest.main()
