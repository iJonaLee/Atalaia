'use strict';
// Imagens do client: ícones de perfil/campeão, splash e itens, com cache e fallback no Data Dragon.
const { lcu, lcuRaw, readLock } = require('./lcu');
const { ensureDD, ddReady } = require('./ddragon');

const icons = new Map();
const splashes = new Map();
const itemIcons = new Map();

async function handleAsset(req, res, url) {
  const profileIcon = /^\/profile-icon\/(\d+)\.jpg$/.exec(url.pathname);
  if (profileIcon) {
    const key = `profile_${profileIcon[1]}`;
    if (!icons.has(key)) {
      const lock = readLock();
      if (!lock) { res.writeHead(404).end(); return true; }
      try {
        const r = await lcuRaw(`/lol-game-data/assets/v1/profile-icons/${profileIcon[1]}.jpg`, lock);
        if (r.status !== 200) { res.writeHead(404).end(); return true; }
        icons.set(key, r);
      } catch { res.writeHead(502).end(); return true; }
    }
    const r = icons.get(key);
    res.writeHead(200, { 'Content-Type': r.type || 'image/jpeg', 'Cache-Control': 'max-age=86400' });
    res.end(r.body);
    return true;
  }

  const ic = /^\/champ\/(\d+)\.png$/.exec(url.pathname);
  if (ic) {
    if (!icons.has(ic[1])) {
      const lock = readLock();
      if (lock) {
        try {
          const r = await lcuRaw(`/lol-game-data/assets/v1/champion-icons/${ic[1]}.png`, lock);
          if (r.status === 200) icons.set(ic[1], r);
        } catch {}
      }
      if (!icons.has(ic[1])) {
        const dd = ensureDD();
        const c = dd?.byKey?.get(Number(ic[1]));
        if (c) { res.writeHead(302, { Location: `https://ddragon.leagueoflegends.com/cdn/${dd.version}/img/champion/${c.id}.png` }).end(); return true; }
        res.writeHead(404).end(); return true;
      }
    }
    const r = icons.get(ic[1]);
    res.writeHead(200, { 'Content-Type': r.type || 'image/png', 'Cache-Control': 'max-age=86400' });
    res.end(r.body);
    return true;
  }

  const splash = /^\/champ-splash\/(\d+)\/(\d+)\.jpg$/.exec(url.pathname);
  if (splash) {
    const key = `${splash[1]}_${splash[2]}`;
    if (!splashes.has(key)) {
      const lock = readLock();
      if (lock) {
        try {
          const splashId = Number(splash[1]) * 1000 + Number(splash[2]);
          const r = await lcuRaw(`/lol-game-data/assets/v1/champion-splashes/${splash[1]}/${splashId}.jpg`, lock);
          if (r.status === 200) splashes.set(key, r);
        } catch {}
      }
      if (!splashes.has(key)) {
        const dd = ensureDD();
        const c = dd?.byKey?.get(Number(splash[1]));
        if (c) { res.writeHead(302, { Location: `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${c.id}_${Number(splash[2])}.jpg` }).end(); return true; }
        res.writeHead(404).end(); return true;
      }
    }
    const r = splashes.get(key);
    res.writeHead(200, { 'Content-Type': r.type || 'image/jpeg', 'Cache-Control': 'max-age=86400' });
    res.end(r.body);
    return true;
  }

  const item = /^\/item\/(\d+)\.png$/.exec(url.pathname);
  if (item) {
    if (!itemIcons.has(item[1])) {
      const lock = readLock();
      if (lock) {
        try {
          const r = await lcuRaw(`/lol-game-data/assets/v1/items/${item[1]}.png`, lock);
          if (r.status === 200) itemIcons.set(item[1], r);
        } catch {}
      }
      if (!itemIcons.has(item[1])) {
        const dd = ensureDD() || await ddReady().catch(() => null);
        if (dd) { res.writeHead(302, { Location: `https://ddragon.leagueoflegends.com/cdn/${dd.version}/img/item/${item[1]}.png` }).end(); return true; }
        res.writeHead(404).end(); return true;
      }
    }
    const r = itemIcons.get(item[1]);
    res.writeHead(200, { 'Content-Type': r.type || 'image/png', 'Cache-Control': 'max-age=86400' });
    res.end(r.body);
    return true;
  }

  return false;
}

module.exports = { handleAsset };
