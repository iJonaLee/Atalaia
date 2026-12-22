import importlib.util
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


class PortableLauncherTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.launcher = load_launcher()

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


if __name__ == "__main__":
    unittest.main()
