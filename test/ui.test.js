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
