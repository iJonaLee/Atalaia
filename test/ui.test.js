const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
const appScript = scripts.at(-1)?.[1] || '';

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
