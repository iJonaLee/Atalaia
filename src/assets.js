'use strict';
// Imagens do client: ícones de perfil/campeão, splash e itens, com cache LRU (teto de
// bytes + TTL), cache de resultados NEGATIVOS (TTL curto) e fallback no Data Dragon.
const { lcuRaw, readLock } = require('./lcu');
const { ensureDD, ddReady } = require('./ddragon');

// ---- Cache LRU em memória ----
// Sem teto, os Map guardavam Buffers pra sempre e a RAM só crescia. A ordem do Map é a
// recência: o primeiro item é o menos usado e sai primeiro; entradas têm TTL.
class ByteCache {
  constructor({ maxBytes = 32 * 1024 * 1024, maxEntries = 4000, ttlMs = 60 * 60 * 1000, negativeTtlMs = 30 * 1000 } = {}) {
    this.maxBytes = maxBytes;
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
    this.negativeTtlMs = negativeTtlMs;
    this.map = new Map();
    this.bytes = 0;
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (Date.now() >= entry.expiresAt) { this.delete(key); return undefined; }
    this.map.delete(key);
    this.map.set(key, entry); // refresca a recência
    return entry.value;
  }

  set(key, value, bytes = 0, negative = false) {
    this.delete(key);
    if (bytes > this.maxBytes) return false; // maior que o teto: não guarda
    this.map.set(key, { value, bytes, expiresAt: Date.now() + (negative ? this.negativeTtlMs : this.ttlMs) });
    this.bytes += bytes;
    while ((this.bytes > this.maxBytes || this.map.size > this.maxEntries) && this.map.size > 1) {
      const oldest = this.map.keys().next().value;
      if (oldest === key) break;
      this.delete(oldest);
    }
    return true;
  }

  delete(key) {
    const entry = this.map.get(key);
    if (!entry) return;
    this.map.delete(key);
    this.bytes -= entry.bytes;
  }

  get size() { return this.map.size; }
}

const iconCache = new ByteCache();
const splashCache = new ByteCache();
const itemCache = new ByteCache();
const NEGATIVE = Object.freeze({ negative: true });

// Busca no LCU com cache. O resultado NEGATIVO (client fechado, ícone inexistente ou
// erro) também é cacheado por TTL curto: antes, ícone inexistente refazia a chamada ao
// LCU em cada request de imagem.
async function cachedAsset(cache, key, lcuPath) {
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const lock = await readLock();
  if (lock) {
    try {
      const r = await lcuRaw(lcuPath, lock);
      if (r.status === 200 && Buffer.isBuffer(r.body) && r.body.length) {
        const entry = { type: r.type, body: r.body };
        cache.set(key, entry, r.body.length, false);
        return entry;
      }
    } catch (error) { console.warn('[Assets]', lcuPath.replace(/^\/lol-game-data\/assets\/v1\//, ''), error.message); }
  }
  cache.set(key, NEGATIVE, 0, true);
  return NEGATIVE;
}

function notFound(res) {
  res.writeHead(404, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify({ error: 'Imagem nao encontrada.' }));
}

function redirectTo(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' }).end();
}

function sendImage(res, entry, fallbackType) {
  res.writeHead(200, { 'Content-Type': entry.type || fallbackType, 'Cache-Control': 'max-age=86400' });
  res.end(entry.body);
}

async function handleAsset(req, res, url) {
  const profileIcon = /^\/profile-icon\/(\d+)\.jpg$/.exec(url.pathname);
  if (profileIcon) {
    const entry = await cachedAsset(iconCache, `profile_${profileIcon[1]}`,
      `/lol-game-data/assets/v1/profile-icons/${profileIcon[1]}.jpg`);
    if (entry === NEGATIVE) {
      // Sem client (ou modo demo): cai no Data Dragon (ícone é .png lá) em vez de 404.
      const dd = ensureDD() || await ddReady().catch(() => null);
      if (dd?.version) { redirectTo(res, `https://ddragon.leagueoflegends.com/cdn/${dd.version}/img/profileicon/${profileIcon[1]}.png`); return true; }
      notFound(res); return true;
    }
    sendImage(res, entry, 'image/jpeg');
    return true;
  }

  const ic = /^\/champ\/(\d+)\.png$/.exec(url.pathname);
  if (ic) {
    const entry = await cachedAsset(iconCache, ic[1], `/lol-game-data/assets/v1/champion-icons/${ic[1]}.png`);
    if (entry === NEGATIVE) {
      const dd = ensureDD();
      const c = dd?.byKey?.get(Number(ic[1]));
      if (c) { redirectTo(res, `https://ddragon.leagueoflegends.com/cdn/${dd.version}/img/champion/${c.id}.png`); return true; }
      notFound(res); return true;
    }
    sendImage(res, entry, 'image/png');
    return true;
  }

  const splash = /^\/champ-splash\/(\d+)\/(\d+)\.jpg$/.exec(url.pathname);
  if (splash) {
    const key = `${splash[1]}_${splash[2]}`;
    const splashId = Number(splash[1]) * 1000 + Number(splash[2]);
    const entry = await cachedAsset(splashCache, key,
      `/lol-game-data/assets/v1/champion-splashes/${splash[1]}/${splashId}.jpg`);
    if (entry === NEGATIVE) {
      const dd = ensureDD();
      const c = dd?.byKey?.get(Number(splash[1]));
      if (c) { redirectTo(res, `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${c.id}_${Number(splash[2])}.jpg`); return true; }
      notFound(res); return true;
    }
    sendImage(res, entry, 'image/jpeg');
    return true;
  }

  const item = /^\/item\/(\d+)\.png$/.exec(url.pathname);
  if (item) {
    const entry = await cachedAsset(itemCache, item[1], `/lol-game-data/assets/v1/items/${item[1]}.png`);
    if (entry === NEGATIVE) {
      const dd = ensureDD() || await ddReady().catch(() => null);
      if (dd?.version) { redirectTo(res, `https://ddragon.leagueoflegends.com/cdn/${dd.version}/img/item/${item[1]}.png`); return true; }
      notFound(res); return true;
    }
    sendImage(res, entry, 'image/png');
    return true;
  }

  return false;
}

module.exports = { handleAsset, ByteCache };
