'use strict';

// Testes de integração: sobem o servidor em modo demo, numa pasta de dados temporária.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const root = path.resolve(__dirname, '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
    srv.on('error', reject);
  });
}

function request(port, method, urlPath, body, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...extraHeaders } }, res => {
      let data = ''; res.on('data', d => (data += d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    req.setTimeout(5000, () => req.destroy(new Error('timeout')));
    req.end(body);
  });
}

async function startServer(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaia-test-'));
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(root, 'src', 'agent.js'), '--demo'], {
    cwd: root, env: { ...process.env, PORT: String(port), ATALAIA_DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => { child.kill(); fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const tokenFile = path.join(dataDir, '.token');
  for (let i = 0; i < 100; i += 1) {
    try { await request(port, 'GET', '/teste'); if (fs.existsSync(tokenFile)) break; } catch { /* ainda subindo */ }
    await new Promise(r => setTimeout(r, 100));
  }
  return { port, token: fs.readFileSync(tokenFile, 'utf8').trim(), dataDir };
}

test('o servidor usa a pasta de dados informada e cria um token de 128 bits', async t => {
  const { token, dataDir } = await startServer(t);
  assert.match(token, /^[a-f\d]{32}$/);
  assert.ok(fs.existsSync(path.join(dataDir, '.pid')));
});

test('rotas protegidas exigem o token correto', async t => {
  const { port, token } = await startServer(t);
  assert.equal((await request(port, 'GET', '/champions')).status, 401);
  assert.equal((await request(port, 'GET', '/champions?t=errado')).status, 401);
  assert.equal((await request(port, 'GET', `/champions?t=${'0'.repeat(32)}`)).status, 401);
  const ok = await request(port, 'GET', `/champions?t=${token}`);
  assert.equal(ok.status, 200);
  assert.ok(Array.isArray(JSON.parse(ok.body)));
});

test('a pagina principal envia cabecalhos de privacidade', async t => {
  const { port, token } = await startServer(t);
  const res = await request(port, 'GET', `/?t=${token}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers['referrer-policy'], 'no-referrer');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
});

test('/teste informa se o token e valido sem expor o token', async t => {
  const { port, token } = await startServer(t);
  const good = await request(port, 'GET', `/teste?t=${token}`);
  assert.match(good.body, /válido/);
  assert.ok(!good.body.includes(token));
  assert.match((await request(port, 'GET', '/teste?t=x')).body, /inválido/);
});

test('/accept so aceita POST, rota errada responde 405 com Allow e desconhecida 404', async t => {
  const { port, token } = await startServer(t);
  const accept = await request(port, 'GET', `/accept?t=${token}`);
  assert.equal(accept.status, 405);
  assert.equal(accept.headers.allow, 'POST');
  assert.match(accept.headers['content-type'], /json/);
  assert.match(accept.body, /Metodo nao permitido/);
  const select = await request(port, 'GET', `/select?t=${token}`);
  assert.equal(select.status, 405);
  assert.equal(select.headers.allow, 'POST');
  const unknown = await request(port, 'GET', `/nao-existe?t=${token}`);
  assert.equal(unknown.status, 404);
  assert.match(unknown.headers['content-type'], /json/);
  assert.match(unknown.body, /Rota nao encontrada/);
});

test('corpo de requisicao grande demais nao trava o servidor', async t => {
  const { port, token } = await startServer(t);
  await request(port, 'POST', `/coach/target?t=${token}`, JSON.stringify({ championId: 1, lixo: 'a'.repeat(10000) })).catch(() => {});
  const after = await request(port, 'GET', `/champions?t=${token}`);
  assert.equal(after.status, 200);
});

test('o link com token valido define um cookie HttpOnly e o cookie autentica', async t => {
  const { port, token } = await startServer(t);
  const page = await request(port, 'GET', `/?t=${token}`);
  const setCookie = [].concat(page.headers['set-cookie'] || []).join(';');
  assert.match(setCookie, /atalaia_t=[a-f\d]{32}/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);
  const cookie = `atalaia_t=${token}`;
  assert.equal((await request(port, 'GET', '/session', null, { Cookie: cookie })).status, 200);
  assert.equal((await request(port, 'GET', '/champions', null, { Cookie: cookie })).status, 200);
  assert.equal((await request(port, 'GET', '/session')).status, 401);
  assert.equal((await request(port, 'GET', '/session', null, { Cookie: `atalaia_t=${'0'.repeat(32)}` })).status, 401);
});

test('um token invalido na URL nao define cookie', async t => {
  const { port } = await startServer(t);
  const page = await request(port, 'GET', '/?t=errado');
  assert.equal(page.headers['set-cookie'], undefined);
});

test('POST vindo de outro site (Origin diferente) e recusado', async t => {
  const { port, token } = await startServer(t);
  const evil = await request(port, 'POST', `/coach/target?t=${token}`, '{}', { Origin: 'http://site-malicioso.example' });
  assert.equal(evil.status, 403);
  const same = await request(port, 'POST', `/coach/target?t=${token}`, '{}', { Origin: `http://127.0.0.1:${port}` });
  assert.equal(same.status, 200);
});

test('a interface mobile carrega o arquivo de tradução somente após autenticação', async t => {
  const { port, token } = await startServer(t);
  assert.equal((await request(port, 'GET', '/i18n.js')).status, 401);
  const script = await request(port, 'GET', '/i18n.js', null, { Cookie: `atalaia_t=${token}` });
  assert.equal(script.status, 200);
  assert.match(script.headers['content-type'], /javascript/);
  assert.match(script.body, /atalaia-language/);
});

test('os arquivos estáticos do frontend exigem token, tipam certo e revalidam em 304', async t => {
  const { port, token } = await startServer(t);
  const files = [
    ['/styles.css', /text\/css/],
    ['/app.js', /javascript/],
    ['/theme.js', /javascript/],
    ['/manifest.json', /manifest\+json/],
    ['/icon-192.png', /image\/png/],
    ['/icon-512.png', /image\/png/],
  ];
  // sem token nada é servido
  assert.equal((await request(port, 'GET', '/app.js')).status, 401);
  assert.equal((await request(port, 'GET', '/styles.css')).status, 401);
  for (const [route, contentType] of files) {
    const headers = { 'Accept-Encoding': 'gzip' };
    const res = await request(port, 'GET', `${route}?t=${token}`, null, headers);
    assert.equal(res.status, 200, `${route} deve servir 200`);
    assert.match(res.headers['content-type'], contentType, `${route} content-type`);
    assert.ok(res.headers.etag, `${route} deve enviar ETag`);
    const revalidated = await request(port, 'GET', `${route}?t=${token}`, null, { ...headers, 'If-None-Match': res.headers.etag });
    assert.equal(revalidated.status, 304, `${route} deve revalidar em 304`);
  }
});

test('o idioma mobile acompanha a preferência salva e exige autenticação', async t => {
  const { port, token, dataDir } = await startServer(t);
  fs.writeFileSync(path.join(dataDir, 'atalaia-config.json'), JSON.stringify({ Demo: true, language: 'en' }));
  assert.equal((await request(port, 'GET', '/language')).status, 401);
  const response = await request(port, 'GET', '/language', null, { Cookie: `atalaia_t=${token}` });
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(response.body), { language: 'en' });
});

test('a tela de pareamento respeita o idioma escolhido e permite alternar', async t => {
  const { port, dataDir } = await startServer(t);
  fs.writeFileSync(path.join(dataDir, 'atalaia-config.json'), JSON.stringify({ Demo: true, language: 'en' }));
  const english = await request(port, 'GET', '/pareamento');
  assert.equal(english.status, 200);
  assert.match(english.body, /lang="en"/);
  assert.match(english.body, /ATALAIA READY/);
  assert.match(english.body, /href="\/pareamento\?lang=pt-BR/);
  const portuguese = await request(port, 'GET', '/pareamento?lang=pt-BR');
  assert.match(portuguese.body, /ATALAIA ATIVO/);
});

test('a pagina em iframe ganha cookie particionado e uma CSP que permite a central desktop', async t => {
  const { port, token } = await startServer(t);
  // A central desktop embute o painel em iframe (Sec-Fetch-Dest: iframe): lá o
  // SameSite=Strict nunca é enviado e tudo voltaria 401.
  const framed = await request(port, 'GET', `/?t=${token}`, null, { 'Sec-Fetch-Dest': 'iframe' });
  const setCookie = [].concat(framed.headers['set-cookie'] || []).join(';');
  assert.match(setCookie, /SameSite=None/i);
  assert.match(setCookie, /Secure/i);
  assert.match(setCookie, /Partitioned/i);
  // Acesso normal (celular, PC em cima) continua com o cookie de sempre.
  const top = await request(port, 'GET', `/?t=${token}`);
  const topCookie = [].concat(top.headers['set-cookie'] || []).join(';');
  assert.match(topCookie, /SameSite=Strict/i);
  assert.doesNotMatch(topCookie, /Partitioned/i);
  // frame-ancestors: só o próprio painel e a central (loopback/file) podem embastrar.
  const csp = framed.headers['content-security-policy'] || '';
  assert.match(csp, /frame-ancestors 'self' file: http:\/\/127\.0\.0\.1:\* http:\/\/localhost:\*/);
});

test('o rate limit de token não impede quem acerta o token', async t => {
  const { port, token } = await startServer(t);
  let last;
  for (let i = 0; i < 10; i += 1) last = await request(port, 'GET', '/session?t=errado');
  assert.equal(last.status, 429, '10 falhas seguidas devem responder 429');
  // Mesmo bloqueado, o token certo passa — e zera o contador.
  assert.equal((await request(port, 'GET', `/session?t=${token}`)).status, 200);
  // Sem isso, quem tem o token ficaria preso no 429 até a janela expirar.
  assert.equal((await request(port, 'GET', '/session?t=errado')).status, 401);
});

test('o servidor recusa novos consumidores SSE depois do limite', async t => {
  const { port, token } = await startServer(t);
  // Abre um SSE e só resolve quando os cabeçalhos chegam (a resposta fica aberta).
  const open = () => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: `/events?t=${token}` }, res => resolve({ req, res }));
    req.on('error', reject);
    req.end();
  });
  const openSse = [];
  t.after(() => { for (const s of openSse) s.req.destroy(); });
  for (let i = 0; i < 8; i += 1) {
    const s = await open();
    assert.equal(s.res.statusCode, 200, `SSE #${i + 1} deve abrir`);
    openSse.push(s);
  }
  const extra = await open();
  openSse.push(extra);
  assert.equal(extra.res.statusCode, 503, 'a 9ª conexão SSE deve ser recusada');
  // Fecha uma vaga: a próxima tentativa volta a ser aceita.
  openSse.shift().req.destroy();
  await new Promise(r => setTimeout(r, 200));
  const after = await open();
  openSse.push(after);
  assert.equal(after.res.statusCode, 200, 'com vaga liberada o SSE volta a abrir');
});

test('endpoint /metrics expõe contadores estruturados', async t => {
  const { port, token } = await startServer(t);
  const res = await request(port, 'GET', `/metrics?t=${token}`);
  assert.equal(res.status, 200);
  const body = JSON.parse(res.body);
  assert.ok(typeof body.requests === 'number');
  assert.ok(typeof body.byMethod === 'object');
  assert.ok(typeof body.byStatus === 'object');
  assert.ok(typeof body.errors4xx === 'number');
  assert.ok(typeof body.errors5xx === 'number');
  assert.ok(typeof body.avgMs === 'number');
  assert.ok(typeof body.poll === 'object');
});
