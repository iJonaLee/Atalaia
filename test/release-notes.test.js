// Notas de release e versão: o publish do workflow extrai a seção do
// CHANGELOG com `grep -x "## $TAG"` no Linux. Em 0.1.8 o blob tinha fim de
// linha misto (a heading terminava em CRLF), o `\r` virava parte da linha,
// o grep não casava e a release saiu com nota em branco. O teste trava as
// três condições que causaram isso e a sincronia das cópias da versão.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function read(relative) {
  return fs.readFileSync(path.join(ROOT, relative), 'utf8');
}

const changelog = read('CHANGELOG.md');
const pkg = JSON.parse(read('package.json'));
const launcher = read('desktop/launcher.py');

// Mesma extração do publish: da heading exata até a próxima `## `.
function sectionBody(heading) {
  const lines = changelog.split('\n');
  const start = lines.indexOf(heading);
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

test('o CHANGELOG está inteiro em LF, sem CRLF nem espaço sobrando', () => {
  assert.ok(!changelog.includes('\r'), 'CHANGELOG.md contém CR: o grep -x do workflow falha');
  const withTrailing = changelog
    .split('\n')
    .map((line, index) => [index + 1, line])
    .filter(([, line]) => /[ \t]$/.test(line));
  assert.deepEqual(withTrailing, [], 'linhas com espaço sobrando no fim');
});

test('toda heading de versão segue o formato exato "## X.Y.Z"', () => {
  const headings = changelog.split('\n').filter((line) => line.startsWith('## '));
  assert.ok(headings.length >= 2, 'poucas seções de versão no CHANGELOG');
  const bad = headings.filter((line) => !/^## (\d+\.\d+\.\d+|Em desenvolvimento)$/.test(line));
  assert.deepEqual(bad, [], 'headings fora do padrão esperado pelo workflow');
});

test('a seção da versão publicada existe e tem conteúdo', () => {
  const heading = `## ${pkg.version}`;
  const body = sectionBody(heading);
  assert.ok(body !== null, `seção "${heading}" ausente do CHANGELOG`);
  assert.ok(
    /[^ \t\r\n]/.test(body),
    `seção "${heading}" vazia: a release publicaria nota em branco`,
  );
  assert.ok(
    changelog.split('\n').filter((line) => line === heading).length === 1,
    `seção "${heading}" duplicada`,
  );
});

test('o fallback "Em desenvolvimento" existe para tags sem seção', () => {
  assert.ok(sectionBody('## Em desenvolvimento') !== null, 'seção de fallback ausente');
});

test('.gitattributes mantém o CHANGELOG em LF no clone', () => {
  assert.match(read('.gitattributes'), /^CHANGELOG\.md text eol=lf$/m);
});

test('a versão do launcher acompanha o package.json', () => {
  const match = launcher.match(/^ATALAIA_VERSION = "([^"]+)"$/m);
  assert.ok(match, 'ATALAIA_VERSION não encontrada em desktop/launcher.py');
  assert.equal(match[1], pkg.version, 'ATALAIA_VERSION divergente da versão publicada');
});

test('o tutorial mostra a versão atual', () => {
  const svg = read('docs/assets/tutorial/install.svg');
  assert.ok(
    svg.includes(`Atalaia ${pkg.version}`),
    `install.svg não menciona "Atalaia ${pkg.version}"`,
  );
});
