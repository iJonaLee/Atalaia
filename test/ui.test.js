const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
// O frontend é servido em arquivos separados (public/app.js + public/styles.css);
// o HTML só os referencia.
const appScript = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

test('o HTML referencia os arquivos externos de CSS e JS', () => {
  assert.match(html, /<link rel="stylesheet" href="\/styles\.css">/);
  assert.match(html, /<script src="\/app\.js" defer><\/script>/);
  assert.doesNotMatch(html, /<style>/, 'CSS nao deve voltar a ser inline');
});

test('a interface mantém as quatro seções principais', () => {
  for (const tab of ['live', 'profile', 'collection', 'social']) {
    assert.match(html, new RegExp(`data-tab="${tab}"`));
  }
});

test('a seleção de modos tem tela própria e preserva os IDs de fila', () => {
  assert.match(html, /id="modeScreen"[^>]*role="dialog"/);
  assert.match(html, /id="openModePicker"/);
  assert.match(html, /id="selectedModeName"/);
  for (const queue of ['420', '440', '400', '480', '450']) assert.match(html, new RegExp(`data-q="${queue}"`));
  assert.match(appScript, /selectQueueMode\(c\.dataset\.q\);\s*closeModePicker\(\)/);
  assert.match(appScript, /localStorage\.setItem\('atalaia-queue'/);
});

test('o script da interface continua sintaticamente válido', () => {
  assert.ok(appScript.length > 0, 'script principal encontrado');
  assert.doesNotThrow(() => new Function(appScript));
});

test('as cinco rotas usam os símbolos oficiais do League of Legends', () => {
  for (const role of ['top', 'jungle', 'middle', 'bottom', 'utility']) {
    assert.ok(appScript.includes(`roleAsset('${role}')`), `${role} official icon missing`);
  }
  assert.ok(appScript.includes('FILL: roleIcon('), 'fill fallback icon missing');
});

 test('o dashboard desktop sincroniza o idioma pela URL e por postMessage', () => {
  const desktopApp = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'ui', 'app.js'), 'utf8');
  assert.match(desktopApp, /dashboardUrl\.searchParams\.get\("lang"\) !== selectedLanguage/);
  assert.match(desktopApp, /dashboardUrl\.searchParams\.set\("lang", selectedLanguage\)/);
  assert.match(desktopApp, /type: "atalaia-language", language: selectedLanguage/);
 });

// A página pública do GitHub Pages (docs/) também é servida em arquivos externos.
const docsHtml = fs.readFileSync(path.join(__dirname, '..', 'docs', 'index.html'), 'utf8');
const docsScript = fs.readFileSync(path.join(__dirname, '..', 'docs', 'app.js'), 'utf8');
const docsCss = fs.readFileSync(path.join(__dirname, '..', 'docs', 'styles.css'), 'utf8');

test('a página pública referencia CSS e JS externos, sem estilo inline', () => {
  assert.match(docsHtml, /<link rel="stylesheet" href="styles\.css">/);
  assert.match(docsHtml, /<script src="app\.js" defer><\/script>/);
  assert.doesNotMatch(docsHtml, /<style>/, 'CSS da pagina publica nao deve ser inline');
  assert.doesNotThrow(() => new Function(docsScript), 'docs/app.js deve ser sintaticamente valido');
});

test('a página pública só referencia arquivos locais que existem', () => {
  const localRefs = [...docsHtml.matchAll(/(?:src|href)="([^"#][^"]*)"/g)]
    .map((match) => match[1])
    .filter((ref) => !/^(?:https?:|\/download\/|mailto:)/.test(ref));
  assert.ok(localRefs.length > 0, 'referencias locais encontradas');
  for (const ref of localRefs) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'docs', ref)), `docs/${ref} ausente`);
  }
  assert.match(docsCss, /url\('assets\/fonts\/syne-latin\.woff2'\)/, 'fonte display auto-hospedada');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'docs', 'assets', 'fonts', 'syne-latin.woff2')));
});

// ---------- D1: consistência de i18n da central (public/) ----------
// Espelha desktop/tests/test_i18n_consistency.py: todo texto visível do
// index.html e as strings estáticas do app.js precisam existir no dicionário
// ptToEn (ou ser cobertas pelos fallbacks de regex do tr()), senão o texto
// continua em português quando o usuário troca para English.
const i18nScript = fs.readFileSync(path.join(__dirname, '..', 'public', 'i18n.js'), 'utf8');

function loadPtToEn() {
  const match = i18nScript.match(/const ptToEn = (\{[^\n]*\})/);
  assert.ok(match, 'dicionário ptToEn não encontrado em public/i18n.js');
  return JSON.parse(match[1]);
}

// Fallbacks de regex do tr(): strings compostas ("Nível 30", "12 campeões"…)
// são traduzidas por padrão em vez de chave exata. Extraímos os literals do
// próprio i18n.js para o teste não precisar de uma cópia que envelhece.
function trFallbackPatterns() {
  const sources = [...i18nScript.matchAll(/\.match\((\/(?:[^/\\\n]|\\.)*\/)\)/g)].map((m) => m[1]);
  assert.ok(sources.length >= 10, `fallbacks do tr() não encontrados (${sources.length})`);
  return sources.map((src) => new RegExp(src.slice(1, -1)));
}

// Varredor leve do index.html: coleta textos e atributos traduzíveis,
// respeitando data-no-translate e ignorando <script>/<style>.
function indexEntries(source) {
  const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  const entries = [];
  const stack = [];
  let noTranslate = 0;
  let skip = 0;
  const tokens = source.match(/<!--[\s\S]*?-->|<![^>]*>|<\/?[a-zA-Z][^>]*>|[^<]+/g) || [];
  for (const token of tokens) {
    if (token.startsWith('<!')) continue;
    if (token.startsWith('</')) {
      const tag = (token.match(/^<\/([a-zA-Z][\w-]*)/) || [])[1];
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag !== tag) continue;
        for (let j = stack.length - 1; j >= i; j--) {
          if (stack[j].noTranslate) noTranslate -= 1;
          if (stack[j].skip) skip -= 1;
          stack.pop();
        }
        break;
      }
      continue;
    }
    if (token.startsWith('<')) {
      const tag = (token.match(/^<([a-zA-Z][\w-]*)/) || [])[1];
      if (!tag) continue;
      const marked = /data-no-translate/.test(token);
      const isSkip = tag === 'script' || tag === 'style';
      if (!noTranslate && !skip) {
        for (const attr of ['placeholder', 'title', 'aria-label', 'alt']) {
          const value = token.match(new RegExp(`(?:^|\\s)${attr}="([^"]*)"`));
          if (value && value[1]) entries.push(value[1]);
        }
      }
      const selfClosing = /\/>$/.test(token) || VOID.has(tag);
      if (!selfClosing) {
        stack.push({ tag, noTranslate: marked, skip: isSkip });
        if (marked) noTranslate += 1;
        if (isSkip) skip += 1;
      }
      continue;
    }
    if (!noTranslate && !skip) entries.push(token);
  }
  return entries;
}

// Strings estáticas do app.js que chegam ao usuário via textContent/atributos.
function appStaticStrings(source) {
  const found = [];
  const push = (value) => { if (value) found.push(value); };
  const viewsBlock = source.match(/const VIEWS = \{([\s\S]*?)\n\};/);
  assert.ok(viewsBlock, 'bloco VIEWS não encontrado em public/app.js');
  for (const [, arr] of viewsBlock[1].matchAll(/\[((?:'[^']*')(?:,\s*'[^']*')*)\]/g)) {
    for (const item of arr.matchAll(/'([^']*)'/g)) push(item[1]);
  }
  for (const [, value] of source.matchAll(/document\.title = '((?:[^'\\]|\\.)*)'/g)) push(value);
  for (const [, value] of source.matchAll(/\.textContent = '((?:[^'\\]|\\.)*)'/g)) push(value);
  for (const [, value] of source.matchAll(/setAttribute\('(?:aria-label|title)', '((?:[^'\\]|\\.)*)'\)/g)) push(value);
  for (const [, value] of source.matchAll(/flashMsg\('((?:[^'\\]|\\.)*)'/g)) push(value);
  for (const [, value] of source.matchAll(/infoCard\('((?:[^'\\]|\\.)*)'/g)) push(value);
  return found;
}

test('o dicionário i18n da central não tem traduções vazias', () => {
  const dictionary = loadPtToEn();
  assert.ok(Object.keys(dictionary).length > 200, 'dicionário parece curto demais');
  const empty = Object.keys(dictionary).filter((key) => !String(dictionary[key]).trim());
  assert.deepEqual(empty, [], 'traduções vazias no ptToEn');
  // Colisões de valor EN são permitidas: o enToPt do i18n.js descarta ambíguos
  // de propósito (duas chaves PT podem traduzir para a mesma palavra em EN).
});

test('todo texto do index.html da central tem tradução', () => {
  const dictionary = loadPtToEn();
  const patterns = trFallbackPatterns();
  const missing = [...new Set(indexEntries(html)
    .map((entry) => entry.trim())
    .filter((entry) => entry && /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(entry))
    .filter((entry) => !dictionary[entry] && !patterns.some((pattern) => pattern.test(entry))))]
    .sort();
  assert.deepEqual(missing, [], 'textos do public/index.html sem entrada no ptToEn');
});

test('as strings estáticas do app.js da central têm tradução', () => {
  const dictionary = loadPtToEn();
  const patterns = trFallbackPatterns();
  const missing = [...new Set(appStaticStrings(appScript)
    .map((entry) => entry.trim())
    .filter((entry) => entry && /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(entry))
    .filter((entry) => !dictionary[entry] && !patterns.some((pattern) => pattern.test(entry))))]
    .sort();
  assert.deepEqual(missing, [], 'strings do public/app.js sem entrada no ptToEn');
});
