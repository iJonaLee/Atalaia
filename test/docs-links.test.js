// Links e âncoras dos documentos: README bilíngue e página pública (docs/).
// O site aponta para âncoras do README em português e o README troca de
// idioma por link relativo — um heading renomeado quebra tudo em silêncio,
// então o teste resolve cada referência local e confere o alvo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const README_EN = 'README.md';
const README_PT = 'README.pt-BR.md';
const DOCS_HTML = 'docs/index.html';

function read(relative) {
  return fs.readFileSync(path.join(ROOT, relative), 'utf8');
}

function exists(relative) {
  return fs.existsSync(path.join(ROOT, relative));
}

// Slug no estilo GitHub: minúsculas, sem pontuação, espaços vira hífen.
// Mantém letras acentuadas (GitHub também mantém).
function slug(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-');
}

// Âncoras de um Markdown: headings fora de blocos cercados por ``` (os
// comentários "# Windows" dentro dos blocos de código não são headings).
function markdownAnchors(source) {
  const anchors = new Set();
  let fenced = false;
  for (const line of source.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) anchors.add(slug(heading[1]));
  }
  return anchors;
}

// Links Markdown `[texto](alvo)`, com blocos de código removidos antes.
function markdownLinks(source) {
  const withoutCode = source.replace(/```[\s\S]*?```/g, '');
  const links = [];
  for (const match of withoutCode.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    links.push(match[1]);
  }
  return links;
}

function htmlIds(source) {
  const ids = new Set();
  for (const match of source.matchAll(/\sid="([^"]+)"/g)) ids.add(match[1]);
  for (const match of source.matchAll(/\sname="([^"]+)"/g)) ids.add(match[1]);
  return ids;
}

function decodeAnchor(anchor) {
  try {
    return decodeURIComponent(anchor);
  } catch (_) {
    return anchor;
  }
}

test('os dois READMEs existem e apontam um para o outro', () => {
  assert.ok(exists(README_EN), `${README_EN} ausente`);
  assert.ok(exists(README_PT), `${README_PT} ausente`);
  assert.match(read(README_EN), /\(README\.pt-BR\.md\)/, 'README em inglês sem seletor para o português');
  assert.match(read(README_PT), /\(README\.md\)/, 'README em português sem seletor para o inglês');
});

test('os links relativos dos READMEs apontam para arquivos existentes', () => {
  const missing = [];
  let checked = 0;
  for (const file of [README_EN, README_PT]) {
    for (const target of markdownLinks(read(file))) {
      if (/^(?:https?:|mailto:|#)/.test(target)) continue;
      const [relative] = target.split('#');
      if (!relative) continue;
      checked += 1;
      if (!exists(path.relative(ROOT, path.join(ROOT, relative)))) missing.push(`${file} -> ${target}`);
    }
  }
  assert.ok(checked >= 2, `poucos links relativos capturados (${checked})`);
  assert.deepEqual(missing, [], 'links relativos quebrados nos READMEs');
});

test('as âncoras dos links dos READMEs existem no destino', () => {
  const broken = [];
  for (const file of [README_EN, README_PT]) {
    const source = read(file);
    const own = markdownAnchors(source);
    for (const target of markdownLinks(source)) {
      const hashIndex = target.indexOf('#');
      if (hashIndex < 0 || /^(?:https?:|mailto:)/.test(target)) continue;
      const anchor = decodeAnchor(target.slice(hashIndex + 1));
      if (!anchor) continue;
      const relative = target.slice(0, hashIndex);
      const anchors = relative ? markdownAnchors(read(relative)) : own;
      if (!anchors.has(anchor)) broken.push(`${file} -> ${target}`);
    }
  }
  assert.deepEqual(broken, [], 'âncoras inexistentes nos links dos READMEs');
});

test('os links internos da página pública têm alvo no próprio HTML', () => {
  const source = read(DOCS_HTML);
  const ids = htmlIds(source);
  const broken = [];
  let checked = 0;
  for (const match of source.matchAll(/\shref="(#[^"]+)"/g)) {
    // <use href="#i-..."> é referência de sprite SVG, checada no teste abaixo.
    if (/^#i-/.test(match[1])) continue;
    checked += 1;
    if (!ids.has(match[1].slice(1))) broken.push(match[1]);
  }
  assert.ok(checked >= 4, `poucas âncaras internas capturadas (${checked})`);
  assert.deepEqual(broken, [], 'âncoras internas do docs/index.html sem id correspondente');
});

test('os símbolos SVG usados na página pública existem no sprite', () => {
  const source = read(DOCS_HTML);
  const ids = htmlIds(source);
  const missing = new Set();
  for (const match of source.matchAll(/<use href="#([^"]+)"/g)) {
    if (!ids.has(match[1])) missing.add(match[1]);
  }
  assert.deepEqual([...missing], [], 'ícones <use> sem <symbol> correspondente');
});

test('os links do site para o README em português resolvem no repositório', () => {
  const source = read(DOCS_HTML);
  const broken = [];
  let checked = 0;
  for (const match of source.matchAll(/blob\/main\/([^"#\s]+)(?:#([^"\s]+))?/g)) {
    const [, file, anchor] = match;
    checked += 1;
    if (!exists(file)) {
      broken.push(`${file} (arquivo ausente)`);
      continue;
    }
    if (anchor && file.endsWith('.md') && !markdownAnchors(read(file)).has(decodeAnchor(anchor))) {
      broken.push(`${file}#${decodeAnchor(anchor)} (âncora ausente)`);
    }
  }
  assert.ok(checked >= 2, `poucos links blob/main capturados (${checked})`);
  assert.deepEqual(broken, [], 'links do docs/index.html para arquivos do repositório quebrados');
});

test('as âncoras usadas pelo site existem mesmo no README em português', () => {
  // Regressão direta do bug de 0.1.8: o site linkava #página-de-download,
  // heading que já não existia mais (hoje é "Download").
  const anchors = markdownAnchors(read(README_PT));
  assert.ok(anchors.has('download'), 'âncora #download ausente no README.pt-BR.md');
  assert.ok(anchors.has('privacidade-e-dados-locais'), 'âncora de privacidade ausente');
});
