"""Consistência de idioma entre o código Python/HTML e o dicionário i18n.

O dicionário `ptToEn` em ``desktop/ui/i18n.js`` é a única fonte de
tradução da central. Toda string que o launcher devolve para a interface
(``message``, erros levantados etc.) e todo texto visível do
``index.html`` precisam existir como chave exata — caso contrário o texto
continua em português quando o usuário escolhe English (bug D1).
"""

import ast
import json
import re
import unittest
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LAUNCHER_PATH = ROOT / "desktop" / "launcher.py"
APP_JS_PATH = ROOT / "desktop" / "ui" / "app.js"
I18N_PATH = ROOT / "desktop" / "ui" / "i18n.js"
INDEX_PATH = ROOT / "desktop" / "ui" / "index.html"

TRANSLATABLE_ATTRIBUTES = ("placeholder", "title", "aria-label", "alt")
LETTERS = re.compile(r"[A-Za-zÀ-ÿ]")

# Padrões que capturam as strings que chegam ao usuário pela API do pywebview
# (ou pelos diálogos nativos mostrados antes da janela abrir).
MESSAGE_PATTERNS = (
    re.compile(r'"message":\s*"([^"]*)"'),
    re.compile(r'\braise\s+[A-Za-z_][\w.]*\(\s*"([^"]*)"'),
    re.compile(r'\bfailure\s*=\s*"([^"]*)"'),
    re.compile(r'_show_message\(\s*"([^"]*)"'),
)
APP_MESSAGE_PATTERNS = (
    re.compile(r'showNotice\(\s*"([^"]*)"'),
    # Literais passados por translate(): precisam existir no dicionário para
    # não aparecerem em português quando o idioma da janela é English.
    re.compile(r'\btranslate\(\s*"([^"]*)"'),
)


def load_dictionary() -> dict[str, str]:
    source = I18N_PATH.read_text(encoding="utf-8")
    dict_line = next(
        (line for line in source.splitlines() if line.strip().startswith("const ptToEn")),
        None,
    )
    if dict_line is None:
        raise AssertionError(f"linha do dicionário não encontrada em {I18N_PATH}")
    payload = dict_line[dict_line.index("{") : dict_line.rindex("}") + 1]
    return json.loads(payload)


def extract_messages(path: Path, patterns: tuple[re.Pattern[str], ...]) -> set[str]:
    source = path.read_text(encoding="utf-8")
    found: set[str] = set()
    for pattern in patterns:
        found.update(pattern.findall(source))
    return found


class _IndexTextParser(HTMLParser):
    """Coleta textos e atributos traduzíveis do index.html da central."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.entries: list[str] = []
        self._stack: list[tuple[str, bool]] = []
        self._no_translate = 0
        self._skip = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attributes = dict(attrs)
        marked = "data-no-translate" in attributes
        self._stack.append((tag, marked))
        if marked:
            self._no_translate += 1
        if tag in ("script", "style"):
            self._skip += 1
        if self._no_translate or self._skip:
            return
        for name in TRANSLATABLE_ATTRIBUTES:
            value = attributes.get(name)
            if value:
                self.entries.append(value)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attributes = dict(attrs)
        if self._no_translate or self._skip:
            return
        for name in TRANSLATABLE_ATTRIBUTES:
            value = attributes.get(name)
            if value:
                self.entries.append(value)

    def handle_endtag(self, tag: str) -> None:
        for index in range(len(self._stack) - 1, -1, -1):
            if self._stack[index][0] != tag:
                continue
            for position in range(len(self._stack) - 1, index - 1, -1):
                _, marked = self._stack[position]
                if marked:
                    self._no_translate -= 1
                if self._stack[position][0] in ("script", "style"):
                    self._skip -= 1
                del self._stack[position]
            break

    def handle_data(self, data: str) -> None:
        if self._no_translate or self._skip:
            return
        self.entries.append(data)


def index_entries() -> list[str]:
    parser = _IndexTextParser()
    parser.feed(INDEX_PATH.read_text(encoding="utf-8"))
    parser.close()
    return parser.entries


class I18nConsistencyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.dictionary = load_dictionary()

    def test_launcher_messages_exist_in_dictionary(self) -> None:
        messages = extract_messages(LAUNCHER_PATH, MESSAGE_PATTERNS)
        self.assertTrue(messages, "nenhuma mensagem extraída do launcher.py")
        missing = sorted(message for message in messages if message not in self.dictionary)
        self.assertEqual(missing, [], "mensagens do launcher.py sem entrada no dicionário i18n")

    def test_app_messages_exist_in_dictionary(self) -> None:
        messages = extract_messages(APP_JS_PATH, APP_MESSAGE_PATTERNS)
        self.assertTrue(messages, "nenhuma mensagem extraída do app.js")
        missing = sorted(message for message in messages if message not in self.dictionary)
        self.assertEqual(missing, [], "mensagens do app.js sem entrada no dicionário i18n")

    def test_index_html_texts_exist_in_dictionary(self) -> None:
        missing = sorted(
            {
                entry.strip()
                for entry in index_entries()
                if entry.strip() and LETTERS.search(entry) and entry.strip() not in self.dictionary
            }
        )
        self.assertEqual(missing, [], "textos do index.html sem entrada no dicionário i18n")

    def test_dictionary_values_are_unique_and_non_empty(self) -> None:
        values = list(self.dictionary.values())
        empty = sorted(key for key, value in self.dictionary.items() if not value.strip())
        self.assertEqual(empty, [], "traduções vazias no dicionário i18n")
        duplicated = sorted({value for value in values if values.count(value) > 1})
        self.assertEqual(
            duplicated,
            [],
            "colisões no enToPt invertido (duas chaves PT com a mesma tradução EN)",
        )

    def test_every_index_text_is_actually_translated_or_marked(self) -> None:
        # Garante que o marcador data-no-translate é honrado pelo parser do teste:
        # os textos marcados não podem aparecer na extração.
        entries = set(index_entries())
        self.assertNotIn("ATALAIA · WINDOWS", entries)
        self.assertNotIn("LEAGUE CLIENT", entries)

    def test_all_accented_literals_in_launcher_exist_in_dictionary(self) -> None:
        # Varredura ampla (AST) além dos padrões de mensagem: qualquer literal
        # com acento no launcher.py é PT de verdade e precisa de chave exata —
        # uma mensagem montada por f-string/concatenação não escapa do teste.
        # Docstrings ficam de fora (são documentação, não texto do usuário).
        source = LAUNCHER_PATH.read_text(encoding="utf-8")
        tree = ast.parse(source)
        docstrings: set[str] = set()
        for node in ast.walk(tree):
            if not isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            first = node.body[0] if node.body else None
            if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) and isinstance(first.value.value, str):
                docstrings.add(first.value.value)

        missing: set[str] = set()
        checked = 0
        for node in ast.walk(tree):
            if not isinstance(node, ast.Constant) or not isinstance(node.value, str):
                continue
            text = node.value
            if text in docstrings or not re.search(r"[À-ÿ]", text):
                continue
            checked += 1
            if text not in self.dictionary and text.strip() not in self.dictionary:
                missing.add(text)
        self.assertGreater(checked, 30, "varredura de literais acentuados encontrou poucos textos")
        self.assertEqual(sorted(missing), [], "literais acentuados do launcher.py sem entrada no dicionário i18n")


if __name__ == "__main__":
    unittest.main()
