"""Atualizador do desktop: distribuicao, selecao de asset, checksum e aplicacao.

Cobre os tres buracos corrigidos depois da v0.1.8: o asset escolhido por
distribuicao (o release so publica Atalaia-Portable.exe / Atalaia-Setup.exe,
mas o updater procurava Atalaia-Desktop.exe), a leitura do SHA256SUMS.txt
(os assets nunca tiveram label) e a execucao real do script de troca (que
era gravado mas nunca rodava).
"""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from desktop.launcher import (
    ATALAIA_VERSION,
    ControlCenter,
    detect_distribution,
    is_allowed_update_url,
    parse_sha256_sums,
)

LOCALAPPDATA = r"C:\Users\demo\AppData\Local"
ENV = {"LOCALAPPDATA": LOCALAPPDATA}
PORTABLE_EXE = rf"{LOCALAPPDATA}\Atalaia\Atalaia-Desktop\Atalaia-Desktop.exe"
INSTALLED_EXE = rf"{LOCALAPPDATA}\Programs\Atalaia\Atalaia-Desktop\Atalaia-Desktop.exe"
DEV_EXE = r"E:\repo\Atalaia\.venv\Scripts\python.exe"

HASH_PORTABLE = "a" * 64
HASH_SETUP = "b" * 64
SUMS_URL = "https://github.com/iJonaLee/Atalaia/releases/download/v9.9.9/SHA256SUMS.txt"
RELEASE_URL = "https://github.com/iJonaLee/Atalaia/releases/tag/v9.9.9"
SUMS_TEXT = f"{HASH_PORTABLE}  Atalaia-Portable.exe\n{HASH_SETUP}  Atalaia-Setup.exe\n"


def make_release(tag: str = "v9.9.9", *, with_checksums: bool = True, label: str | None = None):
    assets = [
        {
            "name": "Atalaia-Portable.exe",
            "browser_download_url": (
                "https://github.com/iJonaLee/Atalaia/releases/download/"
                f"{tag}/Atalaia-Portable.exe"
            ),
            "label": label,
        },
        {
            "name": "Atalaia-Setup.exe",
            "browser_download_url": (
                "https://github.com/iJonaLee/Atalaia/releases/download/"
                f"{tag}/Atalaia-Setup.exe"
            ),
            "label": label,
        },
    ]
    if with_checksums:
        assets.append(
            {"name": "SHA256SUMS.txt", "browser_download_url": SUMS_URL, "label": None}
        )
    return {
        "tag_name": tag,
        "html_url": f"https://github.com/iJonaLee/Atalaia/releases/tag/{tag}",
        "body": "Notas da release.",
        "published_at": "2026-01-01T00:00:00Z",
        "assets": assets,
    }


class ParseSha256SumsTests(unittest.TestCase):
    def test_extracts_the_hash_for_the_requested_asset(self) -> None:
        self.assertEqual(
            parse_sha256_sums(SUMS_TEXT, "Atalaia-Portable.exe"),
            HASH_PORTABLE,
        )
        self.assertEqual(parse_sha256_sums(SUMS_TEXT, "Atalaia-Setup.exe"), HASH_SETUP)

    def test_accepts_binary_marker_and_windows_line_endings(self) -> None:
        text = f"{HASH_PORTABLE} *Atalaia-Portable.exe\r\n{HASH_SETUP}  Atalaia-Setup.exe\r\n"
        self.assertEqual(parse_sha256_sums(text, "Atalaia-Portable.exe"), HASH_PORTABLE)

    def test_returns_none_for_other_files_or_garbage(self) -> None:
        self.assertIsNone(parse_sha256_sums(SUMS_TEXT, "Outro.exe"))
        self.assertIsNone(parse_sha256_sums("conteudo invalido", "Atalaia-Portable.exe"))
        self.assertIsNone(parse_sha256_sums("zz  Atalaia-Portable.exe", "Atalaia-Portable.exe"))
        self.assertIsNone(parse_sha256_sums("", "Atalaia-Portable.exe"))


class DetectDistributionTests(unittest.TestCase):
    def test_portable_when_running_under_localappdata_atalaia(self) -> None:
        self.assertEqual(detect_distribution(PORTABLE_EXE, ENV), "portable")

    def test_installed_when_running_under_programs_atalaia(self) -> None:
        self.assertEqual(detect_distribution(INSTALLED_EXE, ENV), "installed")

    def test_dev_outside_both_roots(self) -> None:
        self.assertEqual(detect_distribution(DEV_EXE, ENV), "dev")

    def test_missing_localappdata_falls_back_to_home_without_crashing(self) -> None:
        self.assertEqual(detect_distribution(DEV_EXE, {}), "dev")


class CheckForUpdateTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.center = ControlCenter(self.root)

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def run_check(self, distribution: str, release, *, sums_error: Exception | None = None):
        with (
            patch.object(ControlCenter, "_distribution", return_value=distribution),
            patch.object(self.center, "_http_get_json", return_value=release),
            patch.object(self.center, "_http_get_text", return_value=SUMS_TEXT) as get_text,
        ):
            if sums_error is not None:
                get_text.side_effect = sums_error
            result = self.center.check_for_update()
        return result, get_text

    def test_portable_picks_the_portable_asset_and_reads_the_checksums(self) -> None:
        result, get_text = self.run_check("portable", make_release())

        self.assertTrue(result["ok"])
        self.assertTrue(result["updateAvailable"])
        self.assertEqual(result["latestVersion"], "v9.9.9")
        self.assertTrue(result["downloadUrl"].endswith("/Atalaia-Portable.exe"))
        self.assertEqual(result["assetSha256"], HASH_PORTABLE)
        self.assertEqual(result["checksumsUrl"], SUMS_URL)
        self.assertEqual(result["releaseUrl"], RELEASE_URL)
        self.assertEqual(result["applyKind"], "portable")
        get_text.assert_called_once_with(SUMS_URL)

    def test_installed_picks_the_setup_asset(self) -> None:
        result, _ = self.run_check("installed", make_release())

        self.assertTrue(result["downloadUrl"].endswith("/Atalaia-Setup.exe"))
        self.assertEqual(result["assetSha256"], HASH_SETUP)
        self.assertEqual(result["applyKind"], "installed")

    def test_dev_has_no_direct_download_and_never_fetches_checksums(self) -> None:
        result, get_text = self.run_check("dev", make_release())

        self.assertTrue(result["ok"])
        self.assertTrue(result["updateAvailable"])
        self.assertEqual(result["downloadUrl"], "")
        self.assertEqual(result["assetSha256"], "")
        self.assertEqual(result["applyKind"], "dev")
        self.assertEqual(result["releaseUrl"], RELEASE_URL)
        get_text.assert_not_called()

    def test_same_version_skips_the_checksum_fetch(self) -> None:
        result, get_text = self.run_check("portable", make_release(tag=f"v{ATALAIA_VERSION}"))

        self.assertFalse(result["updateAvailable"])
        self.assertTrue(result["downloadUrl"].endswith("/Atalaia-Portable.exe"))
        get_text.assert_not_called()

    def test_label_wins_when_the_asset_has_a_valid_hash(self) -> None:
        result, get_text = self.run_check(
            "portable", make_release(label=f"  {HASH_PORTABLE}  ")
        )

        self.assertEqual(result["assetSha256"], HASH_PORTABLE)
        get_text.assert_not_called()

    def test_invalid_label_falls_back_to_the_checksums_file(self) -> None:
        result, get_text = self.run_check("portable", make_release(label="v9.9.9"))

        self.assertEqual(result["assetSha256"], HASH_PORTABLE)
        get_text.assert_called_once_with(SUMS_URL)

    def test_checksum_fetch_failure_keeps_the_check_usable(self) -> None:
        result, get_text = self.run_check(
            "portable", make_release(), sums_error=RuntimeError("Não foi possível consultar o GitHub.")
        )

        self.assertTrue(result["ok"])
        self.assertTrue(result["updateAvailable"])
        self.assertEqual(result["assetSha256"], "")
        get_text.assert_called_once()

    def test_release_without_checksums_asset_still_works(self) -> None:
        result, get_text = self.run_check("portable", make_release(with_checksums=False))

        self.assertTrue(result["ok"])
        self.assertEqual(result["checksumsUrl"], "")
        self.assertEqual(result["assetSha256"], "")
        get_text.assert_not_called()

    def test_github_failure_is_reported_as_not_ok(self) -> None:
        with patch.object(
            self.center,
            "_http_get_json",
            side_effect=RuntimeError("Não foi possível consultar o GitHub."),
        ):
            result = self.center.check_for_update()

        self.assertFalse(result["ok"])
        self.assertFalse(result["updateAvailable"])


class DownloadUpdateTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.center = ControlCenter(Path(self.temp_dir.name))

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def test_empty_url_is_rejected(self) -> None:
        result = self.center.download_update("")
        self.assertFalse(result["ok"])

    def test_destination_is_named_after_the_asset_in_the_url(self) -> None:
        url = "https://github.com/iJonaLee/Atalaia/releases/download/v9.9.9/Atalaia-Portable.exe"
        with patch.object(self.center, "_download_with_retry") as download:
            result = self.center.download_update(url, HASH_PORTABLE)

        self.assertTrue(result["ok"])
        args, _ = download.call_args
        self.assertEqual(args[0], url)
        self.assertEqual(args[1].name, "Atalaia-Portable.exe")
        self.assertEqual(args[2], HASH_PORTABLE)
        self.assertTrue(args[1].parent.is_dir())


class ApplyUpdateTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.center = ControlCenter(self.root)
        self.center.data_dir.mkdir(parents=True, exist_ok=True)
        self.download = self.root / "baixado.exe"
        self.download.write_bytes(b"fake exe")

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def apply(self, distribution: str, *, popen_error: OSError | None = None):
        with (
            patch.object(ControlCenter, "_distribution", return_value=distribution),
            patch.object(self.center, "stop_server", return_value={"ok": True, "message": "parado"}) as stop,
            patch("desktop.launcher.subprocess.Popen") as popen,
        ):
            if popen_error is not None:
                popen.side_effect = popen_error
            result = self.center.apply_update(str(self.download))
        return result, stop, popen

    def script_text(self) -> str:
        return (self.center.data_dir / "atalaia-update.ps1").read_text(encoding="utf-8")

    def test_missing_download_file_is_rejected(self) -> None:
        result = self.center.apply_update(str(self.root / "nao-existe.exe"))
        self.assertFalse(result["ok"])

    def test_dev_copy_refuses_to_self_update(self) -> None:
        result, stop, popen = self.apply("dev")

        self.assertFalse(result["ok"])
        self.assertIn("desenvolvimento", result["message"])
        stop.assert_not_called()
        popen.assert_not_called()

    def test_installed_runs_the_silent_installer_and_reopens_the_center(self) -> None:
        current_exe = self.root / "Atalaia-Desktop.exe"
        current_exe.write_bytes(b"exe")

        result, stop, popen = self.apply("installed")

        self.assertTrue(result["ok"], result.get("message"))
        script = self.script_text()
        self.assertIn("$ErrorActionPreference = 'Stop'", script)
        self.assertIn("while (Get-Process Atalaia*", script)
        self.assertIn("'/VERYSILENT','/NOCANCEL','/SUPPRESSMSGBOXES'", script)
        self.assertIn(f"Start-Process -FilePath '{current_exe}'", script)
        self.assertNotIn("Move-Item", script)
        stop.assert_called_once()
        popen.assert_called_once()
        invocation = popen.call_args.args[0]
        self.assertEqual(invocation[0], "powershell.exe")
        self.assertIn("-File", invocation)
        self.assertIn(str(self.center.data_dir / "atalaia-update.ps1"), invocation)
        self.assertIn("creationflags", popen.call_args.kwargs)

    def test_installed_without_current_exe_fails_before_stopping_anything(self) -> None:
        result, stop, popen = self.apply("installed")

        self.assertFalse(result["ok"])
        stop.assert_not_called()
        popen.assert_not_called()

    def test_portable_replaces_the_recorded_stub_and_reopens_it(self) -> None:
        stub = self.root / "Atalaia-Portable.exe"
        stub.write_bytes(b"stub")
        (self.root / "portable-source.txt").write_text(f"{stub}\n", encoding="utf-8")

        result, stop, popen = self.apply("portable")

        self.assertTrue(result["ok"], result.get("message"))
        script = self.script_text()
        self.assertIn(f"$dst = '{stub}'", script)
        self.assertIn("Move-Item -LiteralPath $src -Destination $dst -Force", script)
        self.assertIn("Start-Process -FilePath $dst", script)
        self.assertNotIn("/VERYSILENT", script)
        stop.assert_called_once()
        popen.assert_called_once()

    def test_portable_without_recorded_stub_gives_a_friendly_error(self) -> None:
        result, stop, popen = self.apply("portable")

        self.assertFalse(result["ok"])
        self.assertIn("portátil", result["message"])
        stop.assert_not_called()
        popen.assert_not_called()

    def test_portable_with_stale_recorded_stub_gives_a_friendly_error(self) -> None:
        (self.root / "portable-source.txt").write_text(
            str(self.root / "sumiu.exe"), encoding="utf-8"
        )

        result, _, _ = self.apply("portable")

        self.assertFalse(result["ok"])
        self.assertIn("portátil", result["message"])

    def test_spawn_failure_is_reported_to_the_ui(self) -> None:
        current_exe = self.root / "Atalaia-Desktop.exe"
        current_exe.write_bytes(b"exe")

        result, _, _ = self.apply("installed", popen_error=OSError("negado"))

        self.assertFalse(result["ok"])
        self.assertEqual(result["message"], "Não foi possível preparar a atualização.")


class OpenUrlTests(unittest.TestCase):
    def test_allowlist_accepts_the_repository_and_its_subpages(self) -> None:
        self.assertTrue(is_allowed_update_url("https://github.com/iJonaLee/Atalaia"))
        self.assertTrue(is_allowed_update_url(RELEASE_URL))
        self.assertTrue(
            is_allowed_update_url("https://github.com/iJonaLee/Atalaia?tab=readme")
        )

    def test_allowlist_rejects_everything_else(self) -> None:
        for url in (
            "",
            "https://evil.com/x",
            "javascript:alert(1)",
            "https://github.com/iJonaLee/Atalaia.evil.com/x",
            "https://github.com/iJonaLee/AtalaiaEvil",
            "file:///C:/Windows/System32/calc.exe",
        ):
            with self.subTest(url=url):
                self.assertFalse(is_allowed_update_url(url))

    def test_open_url_starts_the_browser_only_for_allowed_targets(self) -> None:
        temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(temp_dir.cleanup)
        center = ControlCenter(Path(temp_dir.name))

        with patch("os.startfile") as startfile:
            result = center.open_url(RELEASE_URL)
        self.assertTrue(result["ok"])
        startfile.assert_called_once_with(RELEASE_URL)

        with patch("os.startfile") as startfile:
            result = center.open_url("https://evil.com/x")
        self.assertFalse(result["ok"])
        startfile.assert_not_called()

    def test_open_url_reports_a_browser_failure(self) -> None:
        temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(temp_dir.cleanup)
        center = ControlCenter(Path(temp_dir.name))

        with patch("os.startfile", side_effect=OSError("sem navegador")):
            result = center.open_url(RELEASE_URL)

        self.assertFalse(result["ok"])
        self.assertEqual(result["message"], "Não foi possível abrir o endereço.")


if __name__ == "__main__":
    unittest.main()
