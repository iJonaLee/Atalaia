'use strict';
// Atalaia · motor de dicas de partida (sem dependências).
//
// Tudo aqui é HEURÍSTICA calculada localmente a partir do Data Dragon (patch atual) e dos dados ao vivo da partida.
// A Riot não oferece API pública de taxa de vitória por matchup nem de builds ranqueadas, então as recomendações
// são tendências baseadas em arquétipo, alcance, controle de grupo, dano e no placar da rota. Use como bússola, não como verdade.

const clean = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
const S = list => new Set(list.map(clean));
const join = names => names.length <= 1 ? (names[0] || '') : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;

// ---------- cache de planos de item (evita recalcular a cada tick de poll) ----------
const BUILD_CACHE_TTL = 10 * 1000;
const BUILD_CACHE_MAX = 200;
const buildCache = new Map(); // key -> { at, plan }
function buildCacheKey({ champId, mapId, items, enemies }) {
  const itemIds = (items || []).map(i => Number(i.id)).sort().join(',');
  const enemyIds = (enemies || []).map(e => Number(e.champId)).sort().join(',');
  return `${champId}|${mapId}|${itemIds}|${enemyIds}`;
}
function getBuildCache(key) {
  const entry = buildCache.get(key);
  if (!entry || Date.now() - entry.at > BUILD_CACHE_TTL) return null;
  buildCache.delete(key);
  buildCache.set(key, entry); // refresca recência (LRU)
  return entry.plan;
}
function setBuildCache(key, plan) {
  if (buildCache.size >= BUILD_CACHE_MAX) {
    const oldest = buildCache.keys().next().value;
    if (oldest !== key) buildCache.delete(oldest);
  }
  buildCache.set(key, { at: Date.now(), plan });
}
// Limpa entradas expiradas do cache periodicamente. .unref() para o timer nao
// segurar o event loop: sem isso o processo (e o npm test) nunca sai depois dos testes.
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of buildCache) {
    if (now - entry.at > BUILD_CACHE_TTL) buildCache.delete(key);
  }
}, 60 * 1000).unref();

// ---------- conhecimento curado (ids do Data Dragon, normalizados) ----------
const TRAITS = {
  // fortes nos primeiros níveis / bons em dominar a rota
  earlyBully: S(['Darius', 'Renekton', 'Pantheon', 'Olaf', 'Riven', 'Jayce', 'Lucian', 'Draven', 'Leona', 'Nautilus', 'Pyke', 'Elise',
    'LeeSin', 'XinZhao', 'Sett', 'Kled', 'Quinn', 'Kalista', 'Caitlyn', 'Nidalee', 'RekSai']),
  // fracos cedo, fortes com itens
  lateScaler: S(['Kayle', 'Vayne', 'Kassadin', 'Nasus', 'Veigar', 'Jinx', 'KogMaw', 'AurelionSol', 'Vladimir', 'Cassiopeia', 'Azir',
    'Smolder', 'Twitch', 'Ryze', 'Anivia', 'Senna', 'MasterYi', 'Gangplank', 'Zeri']),
  // controle de grupo confiável (stun, prender, suprimir, atordoar em área)
  hardCC: S(['Leona', 'Nautilus', 'Blitzcrank', 'Thresh', 'Alistar', 'Sejuani', 'Malphite', 'Amumu', 'Rammus', 'Morgana', 'Lissandra',
    'Ornn', 'Maokai', 'Poppy', 'Skarner', 'Zyra', 'Neeko', 'Vi', 'JarvanIV', 'Galio', 'Braum', 'Rell', 'Renata', 'Taric', 'Swain',
    'Lux', 'Varus', 'Ashe', 'Xerath', 'Velkoz', 'Cassiopeia', 'Fiddlesticks', 'Nocturne', 'Zac', 'Sion', 'Gragas', 'Camille',
    'Elise', 'Warwick', 'Rakan', 'Syndra', 'Annie', 'Veigar']),
  // consegue eliminar alvos frágeis rapidamente
  burst: S(['Zed', 'Talon', 'Khazix', 'Rengar', 'Qiyana', 'Naafiri', 'Akali', 'Katarina', 'Fizz', 'Leblanc', 'Evelynn', 'Annie',
    'Brand', 'Veigar', 'Syndra', 'Vex', 'Pyke', 'Nocturne', 'Kayn', 'Shaco', 'Diana', 'Ekko', 'Ahri', 'Lux', 'Xerath', 'Velkoz',
    'Zoe', 'Hwei', 'Neeko', 'Jayce', 'Nidalee', 'Draven', 'Samira']),
  // machuca de longe e desgasta na rota
  poke: S(['Ziggs', 'Xerath', 'Velkoz', 'Lux', 'Jayce', 'Nidalee', 'Varus', 'Ezreal', 'Caitlyn', 'Jhin', 'Hwei', 'Zoe', 'Teemo',
    'Corki', 'Lulu', 'Ashe', 'Anivia', 'Brand', 'Karma', 'Zyra', 'Syndra', 'Orianna', 'Viktor', 'Kennen', 'Gnar']),
  // se curam bastante (justifica anti-cura)
  sustain: S(['Aatrox', 'DrMundo', 'Warwick', 'Vladimir', 'Soraka', 'Yuumi', 'Swain', 'Sylas', 'Briar', 'Olaf', 'Fiddlesticks',
    'Zac', 'Tryndamere', 'Sona', 'Nami', 'Seraphine', 'Milio']),
};

// ---------- builds por arquétipo (nomes em inglês do Data Dragon; resolvidos ao vivo para o patch atual) ----------
// Se algum nome não existir mais no patch, ele é descartado em silêncio e o catálogo preenche o resto.
const BUILDS = {
  adc: {
    label: 'Atirador',
    core: ['Infinity Edge', 'Kraken Slayer', 'Phantom Dancer', "Lord Dominik's Regards", 'Bloodthirster', 'Guardian Angel'],
    alt: ['Immortal Shieldbow', "Runaan's Hurricane", 'Rapid Firecannon', 'Navori Flickerblade', 'Galeforce', "Guinsoo's Rageblade", 'Blade of the Ruined King', 'Mortal Reminder'],
    boots: "Berserker's Greaves",
  },
  mage: {
    label: 'Mago',
    core: ["Luden's Companion", 'Shadowflame', "Rabadon's Deathcap", "Zhonya's Hourglass", 'Void Staff', "Banshee's Veil"],
    alt: ["Liandry's Torment", 'Cryptbloom', 'Horizon Focus', 'Rod of Ages', 'Stormsurge', 'Lich Bane', "Rylai's Crystal Scepter", 'Morellonomicon', "Seraph's Embrace", 'Hextech Rocketbelt', 'Cosmic Drive'],
    boots: "Sorcerer's Shoes",
  },
  'assassin-ap': {
    label: 'Assassino (AP)',
    core: ['Hextech Rocketbelt', 'Shadowflame', "Rabadon's Deathcap", "Zhonya's Hourglass", 'Void Staff', "Banshee's Veil"],
    alt: ["Luden's Companion", 'Lich Bane', 'Stormsurge', 'Cryptbloom', "Liandry's Torment", 'Morellonomicon'],
    boots: "Sorcerer's Shoes",
  },
  'assassin-ad': {
    label: 'Assassino (AD)',
    core: ["Youmuu's Ghostblade", 'Opportunity', "Serylda's Grudge", 'Edge of Night', 'Axiom Arc', "Serpent's Fang"],
    alt: ['Voltaic Cyclosword', 'Hubris', 'Profane Hydra', 'Maw of Malmortius', 'Guardian Angel', 'Eclipse', 'Chempunk Chainsword'],
    boots: 'Ionian Boots of Lucidity',
  },
  fighter: {
    label: 'Lutador',
    core: ['Trinity Force', 'Black Cleaver', "Sterak's Gage", "Death's Dance", 'Maw of Malmortius', 'Guardian Angel'],
    alt: ['Sundered Sky', 'Eclipse', 'Stridebreaker', 'Ravenous Hydra', 'Titanic Hydra', 'Iceborn Gauntlet', 'Spirit Visage', 'Hullbreaker', 'Hubris'],
    boots: 'Plated Steelcaps',
  },
  tank: {
    label: 'Tanque',
    core: ['Sunfire Aegis', 'Thornmail', 'Frozen Heart', "Jak'Sho, The Protean", 'Spirit Visage', "Warmog's Armor"],
    alt: ["Randuin's Omen", 'Kaenic Rookern', 'Force of Nature', 'Gargoyle Stoneplate', 'Abyssal Mask', "Knight's Vow", "Dead Man's Plate", 'Heartsteel', 'Iceborn Gauntlet', 'Locket of the Iron Solari', "Zeke's Convergence"],
    boots: 'Plated Steelcaps',
  },
  enchanter: {
    label: 'Suporte de proteção',
    core: ['Moonstone Renewer', 'Staff of Flowing Water', 'Ardent Censer', 'Redemption', "Mikael's Blessing", "Knight's Vow"],
    alt: ["Shurelya's Battlesong", 'Imperial Mandate', 'Dawncore', "Zhonya's Hourglass", 'Locket of the Iron Solari', "Banshee's Veil"],
    boots: 'Ionian Boots of Lucidity',
  },
};

function archetypeOf(c) {
  const tags = c?.tags || [], primary = tags[0], info = c?.info || {};
  const ap = (info.magic || 0) > (info.attack || 0);
  if (tags.includes('Marksman')) return 'adc';
  if (tags.includes('Support') && tags.includes('Tank')) return 'tank';
  if (primary === 'Mage' && ap) return 'mage'; // Ahri, Syndra etc.: Mago mesmo com tag secundária de Assassino
  if (tags.includes('Assassin')) return ap ? 'assassin-ap' : 'assassin-ad';
  if (primary === 'Support') return 'enchanter';
  if (primary === 'Mage' || (tags.includes('Mage') && ap)) return 'mage';
  if (primary === 'Tank') return 'tank';
  return 'fighter';
}

// ---------- itens ----------
function makeResolver(dd, mapKey) {
  const valid = id => {
    const i = dd.items[String(id)];
    return i && i.maps?.[mapKey] !== false && i.gold?.purchasable && !i.hideFromAll && !i.requiredAlly ? i : null;
  };
  const cache = new Map();
  const resolve = name => {
    const key = clean(name);
    if (cache.has(key)) return cache.get(key);
    const id = (dd.byEnName.get(key) || []).find(valid);
    const item = id ? valid(id) : null;
    const out = item ? { id: Number(id), name: item.name, price: item.gold.total || 0 } : null;
    cache.set(key, out);
    return out;
  };
  return { resolve, valid };
}

// Custo para completar um item considerando componentes que você já tem (cada um é consumido uma vez).
function completeCost(items, id, owned, depth = 0) {
  const it = items[String(id)];
  if (!it) return 0;
  if ((owned.get(Number(id)) || 0) > 0) { owned.set(Number(id), owned.get(Number(id)) - 1); return 0; }
  const parts = it.from || [];
  if (!parts.length || depth > 4) return it.gold?.total || 0;
  return (it.gold?.base || 0) + parts.reduce((sum, p) => sum + completeCost(items, p, owned, depth + 1), 0);
}

function threatOf(enemies) {
  let ad = 0, ap = 0;
  const healers = [], hardCC = 0, burst = 0, tanks = 0;
  for (const c of enemies) {
    const primary = c.tags?.[0], w = primary === 'Tank' || primary === 'Support' ? 0.5 : 1;
    const isAp = primary === 'Mage' || (c.info?.magic || 0) > (c.info?.attack || 0);
    if (isAp) ap += w; else ad += w;
    const k = clean(c.id);
    if (TRAITS.sustain.has(k)) healers.push(c.name);
    if (TRAITS.hardCC.has(k)) hardCC += 1;
    if (TRAITS.burst.has(k)) burst += 1;
    if (c.tags?.[0] === 'Tank' || (c.tags?.includes('Tank') && (c.info?.defense || 0) >= 7)) tanks += 1;
  }
  const total = ap + ad || 1, apShare = ap / total, adShare = ad / total;
  return {
    apShare, adShare,
    label: !enemies.length ? 'Sem dados' : apShare >= 0.6 ? 'Dano mágico' : adShare >= 0.65 ? 'Dano físico' : 'Dano misto',
    healers, hardCC, burst, tanks,
  };
}

function situationalFor({ arch, threat, resolve, owned, skip }) {
  const out = [];
  const add = (name, reason) => {
    const it = resolve(name);
    if (it && !owned.has(it.id) && !skip.has(it.id) && !out.some(o => o.id === it.id)) out.push({ ...it, reason });
  };
  const ap = arch === 'mage' || arch === 'assassin-ap', tank = arch === 'tank';
  const squishy = ['adc', 'mage', 'assassin-ad', 'assassin-ap', 'enchanter'].includes(arch);
  if (threat.healers.length) {
    const why = `Anti-cura: ${join(threat.healers)} recuperam muita vida.`;
    if (ap) { add('Morellonomicon', why); add('Oblivion Orb', why); }
    else if (tank) { add('Thornmail', why); add('Bramble Vest', why); }
    else if (arch === 'adc') { add('Mortal Reminder', why); add("Executioner's Calling", why); }
    else { add('Chempunk Chainsword', why); add("Executioner's Calling", why); }
  }
  if (threat.tanks >= 2) {
    const why = `${threat.tanks} inimigos resistentes: penetração rende mais que dano bruto.`;
    if (ap) { add('Void Staff', why); add("Liandry's Torment", why); }
    else if (!tank && arch !== 'enchanter') { add('Black Cleaver', why); add("Lord Dominik's Regards", why); add("Serylda's Grudge", why); }
  }
  if (threat.apShare >= 0.6) {
    const why = 'A maior parte do dano inimigo é mágico: resistência mágica.';
    if (tank) { add('Force of Nature', why); add('Spirit Visage', why); }
    else { add('Maw of Malmortius', why); add("Banshee's Veil", why); add('Spirit Visage', why); }
  } else if (threat.adShare >= 0.65) {
    const why = 'A maior parte do dano inimigo é físico: armadura.';
    if (tank) { add("Randuin's Omen", why); add('Frozen Heart', why); }
    else if (ap) add("Zhonya's Hourglass", why);
    else if (squishy) { add('Guardian Angel', why); add("Death's Dance", why); }
    else { add("Death's Dance", why); add("Randuin's Omen", why); }
  }
  if (threat.burst >= 2 && squishy) {
    const why = `${threat.burst} inimigos podem te eliminar rápido: item defensivo/escudo.`;
    if (ap) add("Zhonya's Hourglass", why);
    else { add('Edge of Night', why); add('Guardian Angel', why); }
  }
  if (threat.hardCC >= 3) {
    const why = `${threat.hardCC} inimigos com controle de grupo: ganhe tenacidade ou limpe o CC.`;
    add("Mercury's Treads", why); add('Quicksilver Sash', why);
    if (arch === 'enchanter') add("Mikael's Blessing", why);
  }
  return out.slice(0, 5);
}

// Plano de itens: caminho principal, próximo item, botas e situacionais.
function itemPlan({ dd, champ, mapId = 11, items = [], enemies = [], cacheKey = null }) {
  const cacheKeyFinal = cacheKey || buildCacheKey({ champId: champ.key, mapId, items, enemies });
  const cached = getBuildCache(cacheKeyFinal);
  if (cached) return cached;
  const mapKey = String(mapId === 12 ? 12 : 11);
  const { resolve, valid } = makeResolver(dd, mapKey);
  const arch = archetypeOf(champ), spec = BUILDS[arch] || BUILDS.fighter;
  const ownedIds = new Set(items.map(i => Number(i.id)));
  const ownedCount = new Map();
  items.forEach(i => ownedCount.set(Number(i.id), (ownedCount.get(Number(i.id)) || 0) + (i.count || 1)));

  const wanted = [...spec.core, ...spec.alt].map(resolve).filter(Boolean);
  let source = 'arquétipo';
  let pool = [...new Map(wanted.map(i => [i.id, i])).values()];
  if (pool.length < 4) {
    // Rede de segurança: nomes mudaram no patch. Completa com itens finais do catálogo que combinam com o estilo.
    const tagFor = { adc: 'Damage', 'assassin-ad': 'Damage', fighter: 'Damage', mage: 'SpellDamage', 'assassin-ap': 'SpellDamage', tank: 'Armor', enchanter: 'ManaRegen' }[arch];
    const extra = Object.keys(dd.items).map(id => ({ id, it: valid(id) })).filter(({ it }) => it && !(it.into || []).length && (it.gold?.total || 0) >= 2200
      && !(it.tags || []).includes('Boots') && (it.tags || []).includes(tagFor))
      .sort((a, b) => b.it.gold.total - a.it.gold.total).slice(0, 8)
      .map(({ id, it }) => ({ id: Number(id), name: it.name, price: it.gold.total }));
    pool = [...new Map([...pool, ...extra].map(i => [i.id, i])).values()];
    source = 'catálogo (nomes do patch mudaram)';
  }
  const path = pool.slice(0, 6).map(i => ({ ...i, owned: ownedIds.has(i.id) }));
  const alternatives = pool.slice(6, 12).map(i => ({ ...i, owned: ownedIds.has(i.id) }));

  const threat = threatOf(enemies);
  const situational = situationalFor({ arch, threat, resolve, owned: ownedIds, skip: new Set(path.map(p => p.id)) });

  const nextItem = path.find(p => !p.owned);
  const next = nextItem ? { ...nextItem, cost: completeCost(dd.items, nextItem.id, new Map(ownedCount)) } : null;

  // Botas: ajusta ao dano inimigo e ao CC.
  let bootsName = spec.boots, bootsWhy = 'Padrão do seu estilo de campeão.';
  if (threat.apShare >= 0.6 || threat.hardCC >= 3) { bootsName = "Mercury's Treads"; bootsWhy = threat.hardCC >= 3 ? 'Muito controle de grupo inimigo.' : 'Dano inimigo majoritariamente mágico.'; }
  else if (threat.adShare >= 0.65 && ['fighter', 'tank', 'assassin-ad'].includes(arch)) { bootsName = 'Plated Steelcaps'; bootsWhy = 'Dano inimigo majoritariamente físico.'; }
  const bootsItem = resolve(bootsName) || resolve(spec.boots);
  const hasBoots = items.some(i => (dd.items[String(i.id)]?.tags || []).includes('Boots'));
  const boots = bootsItem ? { ...bootsItem, reason: bootsWhy, owned: hasBoots } : null;

  const result = { archetype: arch, archetypeLabel: spec.label, source, path, alternatives, next, boots, situational, threat };
  setBuildCache(cacheKeyFinal, result);
  return result;
}

// ---------- matchup ----------
const POS_LABEL = { TOP: 'Topo', JUNGLE: 'Selva', MIDDLE: 'Meio', BOTTOM: 'Atirador', UTILITY: 'Suporte' };
const STANCE = {
  aggressive: { label: 'AGRESSIVO', emoji: '🔥', short: 'Pressione' },
  balanced: { label: 'EQUILIBRADO', emoji: '⚖️', short: 'Jogue pelo placar' },
  passive: { label: 'PASSIVO', emoji: '🛡️', short: 'Jogue seguro e escale' },
};

function flagsOf(c) {
  const k = clean(c.id), r = c.stats?.attackrange || 0;
  return {
    earlyBully: TRAITS.earlyBully.has(k), lateScaler: TRAITS.lateScaler.has(k), hardCC: TRAITS.hardCC.has(k),
    burst: TRAITS.burst.has(k), poke: TRAITS.poke.has(k), sustain: TRAITS.sustain.has(k),
    range: r, melee: r <= 200, squishy: (c.stats?.hp || 0) < 640,
  };
}

function itemsWorth(dd, items) {
  return (items || []).reduce((sum, i) => sum + (dd.items[String(i.id)]?.gold?.total || i.price || 0) * (i.count || 1), 0);
}

function matchupFor({ dd, me, opp, opp2, role, time, self, oppLive }) {
  const a = flagsOf(me), b = flagsOf(opp);
  let score = 0;
  const reasons = [];
  const add = (v, text) => { score += v; reasons.push({ v, text }); };
  const laneWeight = time >= 840 ? 0.4 : 1; // depois da fase de rotas, os traços do campeão pesam menos

  const base = [];
  if (a.earlyBully && !b.earlyBully) base.push([2, `${me.name} é forte nos primeiros níveis.`]);
  if (b.earlyBully && !a.earlyBully) base.push([-2, `${opp.name} domina os primeiros níveis.`]);
  if (a.lateScaler && !b.lateScaler) base.push([-1.5, `${me.name} fica mais forte mais tarde: o objetivo é chegar vivo e com farm.`]);
  if (b.lateScaler && !a.lateScaler) base.push([1.5, `${opp.name} escala melhor: puna agora, antes dos itens dele.`]);
  const dRange = a.range - b.range;
  if (dRange >= 100) base.push([1, `Você tem mais alcance (${a.range} vs ${b.range}).`]);
  if (dRange <= -100) base.push([-1, `${opp.name} alcança você primeiro (${b.range} vs ${a.range}).`]);
  if (b.hardCC && !a.hardCC) base.push([-1, `${opp.name} tem controle de grupo confiável.`]);
  if (a.hardCC && !b.hardCC) base.push([1, `Você tem controle de grupo e ele não.`]);
  if (b.burst && a.squishy) base.push([-1, `${opp.name} pode te explodir se errar o posicionamento.`]);
  if (a.burst && b.squishy) base.push([1, `Você consegue eliminar ${opp.name} rápido se ele errar.`]);
  if (b.poke && a.melee) base.push([-1, `${opp.name} desgasta você de longe.`]);
  if (a.poke && b.melee) base.push([1, `Você desgasta ${opp.name} de longe.`]);
  base.forEach(([v, text]) => add(v * laneWeight, text));
  if (b.sustain) reasons.push({ v: 0, text: `${opp.name} se cura: trocas longas e sem pressão favorecem ele.` });

  // Ao vivo: placar, nível e ouro em itens contra o oponente de rota.
  let live = null;
  if (oppLive && self) {
    const kd = (self.kills - self.deaths) - (oppLive.kills - oppLive.deaths);
    const lv = (self.level || 0) - (oppLive.level || 0);
    const worth = itemsWorth(dd, self.items) - itemsWorth(dd, oppLive.items);
    live = { kd, levelDiff: lv, itemWorthDiff: worth, oppDead: !!oppLive.isDead, oppRespawn: Math.round(oppLive.respawnTimer || 0),
      me: { k: self.kills, d: self.deaths, a: self.assists, cs: self.cs }, opp: { k: oppLive.kills, d: oppLive.deaths, a: oppLive.assists, cs: oppLive.cs, level: oppLive.level } };
    if (kd >= 2) add(2, `Você está na frente no placar contra ${opp.name} (${self.kills}/${self.deaths} vs ${oppLive.kills}/${oppLive.deaths}).`);
    if (kd <= -2) add(-2, `Você está atrás no placar contra ${opp.name} (${self.kills}/${self.deaths} vs ${oppLive.kills}/${oppLive.deaths}).`);
    if (lv >= 1) add(1, `Você tem ${lv} nível${lv > 1 ? 'is' : ''} a mais.`);
    if (lv <= -1) add(-1, `${opp.name} tem ${-lv} nível${lv < -1 ? 'is' : ''} a mais.`);
    if (worth >= 700) add(1, 'Você tem mais ouro em itens que ele.');
    if (worth <= -700) add(-1, 'Ele tem mais ouro em itens que você.');
  }

  score = Math.max(-6, Math.min(6, Math.round(score * 10) / 10));
  const stance = score >= 2 ? 'aggressive' : score <= -2 ? 'passive' : 'balanced';
  const st = STANCE[stance];
  const top = [...reasons].filter(r => r.v !== 0).sort((x, y) => Math.abs(y.v) - Math.abs(x.v))[0];
  const headline = stance === 'balanced'
    ? `Rota parelha contra ${opp.name}: os pontos a favor e contra se equilibram. Jogue pela onda e pelo placar.`
    : `${st.short} contra ${opp.name}${top ? `: ${top.text}` : '.'}`;

  // Plano por fase (texto adaptado ao papel e ao estilo).
  const jungle = role === 'JUNGLE', duo = role === 'BOTTOM' || role === 'UTILITY';
  const tips = [];
  if (jungle) {
    if (stance === 'aggressive') {
      tips.push({ when: 'Início', text: `Você leva vantagem contra ${opp.name}: acompanhe o caçador inimigo no minimapa e roube campos quando houver visão ou vantagem de nível.` });
      tips.push({ when: 'Rotas', text: 'Gankar rota que já tem prioridade (onda empurrada) e converter em torre/objetivo. Contra-gank quando ele aparecer.' });
      tips.push({ when: 'Objetivos', text: 'Dispute Dragão e Arauto/Larvas primeiro: sua vantagem vale mais quando vira objetivo.' });
    } else if (stance === 'passive') {
      tips.push({ when: 'Início', text: `${opp.name} é mais forte agora: faça a rota de limpeza segura, evite duelos 1x1 e não invada sem visão.` });
      tips.push({ when: 'Rotas', text: 'Gank só rotas com CC e prioridade. Se o caçador inimigo some do mapa, jogue perto do seu lado.' });
      tips.push({ when: 'Objetivos', text: 'Fique perto do time nos objetivos: sozinho você perde o duelo. Escale com itens e pegue a luta de grupo.' });
    } else {
      tips.push({ when: 'Início', text: `Duelo parelho com ${opp.name}: limpe seu lado, dê visão na entrada da selva e só invada com informação.` });
      tips.push({ when: 'Rotas', text: 'Priorize a rota que tem prioridade; evite gank que depende de adivinhar o caminho dele.' });
      tips.push({ when: 'Objetivos', text: 'Decida o objetivo pela posição do caçador inimigo: onde ele não está, você pega.' });
    }
  } else {
    const who = duo ? 'a dupla inimiga' : opp.name;
    if (stance === 'aggressive') {
      tips.push({ when: 'Níveis 1–3', text: `Pressione ${who}: troque quando suas habilidades estiverem disponíveis e as dele em recarga. O primeiro recuo dele define a rota.` });
      tips.push({ when: 'Ondas', text: 'Empurre 2–3 ondas seguidas para abrir vantagem de nível, prenda-o perto da torre e peça apoio ao caçador (ping).' });
      tips.push({ when: 'Cuidado', text: 'Agressivo não é imprudente: guarde a fuga e recue quando o caçador inimigo sumir do mapa.' });
    } else if (stance === 'passive') {
      tips.push({ when: 'Níveis 1–3', text: `${who === 'a dupla inimiga' ? 'A dupla' : opp.name} é mais forte agora: farme sob a sua torre e recuse trocas longas. Cada morte entrega ritmo e ouro.` });
      tips.push({ when: 'Ondas', text: 'Segure a onda perto da sua torre para ficar longe de ganks. Deixe a onda chegar até você e farme só o que for seguro.' });
      tips.push({ when: 'Escalar', text: 'Chame o caçador e jogue para pegar o primeiro item e o nível 6 vivo. A partida melhora com tempo e farm.' });
    } else {
      tips.push({ when: 'Níveis 1–3', text: `Rota parelha com ${who}: foque em última pancada e só troque quando ele gastar habilidade em lacaio.` });
      tips.push({ when: 'Ondas', text: 'Não empurre sem visão. Deixe a onda vir e recue com ela: quem erra o ritmo da onda perde a rota.' });
      tips.push({ when: 'Nível 6', text: 'Reavalie ao pegar o ultimate: quem tem mais poder de eliminar ganha a pressão.' });
    }
  }

  // Alertas específicos do oponente.
  const watch = [];
  if (b.hardCC) watch.push(`${opp.name} tem controle de grupo: fique fora da linha das habilidades dele e guarde a fuga/Flash.`);
  if (b.burst && a.squishy) watch.push(`${opp.name} tem explosão: não fique com a vida baixa dentro do alcance dele.`);
  if (b.poke && a.melee) watch.push(`${opp.name} faz poke: colete vida só quando a onda estiver a seu favor; não fique sendo alvo fácil.`);
  if (b.sustain) watch.push(`${opp.name} se cura: prefira trocas curtas e compre anti-cura cedo (veja Itens).`);
  if (a.melee && !b.melee && !b.poke) watch.push(`Você é corpo a corpo contra um adversário de alcance: use moitas e a onda para chegar nele.`);
  if (duo && opp2) {
    const c = flagsOf(opp2);
    if (c.hardCC) watch.push(`${opp2.name} (dupla inimiga) tem controle de grupo: cuidado com all-in 2v2 sem visão.`);
    if (c.burst) watch.push(`${opp2.name} (dupla inimiga) tem explosão: respeite o alcance dele junto do aliado.`);
  }
  if (live?.oppDead) watch.push(`${opp.name} está morto${live.oppRespawn ? ` (volta em ~${live.oppRespawn}s)` : ''}: empurre a onda, pegue a torre ou o objetivo.`);
  if (live && live.itemWorthDiff <= -700) watch.push(`${opp.name} está com itens à frente dos seus: respeite o poder dele em luta.`);
  if (time >= 840) watch.push('A fase de rotas terminou: agora o time e os objetivos pesam mais que o duelo individual.');

  return { opponent: { id: Number(opp.key), name: opp.name, position: role || '' }, stance, stanceLabel: st.label, emoji: st.emoji,
    score, headline, reasons: reasons.map(r => ({ v: r.v, text: r.text })), tips, watch, live };
}

// ---------- visão geral da partida ----------
function generalTips(time, role, mapId) {
  if (mapId === 12) return [{ label: 'ARAM', text: 'Fique atrás da linha de frente, desgaste com habilidades sem recuar demais e pegue os pacotes de cura. As lutas decidem a partida: junte-se ao time.' }];
  const phase = time < 600 ? 'Fase de rotas: cuide da onda antes de trocar e recue se o caçador inimigo não aparecer no mapa.'
    : time < 1500 ? 'Meio de jogo: agrupe antes dos objetivos e transforme vantagem em torre ou visão.'
    : 'Fim de jogo: evite andar sozinho, limpe a visão com o time e espere alguém aparecer antes de iniciar Barão ou Dragão Ancião.';
  const roleTip = ({
    TOP: 'No topo, acompanhe o Teleporte e não avance além da visão quando o caçador sumir.',
    JUNGLE: 'Como caçador, transforme prioridade de rota em objetivo; não force luta sem prioridade.',
    MIDDLE: 'No meio, empurre a onda antes de sair da rota e avise o lado para onde o adversário pode ir.',
    BOTTOM: 'Na rota inferior, fique perto do suporte e recue quando perder a visão do rio.',
    UTILITY: 'Como suporte, prepare visão ao redor do próximo objetivo e proteja quem carrega a luta.',
  })[role] || 'Jogue perto da equipe e confira o minimapa antes de avançar.';
  return [{ label: 'FASE', text: phase }, { label: POS_LABEL[role] || 'FUNÇÃO', text: roleTip }];
}

// ---------- plano estatico sem Data Dragon (fallback quando a rede cai) ----------
function buildStaticPlan(champName, role, items = [], enemies = []) {
  const arch = archetypeOf({ name: champName, tags: [], info: {} });
  const spec = BUILDS[arch] || BUILDS.fighter;
  const path = spec.core.slice(0, 6).map(name => ({ id: 0, name, price: 0, owned: false }));
  const alternatives = spec.alt.slice(0, 6).map(name => ({ id: 0, name, price: 0, owned: false }));
  const threat = { label: 'Sem dados', apShare: 0, adShare: 0, healers: [], hardCC: 0, burst: 0, tanks: 0 };
  const boots = { id: 0, name: spec.boots, price: 0, reason: 'Padrão do estilo (offline).', owned: false };
  const situational = [];
  return { archetype: arch, archetypeLabel: spec.label, source: 'offline (sem Data Dragon)', path, alternatives, next: path[0] || null, boots, situational, threat };
}

// Entrada principal usada pelo servidor a cada atualização da partida.
function buildCoach({ dd, self, enemies, targetId = 0, time = 0, mapId = 11 }) {
  if (!dd) {
    return { patch: 'desconhecido', role: String(self.position || '').toUpperCase(), mapId, time,
      self: { id: Number(self.champId || 0), name: String(self.champ || 'Campeão'), archetype: 'fighter', archetypeLabel: 'Lutador' },
      threat: { label: 'Sem dados', ap: 0, ad: 0, healers: [], hardCC: 0, burst: 0, tanks: 0 },
      matchup: null, needsTarget: false,
      build: buildStaticPlan(String(self.champ || ''), String(self.position || ''), self.items || [], enemies),
      general: generalTips(time, String(self.position || ''), mapId),
      enemies: (enemies || []).map(e => ({ id: Number(e.champId || 0), name: String(e.champ || 'Inimigo'), position: e.position || '', target: false })),
    };
  }
  const me = dd.byKey.get(Number(self.champId));
  if (!me) return { patch: dd.version, error: 'Campeão não encontrado no patch.' };
  const role = String(self.position || '').toUpperCase();
  const enemyList = (enemies || []).map(e => ({ ...e, c: dd.byKey.get(Number(e.champId)) })).filter(e => e.c);
  const enemyChamps = enemyList.map(e => e.c);

  const plan = itemPlan({ dd, champ: me, mapId, items: self.items || [], enemies: enemyChamps,
    cacheKey: buildCacheKey({ champId: me.key, mapId, items: self.items || [], enemies: enemyChamps }) });

  let matchup = null, target = null;
  if (mapId !== 12 && enemyList.length) {
    const byRole = role ? enemyList.find(e => String(e.position || '').toUpperCase() === role) : null;
    const manual = targetId ? enemyList.find(e => Number(e.champId) === Number(targetId)) : null;
    target = manual || byRole || null;
    if (target) {
      const partnerRole = role === 'BOTTOM' ? 'UTILITY' : role === 'UTILITY' ? 'BOTTOM' : '';
      const opp2 = partnerRole ? enemyList.find(e => String(e.position || '').toUpperCase() === partnerRole && e !== target)?.c : null;
      matchup = matchupFor({ dd, me, opp: target.c, opp2, role, time, self,
        oppLive: target.live ? { ...target.live, items: target.items } : null });
      matchup.auto = !manual;
    }
  }

  const threat = plan.threat || { label: 'Sem dados', apShare: 0, adShare: 0, healers: [], hardCC: 0, burst: 0, tanks: 0 };
  return {
    patch: dd.version, role, mapId, time,
    self: { id: Number(me.key), name: me.name, archetype: plan.archetype, archetypeLabel: plan.archetypeLabel },
    threat: { label: threat.label, ap: Math.round(threat.apShare * 100), ad: Math.round(threat.adShare * 100),
      healers: threat.healers, hardCC: threat.hardCC, burst: threat.burst, tanks: threat.tanks },
    matchup,
    needsTarget: mapId !== 12 && !matchup && enemyList.length > 0,
    build: { source: plan.source, path: plan.path, alternatives: plan.alternatives, next: plan.next, boots: plan.boots, situational: plan.situational },
    general: generalTips(time, role, mapId),
    enemies: enemyList.map(e => ({ id: Number(e.champId), name: e.c.name, position: e.position || '', target: !!(target && target === e) })),
  };
}

module.exports = { buildCoach, itemPlan, archetypeOf, threatOf, matchupFor, clean, TRAITS, BUILDS,
  buildCacheKey, getBuildCache, setBuildCache, buildStaticPlan };
