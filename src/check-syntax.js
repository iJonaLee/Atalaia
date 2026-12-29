'use strict';
// Ferramenta de desenvolvimento usada por `npm run check`: roda `node --check` em todos
// os arquivos JS que precisam ser válidos — src/*, public/i18n.js + public/app.js +
// public/theme.js, docs/app.js (página pública) e desktop/ui/*.js. Arquivo que ainda não
// existe é pulado, não faz o check falhar.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function listDir(relative) {
  const full = path.join(ROOT, relative);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full).filter(name => name.endsWith('.js')).map(name => `${relative}/${name}`).sort();
}

const files = [
  ...listDir('src'),
  ...listDir('desktop/ui'),
  ...['public/i18n.js', 'public/app.js', 'public/theme.js', 'docs/app.js'].filter(name => fs.existsSync(path.join(ROOT, name))),
];

let failed = 0;
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', path.join(ROOT, file)], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  } catch (error) {
    failed += 1;
    process.stderr.write(`Falha de sintaxe em ${file}:\n${String(error.stderr || error.message || error)}\n`);
  }
}

console.log(`sintaxe: ${files.length - failed}/${files.length} arquivos ok`);
if (failed > 0) process.exit(1);
