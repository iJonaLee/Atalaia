'use strict';
// Configuração compartilhada: caminhos, porta, token local e variáveis do .env.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const RiotMatch = require('./riot-match');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.ATALAIA_DATA_DIR ? path.resolve(process.env.ATALAIA_DATA_DIR) : path.join(PROJECT_ROOT, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
for (const name of ['.token', '.pid', '.atalaia-rune-page.json', 'porta.txt', 'atalaia-config.json', 'atalaia.log', 'ip.txt']) {
  const legacyPath = path.join(PROJECT_ROOT, name);
  const dataPath = path.join(DATA_DIR, name);
  if (!process.env.ATALAIA_DATA_DIR && fs.existsSync(legacyPath) && !fs.existsSync(dataPath)) {
    try { fs.renameSync(legacyPath, dataPath); }
    catch (error) { throw new Error(`Não consegui mover ${name} para a pasta data: ${error.message}`); }
  }
}

try {
  const localEnv = fs.readFileSync(path.join(PROJECT_ROOT, '.env'), 'utf8');
  for (const line of localEnv.split(/\r?\n/)) {
    const entry = line.match(/^\s*(?:export\s+)?(RIOT_API_KEY|RIOT_ROUTING_REGION)\s*=\s*(.*?)\s*$/);
    if (!entry || process.env[entry[1]]) continue;
    const value = entry[2].replace(/^(["'])(.*)\1$/, '$2').trim();
    if (value) process.env[entry[1]] = value;
  }
} catch (error) {
  if (error.code !== 'ENOENT') console.warn('[Config] Não consegui ler o arquivo .env local.');
}

const PORT = Number(process.env.PORT) || Number((() => { try { return fs.readFileSync(path.join(DATA_DIR, 'porta.txt'), 'utf8'); } catch { return 0; } })()) || 3000;
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('A porta precisa ser um número entre 1 e 65535.');
const DEMO = process.argv.includes('--demo');
const RIOT_API_KEY = String(process.env.RIOT_API_KEY || '').trim();
const requestedRiotRegion = String(process.env.RIOT_ROUTING_REGION || 'americas').trim().toLowerCase();
const RIOT_ROUTING_REGION = RiotMatch.ROUTING_REGIONS.has(requestedRiotRegion) ? requestedRiotRegion : 'americas';
if (requestedRiotRegion !== RIOT_ROUTING_REGION) console.warn('[Config] RIOT_ROUTING_REGION inválida; usando americas.');

const TOKEN_FILE = path.join(DATA_DIR, '.token');
const RUNE_PAGE_FILE = path.join(DATA_DIR, '.atalaia-rune-page.json');
const PID_FILE = path.join(DATA_DIR, '.pid');
const QUEUE_LABELS = new Map([
  [420, 'Ranqueada Solo/Duo'], [440, 'Ranqueada Flex'], [400, 'Normal — Escolha Alternada'],
  [480, 'Swiftplay'], [450, 'ARAM'],
]);
const QUEUE_IDS = new Set(QUEUE_LABELS.keys());
const COOKIE_NAME = 'atalaia_t';

let TOKEN;
const tokenOk = value => {
  if (typeof value !== 'string') return false;
  const a = Buffer.from(value), b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
try {
  TOKEN = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
  if (!/^[a-f\d]{32}$/i.test(TOKEN)) throw new Error('Token local precisa ser renovado.');
} catch {
  TOKEN = crypto.randomBytes(16).toString('hex');
  fs.writeFileSync(TOKEN_FILE, TOKEN, { mode: 0o600 });
}

module.exports = {
  PROJECT_ROOT, DATA_DIR, PORT, DEMO, RIOT_API_KEY, RIOT_ROUTING_REGION,
  TOKEN_FILE, RUNE_PAGE_FILE, PID_FILE, QUEUE_LABELS, QUEUE_IDS, COOKIE_NAME,
  TOKEN, tokenOk,
};
