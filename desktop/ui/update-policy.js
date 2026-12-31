// Política de atualização da central: o que fazer na abertura conforme o
// modo salvo em data/atalaia-config.json (`updateMode`).
//
//   "manual"     → nada automático: só o botão "Verificar atualizações".
//   "notify"     → verifica sozinho ao abrir e avisa se houver versão nova.
//   "automatic"  → verifica, baixa e aplica (reiniciando a central).
//
// Qualquer valor desconhecido vira "notify" (mesmo fallback do launcher).
//
// Formato UMD: o navegador recebe `window.AtalaiaUpdatePolicy` e o teste em
// Node usa `require()`, para a regra ficar testável sem abrir a janela.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AtalaiaUpdatePolicy = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MODES = ['automatic', 'manual', 'notify'];

  function normalizeMode(updateMode) {
    return MODES.includes(updateMode) ? updateMode : 'notify';
  }

  // 'none'        → não consulta o GitHub na abertura.
  // 'check'       → consulta e só avisa (sem baixar).
  // 'check-and-apply' → consulta, baixa e aplica sozinho.
  function startupAction(updateMode) {
    const mode = normalizeMode(updateMode);
    if (mode === 'manual') return 'none';
    if (mode === 'automatic') return 'check-and-apply';
    return 'check';
  }

  return { MODES: MODES, normalizeMode: normalizeMode, startupAction: startupAction };
});
