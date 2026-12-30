
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
// C = circunferência do anel de ready check (r=104 no index.html → 2π·104 ≈ 653.5;
// o mesmo valor aparece em styles.css no stroke-dasharray de #readyRing).
const C = 653.5, WINDOW = 8;

// Imagens quebradas saem da página: um listener global em captura cobre todos os
// <img>. Nenhum handler inline no markup, exigência da CSP (script-src 'self').
document.addEventListener('error', e => {
  if (e.target instanceof HTMLImageElement) e.target.remove();
}, true);

function applyTheme(theme, persist = false) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  const dark = next === 'dark';
  $('#themeToggle').setAttribute('aria-label', dark ? 'Tema escuro' : 'Tema claro');
  $('#themeToggle').setAttribute('title', dark ? 'Ativar modo claro' : 'Ativar modo escuro');
  $('#themeToggle').setAttribute('aria-pressed', String(dark));
  $('#themeColorMeta').content = dark ? '#000000' : '#f4f7fc';
  if (persist) {
    try { localStorage.setItem('atalaia-theme', next); } catch {}
  }
}
applyTheme(document.documentElement.dataset.theme);
$('#themeToggle').onclick = () => applyTheme(
  document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark',
  true,
);

const initialParams = new URLSearchParams(location.search);
const requestedLanguage = initialParams.get('lang');
if (requestedLanguage === 'en' || requestedLanguage === 'pt-BR') {
  // Escolha explícita pela URL: marca como manual para o sync() do i18n.js não sobrescrever.
  try {
    localStorage.setItem('atalaia-language', requestedLanguage);
    localStorage.setItem('atalaia-language-manual', '1');
  } catch {}
}
let token = initialParams.get('t');
// Só aceitamos token hexadecimal (128 bits) vindo da URL; o resto cai no token salvo.
if (token && !/^[0-9a-f]{16,}$/i.test(token)) token = null;
try { if (token) localStorage.setItem('atalaia', token); else token = localStorage.getItem('atalaia'); } catch {}
if (token) history.replaceState(null, '', '/');
// Preferencia: cookie HttpOnly (definido pelo servidor em /). Se o cookie estiver valido,
// nao precisamos colocar o token na URL de nenhuma requisicao.
let tq = '';
let cookieValid = false;
async function checkCookie() {
  try {
    const r = await fetch('/session', { cache: 'no-store', credentials: 'include' });
    cookieValid = r.ok;
    if (!cookieValid && token) tq = `t=${encodeURIComponent(token)}`;
  } catch { if (token) tq = `t=${encodeURIComponent(token)}`; }
}
checkCookie();

const VIEWS = {
  offline:  ['Aguardando', 'Client fechado', 'Conectado ao PC, mas o League of Legends está fechado. Abra o client e faça login.'],
  idle:     ['Sem pareamento', '', 'Escolha o modo de jogo e clique em Encontrar Partida.'],
  queue:    ['0:00', 'Procurando partida', 'Você pode largar o PC. O Atalaia avisará quando a partida aparecer.'],
  ready:    ['Aceitar', 'Partida encontrada', 'Toque em Aceitar Partida agora!'],
  accepted: ['Aceito', 'Aguardando jogadores', 'Partida aceita. Aguardando os outros invocadores.'],
  select:   ['Seleção', 'Preparando draft', 'Carregando os dados da seleção de campeões…'],
  loading:  ['Carregando', 'Tela de loading', 'A partida está carregando.'],
  game:     ['Em jogo', 'Partida ao vivo', 'Boa partida!'],
  pick:     ['', '', ''],
  pair:     ['Sem pareamento', '', 'Escaneie o QR code exibido no PC.'],
};

function viewOf(s) {
  if (!s?.client) return 'offline';
  if (s.phase === 'Matchmaking') return 'queue';
  if (s.phase === 'ReadyCheck') return s.ready?.response === 'Accepted' ? 'accepted' : 'ready';
  if (s.phase === 'ChampSelect' && s.select) return 'pick';
  if (s.phase === 'ChampSelect') return 'select';
  if (['GameStart', 'InProgress', 'Reconnect'].includes(s.phase)) return s.game && s.game.loaded ? 'game' : 'loading';
  return 'idle';
}

let view = '', raf = 0, t0 = 0, last = null, currentTab = 'live', readyReturnFocus = null;
let clientOverviewBusy = false, lastClientOverviewAt = 0, clientOwnedCollection = [], ownedCollectionDirty = false;
let overviewOnline = true;
const fmt = n => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = t => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function switchTab(tab) {
  currentTab = tab;
  $('#liveScreen').hidden = tab !== 'live';
  $('#profileScreen').hidden = tab !== 'profile';
  $('#collectionScreen').hidden = tab !== 'collection';
  $('#socialScreen').hidden = tab !== 'social';
  // Motion sutil na tela recém-aberta (estilo do site docs/); desligado pelo
  // bloco global de prefers-reduced-motion do styles.css.
  const active = $(`#${tab}Screen`);
  if (active) { active.classList.remove('screen-in'); void active.offsetWidth; active.classList.add('screen-in'); }
  $$('.nav-tab').forEach(b => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (tab !== 'live') refreshClientOverview();
  if (tab === 'collection' && ownedCollectionDirty) {
    ownedCollectionDirty = false;
    renderOwnedChampions($('#champCollectionSearch').value);
  }
}
$$('.nav-tab').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
$('#topProfileBtn').onclick = () => switchTab('profile');

// Abas do Social (Saguão / Amigos) — estilo Riot Mobile com sublinhado.
// Teclado: setas/Home/End alternam as abas (roving tabindex — sem isso a aba
// inativa, com tabindex=-1, ficaria inalcançável por Tab; WCAG 2.1.1).
const socialTabs = $$('.tabs .tab');
function activateSocialTab(tab) {
  socialTabs.forEach(t => {
    const on = t === tab;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
  });
  $$('.social-pane').forEach(pane => { pane.hidden = pane.dataset.pane !== tab.dataset.social; });
}
socialTabs.forEach((tab, i) => {
  tab.onclick = () => activateSocialTab(tab);
  tab.onkeydown = e => {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const last = socialTabs.length - 1;
    const j = e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : e.key === 'ArrowRight' ? (i === last ? 0 : i + 1)
      : i === 0 ? last : i - 1;
    activateSocialTab(socialTabs[j]);
    socialTabs[j].focus();
  };
});

// Mensagem de status transitória: some sozinha após alguns segundos e devolve o
// texto da view atual. Sem isso o feedback do CTA (busca iniciada/erro) ficava
// invisível ou era engolido pelo próximo push do SSE.
let msgTimer = 0;
function flashMsg(text, error = false) {
  const el = $('#msg');
  clearTimeout(msgTimer);
  el.textContent = text;
  el.classList.toggle('message-error', error);
  el.classList.toggle('message-ok', !error);
  msgTimer = setTimeout(() => {
    if (el.textContent !== text) return;
    el.classList.remove('message-error', 'message-ok');
    el.textContent = (VIEWS[view] || VIEWS.offline)[2];
  }, error ? 6000 : 4000);
}

function show(v, s) {
  const [big, sub, msg] = VIEWS[v] || VIEWS.offline;
  if (v !== view) {
    const prev = view; view = v;
    const previousReady = prev === 'ready' || prev === 'accepted';
    const nextReady = v === 'ready' || v === 'accepted';
    if (v === 'ready' && !previousReady) readyReturnFocus = document.activeElement;
    if (previousReady && !nextReady) {
      if (readyReturnFocus?.isConnected && readyReturnFocus.getClientRects().length) readyReturnFocus.focus();
      readyReturnFocus = null;
    }
    if (prev === 'pick') { prevChamp = {}; lastSel = ''; lastTurn = null; curTurn = null; closeSheet(); }
    document.body.dataset.view = v;
    if (['ready','pick','loading','game'].includes(v) && currentTab !== 'live') switchTab('live');
    document.body.classList.remove('urgent');
    clearTimeout(msgTimer);
    $('#msg').classList.remove('message-error', 'message-ok');
    $('#orb').disabled = v !== 'ready';
    $('#big').textContent = big; $('#sub').textContent = sub; $('#msg').textContent = msg;
    cancelAnimationFrame(raf);
    if (v === 'ready') {
      $('#readyHint').textContent = 'Toque para aceitar';
      $('#orb').setAttribute('aria-label', 'Aceitar partida');
      $('#orb').focus();
      t0 = performance.now(); alertUser(); tick();
    }
    if (v === 'accepted') {
      $('#readyTime').textContent = '✓';
      $('#readyHint').textContent = 'Partida aceita';
      $('#orb').setAttribute('aria-label', 'Partida aceita');
      $('#orb').disabled = true;
    }
    if (prev === 'ready') document.title = 'Atalaia · Client Companion';
    if (v === 'loading') { navigator.vibrate?.(200); beep(0, 520); }
    if (v === 'game') { navigator.vibrate?.([400, 150, 400]); beep(0, 740); beep(.25, 960); }
  }
  if (v === 'pick' && s.select) renderPick(s.select);
  if (v === 'game' && s.game) renderGame(s.game);
  if (v === 'loading' && s.game) renderLoading(s.game.teams);
  if (v === 'queue') {
    $('#queueAction').textContent = 'Cancelar Busca';
    if (s.queue) {
      $('#big').textContent = fmt(s.queue.elapsed);
      $('#sub').textContent = s.queue.estimated ? `Estimado ${fmt(s.queue.estimated)}` : 'Na fila…';
    }
  } else {
    $('#queueAction').textContent = 'Encontrar Partida';
  }
  syncQueueControls();
}

function tick() {
  const left = Math.max(0, WINDOW - (performance.now() - t0) / 1000);
  $('#readyRing').style.strokeDashoffset = C * (1 - left / WINDOW);
  $('#readyTime').textContent = left > 0 ? `${Math.ceil(left)}s` : '0s';
  document.body.classList.toggle('urgent', left < 3);
  if (view === 'ready' && left > 0) raf = requestAnimationFrame(tick);
}

// ---------- Alertas ----------
let ac, wake;
async function arm() {
  try { ac = ac || new AudioContext(); await ac.resume(); } catch {}
  try { wake = await navigator.wakeLock.request('screen'); } catch {}
  $('#arm').classList.add('done');
}
$('#arm').onclick = arm;
document.addEventListener('visibilitychange', () => { if (!document.hidden && ac) arm(); });
function beep(at, f) {
  if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.frequency.value = f; o.connect(g); g.connect(ac.destination);
  g.gain.setValueAtTime(.0001, ac.currentTime + at);
  g.gain.exponentialRampToValueAtTime(.35, ac.currentTime + at + .02);
  g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + at + .22);
  o.start(ac.currentTime + at); o.stop(ac.currentTime + at + .25);
}
function alertUser() {
  navigator.vibrate?.([300, 120, 300, 120, 600]);
  [0, .3, .6].forEach((t, i) => beep(t, 660 + i * 220));
  document.title = 'PARTIDA ENCONTRADA · Atalaia';
}

// ---------- Champ Select (Bans + Picks + Lock-in) ----------
// Tabela única de rotas: ROLE_PT usa o formato do LCU (TOP/MIDDLE…) e POS o
// formato minúsculo do payload de loading — derivar uma da outra evita drift.
const ROLE_PT = { TOP: 'Topo', JUNGLE: 'Selva', MIDDLE: 'Meio', BOTTOM: 'Atirador', UTILITY: 'Suporte' };
const POS = Object.fromEntries(Object.entries(ROLE_PT).map(([k, v]) => [k.toLowerCase(), v]));
let prevChamp = {}, lastSel = '';
const img = c => `<span>${esc((c.name || '?')[0])}</span><img src="/champ/${c.id}.png?${tq}" alt="" >`;

function slot(p, side, key) {
  const id = p.champ ? p.champ.id : 0; prevChamp[key] = id;
  const nm = p.champ ? esc(p.champ.name || 'Campeão') : p.active ? 'Escolhendo…' : 'Aguardando';
  const sm = p.me ? 'Você' : POS[p.pos] || (p.locked ? 'Confirmado' : '');
  return `<li class="slot ${side} ${p.locked && p.champ ? 'locked' : ''} ${p.active ? 'active' : ''} ${p.me ? 'me' : ''}">
    <div class="ico ${p.champ ? '' : 'empty'}">${p.champ ? img(p.champ) : ''}</div>
    <div class="nm"><span>${nm}</span><small>${sm}</small></div></li>`;
}
const ban = c => `<span class="ban-slot ${c ? 'on' : ''}" ${c ? `title="Banido: ${esc(c.name || '')}"` : ''}>${c ? `<img src="/champ/${c.id}.png?${tq}" alt="" >` : ''}</span>`;

let catalog = [], catalogError = '', chosen = 0, chosenSkin = null, championSkins = [], runeRecommendations = [], runeLoading = false, pickGuide = null, lastGridSig = '';
let sheetOpen = false, lastTurn = null, curTurn = null, choices = [], query = '', classFilter = '';
let selectionBusy = false, selectionSeq = 0;
const nameOf = id => (catalog.find(c => c.id === id) || {}).name || 'Campeão';

async function loadCatalog(force = false) {
  if (catalog.length && !force) return true;
  catalogError = '';
  let r;
  try {
    r = await fetchWithRetry(`/champions?${tq}`, { cache: 'no-store' });
  } catch {
    catalogError = 'Sem conexão com o computador para carregar os campeões.';
    return false;
  }
  if (!r.ok) {
    catalogError = r.status === 403 ? 'Link expirado. Reabra a Atalaia pelo QR code do computador.' : `Não foi possível carregar o catálogo (${r.status}).`;
    return false;
  }
  let data;
  try {
    data = await r.json();
  } catch {
    catalogError = 'O computador enviou uma resposta inválida para o catálogo.';
    return false;
  }
  if (Array.isArray(data) && data.length) {
    catalog = data;
    return true;
  }
  catalogError = 'O computador não retornou campeões. Verifique se o League está aberto e tente novamente.';
  return false;
}

function renderPick(sel) {
  $('#seltimer').textContent = `${sel.timeLeft}s`;
  $('#shtime').textContent = `${sel.timeLeft}s`;
  document.body.classList.toggle('urgent', sel.timeLeft <= 5 && sel.timeLeft > 0);
  const key = JSON.stringify({ ...sel, timeLeft: 0 });
  if (key === lastSel) return;
  lastSel = key;

  $('#selphase').textContent = sel.phase;
  const bansMine = Array.isArray(sel.bansMine) ? sel.bansMine : [];
  const bansTheirs = Array.isArray(sel.bansTheirs) ? sel.bansTheirs : [];
  $('#bansA').innerHTML = bansMine.map(ban).join('');
  $('#bansB').innerHTML = bansTheirs.map(ban).join('');
  $('#teamA').innerHTML = sel.mine.map((p, i) => slot(p, 'ally', 'a' + i)).join('');
  $('#teamB').innerHTML = sel.theirs.map((p, i) => slot(p, 'enemy', 'b' + i)).join('');

  curTurn = sel.turn || null;
  choices = Array.isArray(sel.choices) ? sel.choices : [];
  if (curTurn && curTurn !== lastTurn) {
    lastTurn = curTurn;
    navigator.vibrate?.([200, 100, 200]); beep(0, 880);
    openSheet();
  } else if (!curTurn && lastTurn) {
    lastTurn = null;
    closeSheet();
  } else {
    if (!catalog.length) loadCatalog().then(() => renderGrid());
    else renderGrid();
  }
  $('#pickbtn').hidden = !curTurn || sheetOpen;
  if (curTurn) $('#pickbtn').textContent = curTurn === 'ban' ? 'Banir Campeão' : 'Escolher Campeão';
}

function renderGrid() {
  const grid = $('#grid'), st = grid.scrollTop, q = norm(query);
  // Reconstruir ~170 botões só quando algo relevante muda: o SSE dispara a cada
  // hover/lock/ban dos outros e re-renderizar todo tick deixa o draft lento no celular.
  const gridSig = JSON.stringify([choices, classFilter, query, catalog.length, catalogError]);
  if (gridSig === lastGridSig && grid.childElementCount) return;
  lastGridSig = gridSig;
  if (!catalog.length) {
    grid.innerHTML = `<p class="none">${esc(catalogError || 'Não foi possível carregar os campeões.')}</p><button id="retrychamp" type="button">Tentar novamente</button>`;
    return;
  }

  // O LCU normalmente retorna IDs numéricos, mas alguns builds/clientes podem
  // serializá-los como texto ou objetos. Normalize antes de comparar para que
  // o filtro de campeões permitidos funcione também no navegador do celular.
  const allowedIds = new Set((Array.isArray(choices) ? choices : []).map(value => {
    if (value && typeof value === 'object') value = value.championId ?? value.id ?? value.key;
    return Number(value);
  }).filter(id => Number.isFinite(id) && id > 0));

  const matches = c => {
    const matchTag = !classFilter || (Array.isArray(c.tags) && c.tags.includes(classFilter));
    return matchTag && norm(c.name).includes(q);
  };
  let list = catalog.filter(c => (!allowedIds.size || allowedIds.has(Number(c.id))) && matches(c));

  // Se a lista de permitidos vier incompatível com o catálogo (diferença de
  // formato/versão do client), não deixa o seletor parecer vazio no mobile.
  // A validação final continua sendo feita pelo próprio League ao confirmar.
  if (!list.length && !q && !classFilter && allowedIds.size) list = catalog.filter(matches);

  grid.innerHTML = list.map(c => `<button type="button" class="cp ${Number(c.id) === Number(chosen) ? 'on' : ''}" data-id="${c.id}">
    <span class="ci"><i>${esc(c.name[0])}</i><img src="/champ/${c.id}.png?${tq}" alt="" loading="lazy" ></span>
    <small>${esc(c.name)}</small></button>`).join('') || '<p class="none">Nenhum campeão encontrado com esse filtro.</p>';
  grid.scrollTop = st;

  const extras = $('#extras');
  if (chosen && curTurn === 'pick') {
    extras.hidden = false;
    const pickItems = pickGuide?.core || [];
    const skinsOpts = championSkins.filter(s => s.ownership?.owned).map(s => `<option value="${s.id}" ${String(chosenSkin) === String(s.id) ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
    const runeHtml = runeLoading ? '<p style="color:var(--dim)">Buscando runas sugeridas…</p>'
      : runeRecommendations.length ? runeRecommendations.map((page, i) => `
        <div class="rune-option">
          <div><strong>${esc(page.name)}</strong><p>${esc(page.primaryStyleName)} / ${esc(page.subStyleName)}${page.keystoneName ? ` · ${esc(page.keystoneName)}` : ''}</p></div>
          <button type="button" class="rune-use" data-index="${i}">Usar no LoL</button>
        </div>`).join('')
      : '<p style="color:var(--dim)">Sem runas sugeridas pelo client para esta rota.</p>';

    extras.innerHTML = `
      <div class="extras-top">
        <label>Skin: <select id="skinselect"><option value="">Padrão</option>${skinsOpts}</select></label>
        <span style="color:var(--dim);font-size:11px">${pickGuide?.patch ? `Patch ${esc(pickGuide.patch)}` : ''}</span>
      </div>
      ${pickItems.length ? `<div><div class="rune-heading"><b>Itens recomendados</b><small>Core</small></div><div class="item-options">${pickItems.map(i => `<span class="item-option"><img src="/item/${i.id}.png?${tq}" alt="" >${esc(i.name)}</span>`).join('')}</div></div>` : ''}
      <div><div class="rune-heading"><b>Runas do LoL</b><small>1 clique</small></div>${runeHtml}</div>`;
  } else {
    extras.hidden = true; extras.textContent = '';
  }
}

function setConfirm() {
  const b = $('#confirm');
  if (!curTurn) {
    b.disabled = true;
    b.textContent = 'Aguarde sua vez…';
    return;
  }
  b.disabled = !chosen || selectionBusy;
  b.textContent = selectionBusy ? 'Confirmando…' : chosen
    ? `${curTurn === 'ban' ? 'Confirmar Ban' : 'Confirmar Pick'} · ${nameOf(chosen)}`
    : curTurn === 'ban' ? 'Escolha quem banir' : 'Escolha seu campeão';
}

async function openSheet() {
  selectionSeq++; selectionBusy = false;
  sheetOpen = true; chosen = 0; chosenSkin = null; championSkins = []; runeRecommendations = []; runeLoading = false; pickGuide = null;
  query = ''; $('#search').value = ''; sheetMsg('');
  $('#sheet').dataset.mode = curTurn || 'pick';
  $('#shtitle').textContent = curTurn === 'ban' ? 'Sua vez de banir' : curTurn === 'pick' ? 'Sua vez de escolher' : 'Catálogo de Campeões';
  $('#sheet').classList.add('open'); $('#pickbtn').hidden = true; setConfirm();
  $('#grid').innerHTML = '<p class="none" role="status">Carregando campeões…</p>';
  $('#search').focus();
  await loadCatalog();
  if (sheetOpen) renderGrid();
}
function closeSheet() {
  selectionSeq++; selectionBusy = false; sheetOpen = false;
  $('#sheet').classList.remove('open');
  $('#pickbtn').hidden = !curTurn;
  if (!$('#pickbtn').hidden) $('#pickbtn').focus();
}

async function sendSelect(body) {
  try {
    const r = await fetch(`/select?${tq}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return j.ok ? null : j.error || 'Não foi possível confirmar.';
  } catch { return 'Sem conexão com o PC.'; }
}

// Status do sheet de draft via classes (is-success/is-error) em vez de style.color
// inline: o CSS fica dono da cor e o estado não vaza para a próxima mensagem.
function sheetMsg(text, ok = false) {
  const el = $('#sheetmsg');
  el.textContent = text;
  el.classList.toggle('is-success', Boolean(text) && ok);
  el.classList.toggle('is-error', Boolean(text) && !ok);
}

$$('#classFilters .rf-btn').forEach(btn => btn.onclick = () => {
  classFilter = btn.dataset.tag || '';
  $$('#classFilters .rf-btn').forEach(b => b.classList.toggle('active', b === btn));
  renderGrid();
});

$('#grid').onclick = async e => {
  if (e.target.closest('#retrychamp')) {
    const retry = $('#retrychamp'); retry.disabled = true; retry.textContent = 'Carregando…';
    $('#grid').innerHTML = '<p class="none" role="status">Carregando campeões…</p>';
    await loadCatalog(true);
    renderGrid();
    if (!catalog.length) sheetMsg(catalogError);
    return;
  }
  const b = e.target.closest('.cp'); if (!b) return;
  chosen = +b.dataset.id;
  const seq = ++selectionSeq;
  selectionBusy = false;
  chosenSkin = null; championSkins = []; runeRecommendations = []; pickGuide = null;
  runeLoading = curTurn === 'pick';
  $$('.cp').forEach(x => x.classList.toggle('on', +x.dataset.id === chosen));
  setConfirm(); sheetMsg('');

  if (curTurn) {
    // Envia hover ao vivo para o client do LoL para seus aliados verem sua intenção
    sendSelect({ championId: chosen, lock: false, mode: curTurn }).then(err => {
      if (err && seq === selectionSeq) sheetMsg(err);
    });
  }

  if (curTurn === 'pick') {
    const id = chosen;
    renderGrid();
    try {
      const role = last?.select?.mine?.find(p => p.me)?.pos || '';
      const enemyIds = (last?.select?.theirs || []).map(p => p.champ?.id).filter(Boolean).join(',');
      const params = new URLSearchParams({ ...(tq ? { t: token } : {}), role, enemies: enemyIds });
      const [skinsRes, runesRes, guideRes] = await Promise.all([
        fetchWithRetry(`/champion-skins/${id}?${tq}`),
        fetchWithRetry(`/rune-recommendations/${id}?${tq}`, { cache: 'no-store' }),
        fetchWithRetry(`/game-guide/${id}?${params}`, { cache: 'no-store' }),
      ]);
      championSkins = skinsRes.ok ? await skinsRes.json() : [];
      const runeData = runesRes.ok ? await runesRes.json() : [];
      runeRecommendations = Array.isArray(runeData) ? runeData : [];
      pickGuide = guideRes.ok ? await guideRes.json() : null;
    } catch { runeRecommendations = []; pickGuide = null; }
    if (seq !== selectionSeq || id !== chosen) return;
    runeLoading = false;
    renderGrid();
  }
};

$('#extras').onchange = async e => {
  if (e.target.id !== 'skinselect') return;
  const seq = ++selectionSeq;
  chosenSkin = e.target.value || null;
  const err = await sendSelect({ championId: chosen, lock: false, mode: curTurn, skinId: chosenSkin });
  if (err && seq === selectionSeq) $('#sheetmsg').textContent = err;
};

$('#extras').onclick = async e => {
  const button = e.target.closest('.rune-use'); if (!button) return;
  const page = runeRecommendations[Number(button.dataset.index)]; if (!page) return;
  button.disabled = true; button.textContent = 'Aplicando…'; sheetMsg('');
  try {
    const r = await fetch(`/runes/apply?${tq}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(page) });
    const res = await r.json().catch(() => ({}));
    if (!r.ok || !res.ok) throw new Error(res.error || 'Erro ao aplicar runas.');
    button.textContent = 'Aplicadas ✓';
    sheetMsg('Página de runas aplicada no LoL!', true);
  } catch (err) {
    button.disabled = false; button.textContent = 'Usar no LoL';
    sheetMsg(err.message || 'Sem conexão com o PC.');
  }
};

$('#confirm').onclick = async () => {
  if (!chosen || selectionBusy || !curTurn) return;
  const seq = ++selectionSeq;
  selectionBusy = true; setConfirm();
  sheetMsg('');
  const err = await sendSelect({ championId: chosen, lock: true, mode: curTurn, skinId: chosenSkin });
  if (seq !== selectionSeq) return;
  selectionBusy = false;
  if (err) { sheetMsg(err); setConfirm(); }
  else closeSheet();
};

// Debounce: reconstruir a grade a cada tecla é caro (~170 nós) no meio do draft.
let searchDebounce = 0;
$('#search').oninput = e => { query = e.target.value; clearTimeout(searchDebounce); searchDebounce = setTimeout(renderGrid, 150); };
$('#shclose').onclick = closeSheet;
$('#pickbtn').onclick = openSheet;

// ---------- Loading & In-Game ----------
function renderLoading(teams) {
  const ph = Array.from({ length: 5 }, () => ({ champ: null }));
  const render = (players, side) => (players?.length ? players : ph).map(p => {
    const c = p.champ, title = c ? esc(c.name || 'Campeão') : 'Aguardando…';
    const pos = POS[p.pos] || (p.me ? 'Você' : '');
    const skin = c ? Math.max(0, (p.skinId || 0) % 1000) : 0;
    return `<li class="loadplayer ${side}">${c ? `<img src="/champ-splash/${c.id}/${skin}.jpg?${tq}" alt="" >` : ''}<span class="loadname">${title}<small class="loadrole">${pos || '&nbsp;'}</small></span></li>`;
  }).join('');
  $('#loadA').innerHTML = render(teams?.mine, 'ally');
  $('#loadB').innerHTML = render(teams?.theirs, 'enemy');
}

let lastCoachSig = '';
const itemChip = i => `<span class="item-option ${i.owned ? 'owned' : ''}" title="${esc(i.reason || i.name)}"><img src="/item/${i.id}.png?${tq}" alt="" >${esc(i.name)}${i.owned ? ' ✓' : ''}</span>`;
const infoCard = (label, title, text) => `<article class="suggestion-card"><span class="rec-label">${esc(label)}</span><h3>${esc(title)}</h3><p style="font-size:12px;color:var(--dim);margin-top:4px;line-height:1.45">${esc(text)}</p></article>`;

function coachHtml(c) {
  const out = [], m = c.matchup, b = c.build || {};
  const personal = c.personal;
  if (personal?.status === 'loading') {
    out.push(infoCard('RIOT MATCH-V5', 'Buscando seu histórico', 'As recomendações táticas continuam disponíveis enquanto seus jogos recentes são carregados.'));
  } else if (personal?.status === 'identity-error' || personal?.status === 'error') {
    out.push(infoCard('RIOT MATCH-V5', 'Histórico indisponível', `${personal.message} As heurísticas do Atalaia continuam ativas.`));
  } else if (personal?.status === 'ready' || personal?.status === 'stale') {
    if (!personal.sample) {
      out.push(infoCard('RIOT MATCH-V5', 'Sem amostra pessoal', 'Não encontrei partidas ranqueadas recentes deste campeão e função. O guia segue usando as heurísticas do Atalaia.'));
    } else {
      const winRate = Math.round(personal.winRate * 100);
      const headToHead = personal.matchup?.sample
        ? `<p class="coach-sub">Contra ${esc(m?.opponent?.name || 'o foco atual')}: ${personal.matchup.wins}/${personal.matchup.sample} vitórias (${Math.round(personal.matchup.winRate * 100)}%).</p>`
        : personal.matchup ? '<p class="coach-sub">Sem partidas recentes contra o campeão em foco.</p>' : '';
      const items = (personal.winItems || []).map(item => ({ ...item, reason: `${item.winsWith} vitória(s); ${Math.round(item.frequency * 100)}% das suas vitórias nessa amostra.` }));
      out.push(`<article class="coach-card">
        <span class="rec-label">RIOT MATCH-V5 · HISTÓRICO PRÓPRIO</span>
        <h3>${personal.wins}/${personal.sample} vitórias · ${winRate}%</h3>
        <p class="coach-sub">Com este campeão e função nas suas partidas ranqueadas recentes. É uma amostra pessoal, não uma taxa geral do meta.</p>
        ${headToHead}
        ${items.length ? `<p class="coach-sub">Itens finais mais frequentes nas vitórias (não indicam ordem de compra)</p><div class="item-options">${items.map(itemChip).join('')}</div>` : ''}
        ${personal.warning ? `<p class="coach-note">Atualização falhou (${esc(personal.warning)}); exibindo o último histórico carregado.</p>` : ''}
      </article>`);
    }
  }
  if (m) {
    const pct = Math.round((Math.max(-6, Math.min(6, m.score)) + 6) / 12 * 100);
    const live = m.live ? `<p class="coach-live">Você ${m.live.me.k}/${m.live.me.d}/${m.live.me.a} · ${m.live.me.cs} CS | ${esc(m.opponent.name)} ${m.live.opp.k}/${m.live.opp.d}/${m.live.opp.a} · nv ${m.live.opp.level}</p>` : '';
    out.push(`<article class="coach-card stance ${m.stance}">
      <div class="stance-head"><span class="stance-emoji">${m.emoji}</span><div><span class="rec-label">MATCHUP · ${esc(ROLE_PT[c.role] || 'Rota')}</span><h3>${esc(m.stanceLabel)} <small>vs ${esc(m.opponent.name)}</small></h3></div></div>
      <div class="meter"><i style="left:${pct}%"></i></div>
      <div class="meter-legend"><span>Passivo</span><span>Equilibrado</span><span>Agressivo</span></div>
      <p class="coach-headline">${esc(m.headline)}</p>${live}
      <ul class="coach-tips">${m.tips.map(t => `<li><b>${esc(t.when)}</b>${esc(t.text)}</li>`).join('')}</ul>
      ${m.watch.length ? `<ul class="coach-watch">${m.watch.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
      <details class="coach-why"><summary>Por que ${esc(m.stanceLabel.toLowerCase())}?</summary><ul>${m.reasons.map(r => `<li class="${r.v > 0 ? 'pos' : r.v < 0 ? 'neg' : ''}">${r.v > 0 ? '+' : r.v < 0 ? '−' : '•'} ${esc(r.text)}</li>`).join('')}</ul></details>
    </article>`);
  } else if (c.needsTarget) {
    out.push(infoCard('MATCHUP', 'Escolha seu oponente', 'Toque no campeão inimigo abaixo para montar o plano de rota.'));
  }
  if (b.next || b.path?.length) {
    const nb = b.next;
    out.push(`<article class="coach-card"><span class="rec-label">BUILD · ${esc(c.self?.archetypeLabel || '')}</span>
      ${nb ? `<h3>Próxima compra: ${esc(nb.name)}</h3><p id="nextBuy" class="next-buy" data-cost="${nb.cost}"></p>` : '<h3>Build principal completa</h3>'}
      <div class="item-options">${(b.path || []).map(itemChip).join('')}</div>
      ${b.boots ? `<p class="coach-sub">Botas</p><div class="item-options">${itemChip(b.boots)}</div><p class="coach-note">${esc(b.boots.reason)}</p>` : ''}
      ${b.situational?.length ? `<p class="coach-sub">Situacionais</p><ul class="coach-sit">${b.situational.map(i => `<li>${itemChip(i)}<span>${esc(i.reason)}</span></li>`).join('')}</ul>` : ''}
    </article>`);
  }
  if (c.threat && c.threat.label !== 'Sem dados') {
    const bits = [`${c.threat.label} (${c.threat.ap}% AP / ${c.threat.ad}% AD)`];
    if (c.threat.hardCC) bits.push(`${c.threat.hardCC} CC pesado`);
    if (c.threat.burst) bits.push(`${c.threat.burst} explosão`);
    out.push(infoCard('TIME INIMIGO', 'Ameaças', bits.join(' · ')));
  }
  (c.general || []).forEach(g => out.push(infoCard(g.label, g.label === 'FASE' ? 'Momento' : 'Função', g.text)));
  return out.join('');
}

function renderGame(game) {
  const self = game.self || {}, champ = self.champ, enemies = game.enemies || [];
  $('#gamechamp').textContent = champ?.name || 'Campeão';
  $('#gameclock').textContent = fmt(game.time || 0);
  $('#gamelevel').textContent = String(self.level || '—');
  const gold = Math.floor(self.gold || 0);
  $('#gold').textContent = gold.toLocaleString(window.atalaiaLang || 'pt-BR');
  const splash = $('#gamesplash');
  const splashUrl = champ?.id ? `/champ-splash/${champ.id}/${Math.max(0, Number(self.skinId) || 0)}.jpg?${tq}` : '';
  if (splash.dataset.url !== splashUrl) { splash.dataset.url = splashUrl; if (splashUrl) splash.src = splashUrl; }
  const invHtml = self.items?.length ? self.items.map(i => `<span class="itemcard" title="${esc(i.name || '')}"><img src="/item/${i.id}.png?${tq}" alt="" >${i.count > 1 ? `<small>${i.count}</small>` : ''}</span>`).join('') : '<span style="font-size:11px;color:var(--dim)">Sem itens ainda</span>';
  if (invHtml !== renderGame.lastInv) { renderGame.lastInv = invHtml; $('#inventory').innerHTML = invHtml; }
  const coachEnemies = game.coach?.enemies || [];
  const eHtml = enemies.map(e => {
    const en = e.champ, isT = coachEnemies.some(x => x.id === Number(en?.id) && x.target);
    return `<button type="button" class="enemy-chip ${isT ? 'target' : ''}" data-id="${en?.id || 0}">${en?.id ? `<img src="/champ/${en.id}.png?${tq}" alt="" >` : ''}${esc(en?.name || 'Inimigo')}</button>`;
  }).join('');
  if (eHtml !== renderGame.lastE) { renderGame.lastE = eHtml; $('#enemies').innerHTML = eHtml; }

  const c = game.coach, box = $('#advice');
  if (!c || c.loading || c.offline || c.error) {
    $('#patchChip').textContent = c?.offline ? 'OFFLINE' : 'CARREGANDO';
    $('#suggestIntro').textContent = c?.error || 'Analisando composição e patch…';
    box.innerHTML = '';
    lastCoachSig = '';
    return;
  }
  $('#patchChip').textContent = `PATCH ${c.patch}`;
  $('#suggestIntro').textContent = `${ROLE_PT[c.role] || 'Partida'} · ${c.self?.archetypeLabel || ''}`;
  const sig = JSON.stringify({ ...c, time: 0 });
  if (sig !== lastCoachSig) { lastCoachSig = sig; box.innerHTML = coachHtml(c); }
  const nb = $('#nextBuy');
  if (nb) {
    const cost = Number(nb.dataset.cost) || 0;
    nb.textContent = cost <= 0 ? 'Componentes completos — finalize na base.' : gold >= cost ? `✓ Ouro suficiente (${cost.toLocaleString(window.atalaiaLang || 'pt-BR')})` : `Faltam ${(cost - gold).toLocaleString(window.atalaiaLang || 'pt-BR')} de ouro`;
    nb.classList.toggle('ready', gold >= cost);
  }
}
$('#enemies').onclick = async e => {
  const chip = e.target.closest('.enemy-chip[data-id]'); if (!chip) return;
  const id = Number(chip.dataset.id) || 0, c = last?.game?.coach;
  const manual = c?.matchup && !c.matchup.auto && chip.classList.contains('target');
  // Feedback otimista: marca/desmarca na hora e só desfaz se o servidor falhar —
  // antes o .catch vazio deixava o clique parecer funcionando mesmo sem conexão.
  const next = !chip.classList.contains('target');
  chip.classList.toggle('target', next);
  try {
    const r = await fetch(`/coach/target?${tq}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ championId: manual ? 0 : id }) });
    if (!r.ok) throw new Error();
  } catch {
    chip.classList.toggle('target', next);
    flashMsg('Não consegui falar com o PC.', true);
  }
};

// ---------- Fila, Rotas e Ready Check ----------
async function act(kind) {
  const prev = last;
  if (kind === 'accept') show('accepted', last || {});
  try {
    const r = await fetch(`/${kind}?${tq}`, { method: 'POST' });
    if (!r.ok) throw 0;
  } catch {
    if (prev) show(viewOf(prev), prev);
    flashMsg('Não consegui falar com o PC.', true);
  }
}
$('#orb').onclick = () => act('accept');
$('#decline').onclick = () => act('decline');

function selectQueueMode(val) {
  const option = Array.from($('#queueMode').options).find(item => item.value === String(val));
  if (!option) val = '420';
  $('#queueMode').value = String(val);
  $$('.mode-card').forEach(c => {
    const active = c.dataset.q === String(val);
    c.classList.toggle('active', active);
    c.setAttribute('aria-pressed', String(active));
  });
  $('#selectedModeName').textContent = $('#queueMode').selectedOptions[0]?.textContent || 'Ranqueada Solo/Duo';
  try { localStorage.setItem('atalaia-queue', String(val)); } catch {}
}
let modeReturnFocus = null;
function openModePicker() {
  modeReturnFocus = document.activeElement;
  const screen = $('#modeScreen');
  window.clearTimeout(modeCloseTimer);
  screen.classList.add('entering');
  screen.hidden = false;
  requestAnimationFrame(() => screen.classList.remove('entering'));
  document.body.style.overflow = 'hidden';
  $('#closeModePicker').focus();
}
let modeCloseTimer = 0;
function closeModePicker() {
  const screen = $('#modeScreen');
  screen.classList.add('entering');
  window.clearTimeout(modeCloseTimer);
  modeCloseTimer = window.setTimeout(() => { screen.hidden = true; screen.classList.remove('entering'); }, 220);
  document.body.style.overflow = '';
  if (modeReturnFocus?.isConnected) modeReturnFocus.focus();
}
$('#openModePicker').onclick = openModePicker;
$('#closeModePicker').onclick = closeModePicker;
// Prende o Tab dentro de um modal aberto (WCAG 2.4.3): sem isso o foco foge
// para os elementos de trás do overlay. Cicla primeiro↔último e puxa o foco
// de volta caso ele esteja fora do modal.
function trapFocus(container, e) {
  const items = [...container.querySelectorAll('button,input,select,summary,a[href],[tabindex]:not([tabindex="-1"])')]
    .filter(el => el.getClientRects().length && !el.disabled);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (!container.contains(active)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
  if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!$('#modeScreen').hidden) closeModePicker();
    else if (sheetOpen) closeSheet();
    return;
  }
  if (e.key !== 'Tab') return;
  const readyModal = document.querySelector('.ready-modal');
  const rolePicker = $('#rolePicker');
  const modal = !$('#modeScreen').hidden ? $('#modeScreen')
    : rolePicker && !rolePicker.hidden ? rolePicker
    : sheetOpen ? $('#sheet')
    : readyModal && readyModal.getClientRects().length ? readyModal
    : null;
  if (modal) trapFocus(modal, e);
});
$$('.mode-card').forEach(c => c.onclick = () => { selectQueueMode(c.dataset.q); closeModePicker(); });
$('#queueMode').onchange = () => selectQueueMode($('#queueMode').value);
try { const saved = localStorage.getItem('atalaia-queue'); if (saved) selectQueueMode(saved); } catch {}

async function loadAvailableQueues() {
  const status = $('#queueAvailability');
  try {
    const r = await fetchWithRetry(`/queues?${tq}`, { cache: 'no-store' });
    if (!r.ok) {
      status.textContent = 'Não foi possível confirmar a disponibilidade das filas.';
      return;
    }
    const queues = await r.json();
    if (!Array.isArray(queues)) {
      status.textContent = 'Não foi possível confirmar a disponibilidade das filas.';
      return;
    }
    const ids = new Set(queues.map(queue => Number(queue?.queueId)).filter(id => Number.isInteger(id) && id > 0));
    const cards = $$('.mode-card');
    const available = cards.filter(card => ids.has(Number(card.dataset.q)));
    if (!available.length) {
      status.textContent = 'Usando modos conhecidos; filas do client não identificadas.';
      return;
    }
    cards.forEach(card => { card.hidden = !ids.has(Number(card.dataset.q)); });
    status.textContent = '';
    if (!ids.has(Number($('#queueMode').value))) selectQueueMode(available[0].dataset.q);
  } catch {
    status.textContent = 'Não foi possível consultar as filas do client.';
  }
}

function showKnownQueues() {
  $$('.mode-card').forEach(card => { card.hidden = false; });
  $('#queueAvailability').textContent = '';
}

async function syncRoles() {
  const first = $('#rolePrimary').value, second = $('#roleSecondary').value;
  const status = $('#roleStatus');
  status.hidden = false;
  status.dataset.state = 'pending';
  status.textContent = 'Salvando rotas…';
  try {
    const r = await fetch(`/lobby/roles?${tq}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ first, second }) });
    const res = await r.json().catch(() => ({}));
    status.dataset.state = res.ok ? 'success' : 'error';
    status.textContent = res.ok ? 'Rotas atualizadas ✓' : (res.error || 'Entre no lobby primeiro');
  } catch {
    status.dataset.state = 'error';
    status.textContent = 'Sem conexão';
  }
}
const roleIcon = paths => `<svg class="role-icon role-icon-fallback" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
const roleAsset = name => `<img class="role-icon" src="https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets/global/default/svg/position-${name}.svg" alt="" aria-hidden="true" loading="lazy">`;
const ROLE_ICONS = {
  TOP: roleAsset('top'),
  JUNGLE: roleAsset('jungle'),
  MIDDLE: roleAsset('middle'),
  BOTTOM: roleAsset('bottom'),
  UTILITY: roleAsset('utility'),
  FILL: roleIcon('<path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3Z"/>'),
};
const ROLE_OPTIONS = [
  { value: 'TOP', label: 'Topo', alias: 'Top' },
  { value: 'JUNGLE', label: 'Selva', alias: 'Jungle' },
  { value: 'MIDDLE', label: 'Meio', alias: 'Mid' },
  { value: 'BOTTOM', label: 'Atirador', alias: 'Bot' },
  { value: 'UTILITY', label: 'Suporte', alias: 'Support' },
  { value: 'FILL', label: 'Preencher' },
];
const ROLE_VALUES = new Set(ROLE_OPTIONS.map(role => role.value));
try {
  const savedRoles = JSON.parse(localStorage.getItem('atalaia-roles') || 'null');
  if (savedRoles && typeof savedRoles === 'object') {
    if (ROLE_VALUES.has(savedRoles.primary)) $('#rolePrimary').value = savedRoles.primary;
    if (ROLE_VALUES.has(savedRoles.secondary)) $('#roleSecondary').value = savedRoles.secondary;
  }
} catch {}
const ROLE_TRIGGERS = [['rolePrimary', 'primaryRoleBadge', 'Rota principal'], ['roleSecondary', 'secondaryRoleBadge', 'Rota secundária']];
let roleTarget = 'rolePrimary', roleTrigger = 'primaryRoleBadge';
$('#roleOptions').innerHTML = ROLE_OPTIONS.map(role => `
  <button class="role-option" type="button" data-role-value="${role.value}">
    <span class="role-option-main">${ROLE_ICONS[role.value]}<span>${role.label}</span></span>${role.alias ? `<small data-no-translate>${role.alias}</small>` : ''}
  </button>`).join('');
// Em EN o label traduzido fica igual ao alias inglês ("Top | Top"): esconde o alias nesse caso.
function syncRoleAliases() {
  $$('#roleOptions .role-option').forEach(option => {
    const label = option.querySelector('.role-option-main span')?.textContent.trim();
    const alias = option.querySelector('small');
    if (alias) alias.hidden = !!label && alias.textContent.trim() === label;
  });
}
window.addEventListener('atalaia-language', syncRoleAliases);
syncRoleAliases();
function updateRoleIndicators() {
  ROLE_TRIGGERS.forEach(([selectId, badgeId, label]) => {
    const select = $('#' + selectId), badge = $('#' + badgeId), roleName = select.selectedOptions[0]?.textContent || 'Preencher';
    badge.innerHTML = ROLE_ICONS[select.value] || ROLE_ICONS.FILL;
    badge.title = `${label}: ${roleName}. Toque para alterar`;
    badge.setAttribute('aria-label', `${label}: ${roleName}. Toque para alterar`);
  });
}
function persistRolePreferences() {
  try {
    localStorage.setItem('atalaia-roles', JSON.stringify({
      primary: $('#rolePrimary').value,
      secondary: $('#roleSecondary').value,
    }));
  } catch {}
}
function updateRoleOptions() {
  const selected = $('#' + roleTarget).value;
  $$('#roleOptions .role-option').forEach(option => option.setAttribute('aria-pressed', String(option.dataset.roleValue === selected)));
}
function closeRolePicker(returnFocus = false) {
  $('#rolePicker').hidden = true;
  $('#primaryRoleBadge').setAttribute('aria-expanded', 'false');
  $('#secondaryRoleBadge').setAttribute('aria-expanded', 'false');
  if (returnFocus) $('#' + roleTrigger).focus();
}
function openRolePicker(selectId, badgeId, label) {
  if (!$('#rolePicker').hidden && roleTarget === selectId) {
    closeRolePicker(true);
    return;
  }
  roleTarget = selectId;
  roleTrigger = badgeId;
  $('#rolePickerTitle').textContent = `Escolha ${label.toLowerCase()}`;
  $('#rolePicker').hidden = false;
  $('#primaryRoleBadge').setAttribute('aria-expanded', String(badgeId === 'primaryRoleBadge'));
  $('#secondaryRoleBadge').setAttribute('aria-expanded', String(badgeId === 'secondaryRoleBadge'));
  updateRoleOptions();
  $$('#roleOptions .role-option').find(option => option.dataset.roleValue === $('#' + roleTarget).value)?.focus();
}
$('#primaryRoleBadge').onclick = () => openRolePicker('rolePrimary', 'primaryRoleBadge', 'a rota principal');
$('#secondaryRoleBadge').onclick = () => openRolePicker('roleSecondary', 'secondaryRoleBadge', 'a rota secundária');
$('#roleOptions').onclick = e => {
  const option = e.target.closest('.role-option[data-role-value]');
  if (!option) return;
  const select = $('#' + roleTarget);
  if (select.value !== option.dataset.roleValue) {
    select.value = option.dataset.roleValue;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  closeRolePicker(true);
};
$('#rolePickerClose').onclick = () => closeRolePicker(true);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#rolePicker').hidden) closeRolePicker(true);
});
document.addEventListener('click', e => {
  if ($('#rolePicker').hidden || $('#rolePicker').contains(e.target) || e.target.closest('.role-badge')) return;
  closeRolePicker();
});
updateRoleIndicators();
$('#rolePrimary').onchange = () => { updateRoleIndicators(); persistRolePreferences(); syncRoles(); };
$('#roleSecondary').onchange = () => { updateRoleIndicators(); persistRolePreferences(); syncRoles(); };

let queueBusy = false;
function syncQueueControls() {
  const searching = view === 'queue';
  $('#queueCancel').hidden = !searching;
  $('#queueAction').disabled = searching;
  $('#queueAction').textContent = searching ? 'Buscando…' : 'Encontrar Partida';
}
async function setQueue(starting) {
  if (queueBusy) return;
  queueBusy = true;
  const btn = starting ? $('#queueAction') : $('#queueCancel');
  btn.disabled = true;
  if (starting) btn.textContent = 'Iniciando…';
  try {
    const r = await fetch(`/queue?${tq}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(starting ? { action: 'start', queueId: +$('#queueMode').value } : { action: 'cancel' }) });
    const res = await r.json().catch(() => ({}));
    const failed = !r.ok || !res.ok;
    flashMsg(failed ? (res.error || 'Erro ao alterar fila.') : starting ? 'Busca iniciada no client!' : 'Busca cancelada.', failed);
  } catch {
    flashMsg('Sem conexão com o PC.', true);
  } finally {
    queueBusy = false;
    syncQueueControls();
    $('#queueCancel').disabled = false;
  }
}
$('#queueAction').onclick = () => setQueue(true);
$('#queueCancel').onclick = () => setQueue(false);

// ---------- Perfil, Coleção & Social ----------
function renderClientOverview(data) {
  const online = !!data?.connected;
  $('#clientOffline').hidden = online;
  if (!online) {
    $('#topName').textContent = 'Offline'; $('#topLevel').textContent = 'Client fechado';
    // Sem o client os placeholders de "Carregando…" não podem ficar eternos:
    // assume-se o estado offline nos três blocos e a coleção mostra aviso próprio.
    $('#profileName').textContent = 'Client fechado';
    $('#profileMeta').textContent = '—';
    $('#rankList').innerHTML = '<p class="state-offline">Client fechado</p>';
    $('#recentMatches').innerHTML = '<p class="state-offline">Client fechado</p>';
    $('#ownedCount').textContent = '—';
    $('#collectionCount').textContent = '—';
    clientOwnedCollection = [];
    overviewOnline = false;
    if (currentTab === 'collection') renderOwnedChampions($('#champCollectionSearch').value);
    else ownedCollectionDirty = true;
    return;
  }
  overviewOnline = true;
  const p = data.profile || {};
  $('#topName').textContent = p.name || 'Invocador';
  $('#topLevel').textContent = `Nível ${p.level || '—'}`;
  $('#profileName').textContent = p.name || 'Invocador';
  $('#profileMeta').textContent = `${p.tag ? `#${p.tag} · ` : ''}Nível ${p.level || '—'}`;
  const avHtml = p.iconId ? `<img src="/profile-icon/${p.iconId}.jpg?${tq}" alt="" >` : `<span>${esc((p.name || '?')[0])}</span>`;
  $('#topAvatar').innerHTML = avHtml;
  $('#profileIcon').innerHTML = avHtml;

  const fmtC = v => Number.isFinite(Number(v)) && v != null ? Number(v).toLocaleString(window.atalaiaLang || 'pt-BR') : '—';
  $('#topBE').textContent = fmtC(data.currency?.blueEssence);
  $('#topRP').textContent = fmtC(data.currency?.riotPoints);
  $('#blueEssence').textContent = fmtC(data.currency?.blueEssence);
  $('#riotPoints').textContent = fmtC(data.currency?.riotPoints);
  $('#rerollPoints').textContent = fmtC(data.rerolls);
  $('#ownedCount').textContent = `${data.ownedChampions ?? '—'} campeões`;

  const ranks = data.ranks || [];
  $('#rankList').innerHTML = ranks.length ? ranks.map(r => {
    const total = (r.wins || 0) + (r.losses || 0), rate = total ? `${Math.round(r.wins / total * 100)}% de vitórias` : 'Sem jogos';
    const tier = r.tier === 'UNRANKED' ? 'Sem elo' : `${String(r.tier).split('_').join(' ')} ${r.division || ''}`;
    return `<div class="rank-row"><div><b>${esc(r.queue)}</b><small>${rate}</small></div><small class="rank-tier">${esc(tier)}${r.tier !== 'UNRANKED' ? ` · ${r.leaguePoints} LP` : ''}</small></div>`;
  }).join('') : '<p style="color:var(--dim);font-size:12px">Sem dados de ranqueada.</p>';

  const lobby = data.lobby || {}, members = lobby.members || [];
  const memHtml = members.map(m => `<div class="member-chip"><i></i><span>${esc(m.name)}</span>${m.isLeader ? '<small>Líder</small>' : ''}</div>`).join('') || '<p style="color:var(--dim);font-size:11px">Solo no saguão</p>';
  $('#mobLobbyQueue').textContent = lobby.queueName || 'Sem grupo';
  $('#mobPartySize').textContent = members.length ? `${members.length} jog.` : 'Solo';
  $('#mobLobbyMembers').innerHTML = memHtml;

  const friends = data.onlineFriends || [];
  $('#mobFriendCount').textContent = `${friends.length} online`;
  const stL = f => String(f.status || '').toLowerCase(), isG = f => stL(f).includes('game'), isQ = f => stL(f).includes('queue');
  const fRow = f => `<div class="friend-item"><div class="fav">${esc((f.name || '?')[0])}<i class="friend-dot ${isG(f) ? 'game' : isQ(f) ? 'queue' : ''}"></i></div><div class="friend-meta"><b>${esc(f.name)}${f.tag ? ` #${esc(f.tag)}` : ''}</b><small>${esc(f.status)}</small></div></div>`;
  const grp = (t, a) => a.length ? `<p class="fgrp">${t} · ${a.length}</p>${a.map(fRow).join('')}` : '';
  const fHtml = friends.length ? grp('EM PARTIDA', friends.filter(isG)) + grp('NA FILA', friends.filter(isQ)) + grp('ONLINE', friends.filter(f => !isG(f) && !isQ(f))) : '<p style="color:var(--dim);font-size:12px">Nenhum amigo online.</p>';
  $('#mobFriendList').innerHTML = fHtml;

  const matches = data.recentMatches || [];
  $('#recentMatches').innerHTML = matches.length ? matches.slice(0, 3).map(m => `
    <div class="recent-match ${m.win ? 'won' : 'lost'}">
      <img src="/champ/${m.championId}.png?${tq}" alt="" >
      <div class="recent-main"><b>${esc(m.championName)}</b></div>
      <strong class="recent-kda">${m.kills}/${m.deaths}/${m.assists}</strong>
      <span class="recent-result ${m.win ? 'won' : 'lost'}">${m.win ? 'Vitória' : 'Derrota'}</span>
    </div>`).join('') : '<p style="color:var(--dim);font-size:12px">Sem histórico recente.</p>';

  clientOwnedCollection = data.collection || [];
  $('#collectionCount').textContent = `${clientOwnedCollection.length} campeões`;
  // Só recria ~170 nós da grade quando a aba Coleção está visível; caso contrário
  // marca como pendente para o switchTab renderizar na troca de aba.
  if (currentTab === 'collection') renderOwnedChampions($('#champCollectionSearch').value);
  else ownedCollectionDirty = true;
}

function renderOwnedChampions(q = '') {
  if (!overviewOnline) {
    $('#ownedChampionsGrid').innerHTML = '<p class="state-offline">Coleção indisponível com o client fechado.</p>';
    return;
  }
  const nq = norm(q), list = clientOwnedCollection.filter(c => norm(c.name).includes(nq));
  $('#ownedChampionsGrid').innerHTML = list.length ? list.map(c => `<div class="owned-champion"><img src="/champ/${c.id}.png?${tq}" alt="" loading="lazy" ><span>${esc(c.name)}</span>${c.masteryLevel ? `<small>M${c.masteryLevel}</small>` : ''}</div>`).join('') : '<p style="color:var(--dim);font-size:12px">Nenhum campeão encontrado.</p>';
}
let collectionSearchDebounce = 0;
$('#champCollectionSearch').oninput = e => { clearTimeout(collectionSearchDebounce); collectionSearchDebounce = setTimeout(() => renderOwnedChampions(e.target.value), 150); };

async function refreshClientOverview(force = false) {
  if (clientOverviewBusy || !token || (!force && Date.now() - lastClientOverviewAt < 12000)) return;
  clientOverviewBusy = true;
  $('#refreshClient').classList.add('loading');
  try {
    const r = await fetchWithRetry(`/client-overview?${tq}`, { cache: 'no-store' });
    renderClientOverview(await r.json().catch(() => ({})));
    lastClientOverviewAt = Date.now();
  } catch { renderClientOverview({ connected: false }); }
  finally { clientOverviewBusy = false; $('#refreshClient').classList.remove('loading'); }
}
$('#refreshClient').onclick = () => refreshClientOverview(true);
setInterval(() => refreshClientOverview(), 20000);

// ---------- Cache offline (localStorage) ----------
const OFFLINE_TTL = 10 * 60 * 1000; // 10 minutos
function saveOfflineData(key, data) {
  try { localStorage.setItem(`atalaia-offline-${key}`, JSON.stringify({ at: Date.now(), data })); } catch {}
}
function loadOfflineData(key) {
  try {
    const raw = localStorage.getItem(`atalaia-offline-${key}`);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (Date.now() - entry.at > OFFLINE_TTL) return null;
    return entry.data;
  } catch { return null; }
}

// ---------- Conexão SSE com backoff exponencial ----------
function link(on, text) {
  $('#hd').classList.toggle('on', on);
  $('#link').textContent = text;
}
let sseBackoff = 1000;
let sseEs = null;
function sseConnect() {
  if (sseEs) { try { sseEs.close(); } catch {} sseEs = null; }
  sseEs = new EventSource(`/events?${tq}`);
  let queueClientConnected = false;
  sseEs.onopen = () => {
    sseBackoff = 1000;
    link(true, 'PC conectado');
  };
  sseEs.onerror = () => {
    link(false, 'Reconectando…');
    $('#cacheBadge').hidden = false;
    try { sseEs.close(); } catch {}
    sseEs = null;
    const delay = Math.min(sseBackoff, 30000);
    sseBackoff = Math.min(sseBackoff * 2, 60000);
    setTimeout(sseConnect, delay);
  };
  sseEs.onmessage = e => {
    try { last = JSON.parse(e.data); } catch { return; }
    const connected = !!last.client;
    if (connected && last.game) saveOfflineData('lastGame', last.game);
    if (connected && last.select) saveOfflineData('lastSelect', last.select);
    if (connected && !queueClientConnected) loadAvailableQueues();
    else if (!connected && queueClientConnected) showKnownQueues();
    queueClientConnected = connected;
    $('#cacheBadge').hidden = connected;
    show(viewOf(last), last);
  };
}
if (!token) { link(false, 'Sem token'); show('pair', {}); }
else {
  checkCookie().finally(connectToPc);
}
function connectToPc() {
  refreshClientOverview(true);
  loadCatalog();
  sseConnect();
}

// ---------- Fetch com retry para GETs idempotentes ----------
async function fetchWithRetry(url, opts = {}, retries = 2) {
  const backoff = 800;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const r = await fetch(url, { cache: 'no-store', credentials: 'include', ...opts });
      if (r.ok) return r;
      if (r.status >= 500 && attempt < retries) { await new Promise(res => setTimeout(res, backoff * (attempt + 1))); continue; }
      return r;
    } catch (error) {
      if (attempt < retries) { await new Promise(res => setTimeout(res, backoff * (attempt + 1))); continue; }
      throw error;
    }
  }
}
