'use strict';
// Runas: recomendações do client e aplicação da página escolhida pelo celular.
const fs = require('fs');
const { lcu, readLock, isLcuError } = require('./lcu');
const { DEMO, RUNE_PAGE_FILE } = require('./config');

async function getRuneRecommendations(championId) {
  if (DEMO) return [];
  const lock = await readLock();
  if (!lock || !(championId > 0)) return [];
  try {
    const ses = await lcu('GET', '/lol-champ-select/v1/session', lock);
    if (isLcuError(ses) || !ses?.myTeam) return [];
    const player = ses.myTeam.find(p => String(p.cellId) === String(ses.localPlayerCellId));
    const positionData = await lcu('GET', '/lol-perks/v1/recommended-champion-positions', lock);
    const champPositions = isLcuError(positionData) ? [] : positionData?.[String(championId)]?.recommendedPositions || [];
    const assigned = String(player?.assignedPosition || '').toUpperCase();
    const positions = [...new Set([assigned, ...champPositions].filter(p => ['TOP','JUNGLE','MIDDLE','BOTTOM','UTILITY'].includes(p)))];
    if (!positions.length) positions.push('MIDDLE');

    const flow = await lcu('GET', '/lol-gameflow/v1/session', lock);
    const mapId = (isLcuError(flow) ? 0 : Number(flow?.gameData?.queue?.mapId)) || 11;
    let pages = [], position = positions[0];
    for (const candidate of positions) {
      const result = await lcu('GET', `/lol-perks/v1/recommended-pages/champion/${championId}/position/${candidate}/map/${mapId}`, lock);
      const found = Array.isArray(result) ? result : Array.isArray(result?.recommendedPages) ? result.recommendedPages : [];
      if (found.length) { pages = found; position = candidate; break; }
    }
    if (!pages.length) return [];

    const [stylesData, perksData] = await Promise.all([
      lcu('GET', '/lol-game-data/assets/v1/perkstyles.json', lock),
      lcu('GET', '/lol-game-data/assets/v1/perks.json', lock),
    ]);
    const styles = stylesData?.styles || [];
    const styleNames = new Map(styles.map(s => [Number(s.id), s.name]));
    const perkNames = new Map();
    const addPerks = value => {
      if (Array.isArray(value)) value.forEach(p => { if (p?.id != null && p?.name) perkNames.set(Number(p.id), p.name); });
    };
    addPerks(perksData);
    for (const style of styles) for (const slot of style.slots || []) addPerks(slot.runes);
    return pages.map((page, index) => {
      const pagePerks = Array.isArray(page.perks) ? page.perks : [];
      const perkIds = pagePerks.length ? pagePerks.map(p => Number(typeof p === 'object' ? p.id : p))
        : (page.selectedPerkIds || page.perkIds || []).map(Number);
      const primaryId = Number(page.primaryPerkStyleId || page.primaryStyleId || 0);
      const secondaryId = Number(page.secondaryPerkStyleId || page.subStyleId || page.secondaryStyleId || 0);
      const keystone = page.keystone || {};
      const keystoneId = Number(keystone.id || page.keystoneId || perkIds[0] || 0);
      return {
        index, position, name: page.name || page.title || `${styleNames.get(primaryId) || 'Runas'} + ${styleNames.get(secondaryId) || 'secundaria'}`,
        primaryStyleId: primaryId, primaryStyleName: page.primaryPerkStyleName || styleNames.get(primaryId) || 'Principal',
        subStyleId: secondaryId, subStyleName: page.secondaryPerkStyleName || styleNames.get(secondaryId) || 'Secundaria',
        keystoneId, keystoneName: keystone.name || perkNames.get(keystoneId) || page.keystoneName || '',
        perkIds, perkNames: pagePerks.map(p => typeof p === 'object' ? p.name || perkNames.get(Number(p.id)) || '' : perkNames.get(Number(p)) || '').filter(Boolean),
      };
    }).filter(page => page.primaryStyleId && page.subStyleId && page.perkIds.length >= 9);
  } catch (error) { console.warn('[Runas] recomendacoes:', error.message); return []; }
}

async function applyRuneRecommendation(body) {
  if (DEMO) return { ok: false, error: 'As runas nao podem ser aplicadas no modo demonstracao.' };
  const lock = await readLock();
  const primaryStyleId = Number(body.primaryStyleId), subStyleId = Number(body.subStyleId);
  const selectedPerkIds = Array.isArray(body.perkIds) ? body.perkIds.map(Number) : [];
  if (!lock) return { ok: false, error: 'Client do LoL fechado.' };
  if (!(primaryStyleId > 0) || !(subStyleId > 0) || selectedPerkIds.length !== 9 || selectedPerkIds.some(id => !(id > 0)))
    return { ok: false, error: 'A pagina de runas recebida pelo client esta incompleta.' };

  const name = 'Atalaia - Runas';
  const pageBody = { name, isTemporary: true, primaryStyleId, subStyleId, selectedPerkIds };
  const bad = r => r && r.httpStatus >= 400 ? r.message || `Erro do client (${r.httpStatus}).` : null;
  try {
    const pages = await lcu('GET', '/lol-perks/v1/pages', lock);
    if (!Array.isArray(pages)) return { ok: false, error: 'Nao consegui ler suas paginas de runas.' };
    const pageIdsBefore = new Set(pages.map(p => Number(p.id)));
    let managedId = 0;
    try { managedId = Number(JSON.parse(fs.readFileSync(RUNE_PAGE_FILE, 'utf8')).id) || 0; }
    catch (error) { if (error.code !== 'ENOENT') console.warn('[Runas] pagina salva ilegivel:', error.message); }
    const owned = pages.find(p => Number(p.id) === managedId && p.name === name && p.isEditable !== false);
    let result;
    if (owned) result = await lcu('PUT', `/lol-perks/v1/pages/${owned.id}`, lock, { ...owned, ...pageBody, current: true });
    else result = await lcu('POST', '/lol-perks/v1/pages', lock, { ...pageBody, current: true });
    const error = bad(result);
    if (error) return { ok: false, error: /limit|maximum|full|limite/i.test(error) ? 'O client atingiu o limite de paginas de runas. Remova uma pagina e tente novamente.' : error };

    let pageId = Number(result?.id || result?.pageId || owned?.id || 0);
    if (!pageId) {
      const latest = await lcu('GET', '/lol-perks/v1/pages', lock);
      pageId = Number(latest?.find(p => p.name === name && p.isTemporary && !pageIdsBefore.has(Number(p.id)))?.id || 0);
    }
    if (!pageId) return { ok: false, error: 'O client recebeu a pagina, mas nao consegui confirmar qual ficou selecionada.' };
    await fs.promises.writeFile(RUNE_PAGE_FILE, JSON.stringify({ id: pageId }), { mode: 0o600 });
    const selected = await lcu('PUT', '/lol-perks/v1/currentpage', lock, pageId);
    const selectError = bad(selected);
    if (selectError) return { ok: false, error: selectError };
    return { ok: true };
  } catch (error) { console.warn('[Runas] aplicar:', error.message); return { ok: false, error: 'Nao consegui aplicar as runas no client do LoL.' }; }
}

module.exports = { getRuneRecommendations, applyRuneRecommendation };
