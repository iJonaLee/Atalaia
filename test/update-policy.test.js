// Política de atualização da central (desktop/ui/update-policy.js): o que a
// janela faz na abertura conforme o modo salvo `updateMode`. A regra mora fora
// do app.js (que precisa de pywebview/DOM) para ser testável em Node puro.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const policy = require(path.join(ROOT, 'desktop', 'ui', 'update-policy.js'));
const appScript = fs.readFileSync(path.join(ROOT, 'desktop', 'ui', 'app.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(ROOT, 'desktop', 'ui', 'index.html'), 'utf8');

test('a política expõe os três modos conhecidos', () => {
  assert.deepEqual([...policy.MODES], ['automatic', 'manual', 'notify']);
});

test('modo manual não consulta o GitHub na abertura', () => {
  assert.equal(policy.startupAction('manual'), 'none');
});

test('modo notificar verifica sozinho e só avisa', () => {
  assert.equal(policy.startupAction('notify'), 'check');
});

test('modo automático verifica, baixa e aplica', () => {
  assert.equal(policy.startupAction('automatic'), 'check-and-apply');
});

test('modo ausente ou inválido cai em notificar (mesmo fallback do launcher)', () => {
  for (const value of [undefined, null, '', 'nunca', 'AUTO', 42, {}]) {
    assert.equal(policy.startupAction(value), 'check', `valor ${JSON.stringify(value)}`);
  }
  assert.equal(policy.normalizeMode('surpresa'), 'notify');
  assert.equal(policy.normalizeMode('manual'), 'manual');
});

test('o app.js usa a política na abertura e só verifica uma vez', () => {
  assert.match(appScript, /window\.AtalaiaUpdatePolicy/);
  assert.match(appScript, /maybeStartupUpdateCheck\(status\)/);
  assert.match(appScript, /startupUpdateChecked = true/, 'a verificação precisa ser única por sessão');
  assert.match(appScript, /checkForUpdate\(\{ silent: true \}\)/, 'a abertura não pode gerar toast de erro');
  assert.match(appScript, /action === "check-and-apply" && updateAvailable/, 'automático só aplica com versão nova');
});

test('a verificação da abertura espera a janela assentar antes de consultar', () => {
  assert.match(appScript, /setTimeout\(resolve, 2500\)/);
});

test('o index.html carrega a política antes do app.js', () => {
  const policyIndex = indexHtml.indexOf('src="update-policy.js"');
  const appIndex = indexHtml.indexOf('src="app.js"');
  assert.ok(policyIndex > 0, 'update-policy.js referenciado no index.html');
  assert.ok(policyIndex < appIndex, 'a política precisa carregar antes do app.js');
});
