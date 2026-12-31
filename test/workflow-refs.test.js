// Referências de arquivo nos workflows e nos READMEs: um script renomeado ou
// um caminho velho no docs só apareceria na hora de tagar a release (ou para
// quem segue o passo a passo). O teste resolve cada caminho que aponta para
// código do repositório e confirma que ele existe.
//
// Arquivos gerados (data/, build/, dist/, THIRD-PARTY-LICENSES) ficam de fora:
// não existem no checkout do CI.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const REPO_ROOTS = ['scripts', 'desktop', 'src', 'public', 'test', 'docs', '.github'];
const REPO_FILES = ['.env.example', 'package.json', 'Atalaia.bat', 'CHANGELOG.md'];
const GENERATED = ['data', 'build', 'dist'];

function exists(relative) {
  return fs.existsSync(path.join(ROOT, relative));
}

function workflowFiles() {
  const dir = path.join(ROOT, '.github', 'workflows');
  return fs.readdirSync(dir).filter((name) => /\.ya?ml$/.test(name)).map((name) => `.github/workflows/${name}`);
}

// Caminho candidato => normalizado ou null quando não é referência ao repo.
function repoPath(candidate) {
  const cleaned = candidate
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/[.,;:]+$/, '');
  if (!cleaned || cleaned.includes('*') || cleaned.includes('$') || cleaned.includes('%')) return null;
  if (/^https?:/.test(cleaned)) return null;
  const [head] = cleaned.split('/');
  if (GENERATED.includes(head)) return null;
  if (REPO_ROOTS.includes(head) || REPO_FILES.includes(cleaned)) return cleaned;
  return null;
}

test('os workflows só referenciam scripts e arquivos que existem', () => {
  const missing = [];
  let checked = 0;
  for (const file of workflowFiles()) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const candidates = [
      ...source.matchAll(/(?:\.\/)?scripts[\/\\][A-Za-z0-9_./\\-]+/g),
      ...source.matchAll(/(?:desktop|src|public|test|docs|\.github)\/[A-Za-z0-9_./\\-]+/g),
      ...source.matchAll(/(?:^|[\s"'=])((?:\.\/)?package\.json|CHANGELOG\.md|desktop\/requirements\.txt)/gm),
    ].map((match) => match[1] || match[0]);
    for (const candidate of candidates) {
      const target = repoPath(candidate.trim());
      if (!target) continue;
      checked += 1;
      if (!exists(target)) missing.push(`${file} -> ${target}`);
    }
  }
  assert.ok(checked >= 5, `poucas referências capturadas nos workflows (${checked})`);
  assert.deepEqual(missing, [], 'referências quebradas nos workflows');
});

test('os READMEs só citam caminhos do repositório que existem', () => {
  const missing = [];
  let checked = 0;
  for (const file of ['README.md', 'README.pt-BR.md']) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/```[\s\S]*?```/g, '');
    for (const match of source.matchAll(/`([^`\n]+)`/g)) {
      const target = repoPath(match[1]);
      if (!target) continue;
      checked += 1;
      if (!exists(target)) missing.push(`${file} -> ${target}`);
    }
  }
  assert.ok(checked >= 15, `poucos caminhos capturados nos READMEs (${checked})`);
  assert.deepEqual(missing, [], 'caminhos de repositório inexistentes citados nos READMEs');
});

test('o workflow de release continua apontando para os empacotadores', () => {
  const source = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release-portable.yml'), 'utf8');
  for (const script of [
    'scripts/windows/build-desktop.ps1',
    'scripts/windows/package-portable.ps1',
    'scripts/windows/package-installer.ps1',
  ]) {
    assert.ok(source.includes(script), `release-portable.yml não referencia ${script}`);
    assert.ok(exists(script), `${script} sumiu do repositório`);
  }
  assert.match(source, /CHANGELOG\.md/, 'o publish precisa continuar extraindo notas do CHANGELOG');
  assert.match(source, /SHA256SUMS\.txt/, 'a release precisa continuar publicando os hashes');
});
