(() => {
  const views = {
    home: { title: "Visão geral", label: "INÍCIO" },
    pairing: { title: "Parear celular", label: "PAREAMENTO" },
    settings: { title: "Ajustes", label: "AJUSTES" },
  };
  const viewButtons = [...document.querySelectorAll("[data-view]")];
  const viewSections = [...document.querySelectorAll(".view")];
  const elementCache = new Map();
  const dirtyFields = new Set();
  let bridge;
  let noticeTimer;
  let noticeKey = null;
  let serverStarting = false;
  let serverStopping = false;
  let refreshInFlight = false;
  let currentLanguage = "pt-BR";
  let lastStatus = null;
  let updateCheckInFlight = false;
  let updateAvailable = false;
  let latestVersion = "";
  let currentVersion = "";
  let updateDownloadUrl = "";
  let updateAssetSha256 = "";
  let updateReleaseUrl = "";
  let startupUpdateChecked = false;

  function el(id) {
    let node = elementCache.get(id);
    if (!node) {
      node = document.getElementById(id);
      elementCache.set(id, node);
    }
    return node;
  }

  function showNotice(message, kind = "info") {
    const node = el("notice");
    const alreadyVisible = !node.hidden && noticeKey === message;
    node.textContent = message;
    node.dataset.kind = kind;
    node.hidden = false;
    noticeKey = message;
    // O mesmo aviso reaparece a cada ciclo de status: não reinicia o tempo
    // do toast que já está na tela, senão ele nunca some.
    if (alreadyVisible) return;
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => {
      node.hidden = true;
      noticeKey = null;
    }, 5000);
  }

  async function invoke(action) {
    try {
      return await action();
    } catch (error) {
      showNotice(error?.message || "A operação não foi concluída.", "error");
      return null;
    }
  }

  // Traduz um literal PT pelo dicionário i18n no idioma corrente. Sem o
  // dicionário (carregamento parcial) devolve o texto original.
  function translate(text) {
    return window.AtalaiaI18n?.translateText?.(text) ?? text;
  }

  // Um campo sujo (editado e ainda não salvo) ou em foco não é sobrescrito
  // pelo status periódico.
  function isFieldBusy(node, id) {
    return dirtyFields.has(id) || document.activeElement === node;
  }

  function applyLanguage(language) {
    currentLanguage = language;
    window.AtalaiaI18n?.setLanguage(language);
    syncDashboardLanguage(language);
  }

  function selectView(name) {
    const config = views[name];
    if (!config) return;
    viewSections.forEach((section) => section.classList.toggle("active", section.id === `view-${name}`));
    viewButtons.forEach((button) => {
      const active = button.dataset.view === name;
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    el("page-title").textContent = config.title;
    el("section-label").textContent = config.label;
    el("dashboard-view").hidden = true;
    if (name === "pairing") refreshPairing(true);
  }

  function setServerStatus(running) {
    const topStatus = el("top-status");
    const state = running ? "online" : "offline";
    topStatus.dataset.state = state;
    topStatus.querySelector("#top-status-label").textContent = running ? "Servidor online" : "Servidor parado";
    el("server-status").textContent = running ? "O Atalaia está em execução" : "O servidor está parado";
    const badge = el("server-badge");
    badge.dataset.state = state;
    badge.textContent = running ? "ATIVO" : "PARADO";
    el("start-button").disabled = running || serverStarting;
    el("stop-button").disabled = !running || serverStopping;
    el("dashboard-button").disabled = !running || serverStopping;
    if (!running) {
      el("dashboard-view").hidden = true;
      el("dashboard-frame").removeAttribute("src");
    }
  }

  async function refreshStatus() {
    if (!bridge || refreshInFlight) return null;
    refreshInFlight = true;
    try {
      const status = await invoke(() => bridge.get_status());
      if (!status) return null;
      lastStatus = status;
      setServerStatus(status.serverRunning);
      el("league-status").textContent = status.leagueRunning
        ? "League of Legends conectado"
        : "Aguardando o client abrir";
      el("league-indicator").dataset.state = status.leagueRunning ? "online" : "offline";

      const portInput = el("port-input");
      if (!isFieldBusy(portInput, "port-input")) portInput.value = status.port;
      const demoInput = el("demo-input");
      if (!isFieldBusy(demoInput, "demo-input")) demoInput.checked = status.demo;

      const language = status.language === "en" ? "en" : "pt-BR";
      if (language !== currentLanguage) applyLanguage(language);
      const languageSelect = el("language-select");
      if (!isFieldBusy(languageSelect, "language-select")) languageSelect.value = language;

      const updateModeSelect = el("update-mode-select");
      if (updateModeSelect && status.updateMode) {
        if (!isFieldBusy(updateModeSelect, "update-mode-select")) {
          updateModeSelect.value = status.updateMode;
        }
      }

      if (el("view-pairing").classList.contains("active")) refreshPairing();
      return status;
    } finally {
      refreshInFlight = false;
    }
  }

  async function refreshPairing(force = false) {
    if (!bridge) return;
    const url = await invoke(() => bridge.get_pairing_url());
    const pairFrame = el("pairing-frame");
    const pairEmpty = el("pairing-empty");
    if (!url) {
      pairFrame.hidden = true;
      pairFrame.removeAttribute("src");
      pairEmpty.hidden = false;
      return;
    }
    pairEmpty.hidden = true;
    pairFrame.hidden = false;
    if (force || pairFrame.src !== url) pairFrame.src = url;
  }

  async function startServer() {
    const button = el("start-button");
    serverStarting = true;
    button.disabled = true;
    try {
      const result = await invoke(() => bridge.start_server(
        el("port-input").value,
        el("demo-input").checked,
      ));
      if (!result) return;
      showNotice(result.message);
      let online = false;
      for (let attempt = 0; attempt < 25 && !online; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 350));
        const status = await refreshStatus();
        online = Boolean(status?.serverRunning);
      }
      if (!online) showNotice("O servidor não iniciou. Confira o arquivo data/atalaia.log.", "error");
    } finally {
      serverStarting = false;
      setServerStatus(Boolean(lastStatus?.serverRunning));
    }
  }

  function syncDashboardLanguage(language) {
    const frame = el("dashboard-frame");
    const selectedLanguage = language === "en" ? "en" : "pt-BR";
    const source = frame.getAttribute("src");
    if (!source) return;

    // O painel web roda em outro contexto (iframe). Recarregá-lo com o idioma
    // na URL garante que a tradução seja aplicada desde a primeira renderização,
    // inclusive quando o evento postMessage ocorrer antes do script i18n iniciar.
    let origin;
    try {
      const dashboardUrl = new URL(source, window.location.href);
      if (dashboardUrl.searchParams.get("lang") !== selectedLanguage) {
        dashboardUrl.searchParams.set("lang", selectedLanguage);
        frame.src = dashboardUrl.toString();
        return;
      }
      origin = dashboardUrl.origin;
    } catch (_) {
      return;
    }
    if (!origin || origin === "null") return;
    frame.contentWindow?.postMessage(
      { type: "atalaia-language", language: selectedLanguage },
      origin,
    );
  }

  async function saveLanguage() {
    const select = el("language-select");
    const previous = currentLanguage;
    const language = select.value === "en" ? "en" : "pt-BR";
    const result = await invoke(() => bridge.save_language(language));
    if (!result) {
      select.value = previous;
      dirtyFields.delete("language-select");
      return;
    }
    dirtyFields.delete("language-select");
    applyLanguage(language);
    if (el("view-pairing").classList.contains("active")) {
      await refreshPairing(true);
    }
    showNotice(result.message);
  }

  async function saveSettings() {
    const result = await invoke(() => bridge.save_settings(
      el("port-input").value,
      el("demo-input").checked,
    ));
    if (!result) return;
    dirtyFields.delete("port-input");
    dirtyFields.delete("demo-input");
    showNotice(result.message);
  }

  async function openDashboard() {
    if (lastStatus?.serverRunning !== true) {
      showNotice("Inicie o Atalaia para abrir o painel.", "error");
      return;
    }
    // get_dashboard_url pode esperar até ~4s por servidor+token: avisa antes para
    // o botão não parecer travado.
    showNotice("Abrindo o painel…");
    const url = await invoke(() => bridge.get_dashboard_url());
    if (!url) {
      showNotice("O painel ainda não está pronto. Tente novamente em instantes.", "error");
      return;
    }
    const frame = el("dashboard-frame");
    const language = el("language-select").value || "pt-BR";
    const dashboardUrl = new URL(url);
    dashboardUrl.searchParams.set("lang", language);
    frame.addEventListener("load", () => syncDashboardLanguage(language), { once: true });
    frame.src = dashboardUrl.toString();
    el("dashboard-view").hidden = false;
  }

  async function checkForUpdate(options = {}) {
    const silent = Boolean(options.silent);
    if (updateCheckInFlight) return;
    updateCheckInFlight = true;
    try {
      let result;
      if (silent) {
        // Abertura da central: falha de rede é comum e não deve virar toast.
        try {
          result = await bridge.check_for_update();
        } catch (_) {
          return;
        }
      } else {
        result = await invoke(() => bridge.check_for_update());
      }
      if (!result) return;
      if (result.ok === false) {
        if (!silent) showNotice("Falha ao verificar atualizações.", "error");
        return;
      }
      updateAvailable = Boolean(result.updateAvailable);
      latestVersion = result.latestVersion || "";
      currentVersion = result.currentVersion || "";
      updateDownloadUrl = result.downloadUrl || "";
      updateAssetSha256 = result.assetSha256 || "";
      updateReleaseUrl = result.releaseUrl || "";

      const notice = el("notice");
      if (updateAvailable) {
        notice.textContent = `${translate("Nova versão disponível")}: ${latestVersion} (${translate("atual")}: ${currentVersion})`;
        notice.dataset.kind = "info";
        notice.hidden = false;
        const btn = el("check-update-button");
        // Cópia sem download direto (ex.: rodando a partir do código) baixa
        // pela página de releases no lugar do asset.
        if (btn) btn.textContent = translate(updateDownloadUrl ? "Baixar atualização" : "Ver página de downloads");
      } else {
        const btn = el("check-update-button");
        if (btn) btn.textContent = translate("Verificar atualizações");
        if (!silent) showNotice("Você já está na versão mais recente.");
      }
    } finally {
      updateCheckInFlight = false;
    }
  }

  // Verificação na abertura, guiada pelo modo salvo (updatePolicy.startupAction):
  // "manual" não consulta, "notify" só avisa e "automatic" baixa e aplica.
  // Roda uma vez por sessão, com atraso para a janela e o servidor assentarem.
  async function maybeStartupUpdateCheck(status) {
    if (startupUpdateChecked) return;
    startupUpdateChecked = true;
    const policy = window.AtalaiaUpdatePolicy;
    const action = policy?.startupAction ? policy.startupAction(status?.updateMode) : "check";
    if (action === "none") return;
    await new Promise((resolve) => window.setTimeout(resolve, 2500));
    await checkForUpdate({ silent: true });
    if (action === "check-and-apply" && updateAvailable) await downloadAndApplyUpdate();
  }

  // `openPage: true` (clique do usuário) permite abrir a página de releases
  // quando a cópia em execução não tem asset direto; na abertura automática
  // fazemos apenas o aviso de versão nova, sem abrir navegador sozinho.
  async function downloadAndApplyUpdate(options = {}) {
    if (!updateAvailable) {
      showNotice("Nenhuma atualização disponível para baixar.", "error");
      return;
    }
    if (!updateDownloadUrl) {
      if (options.openPage && updateReleaseUrl) {
        const opened = await invoke(() => bridge.open_url(updateReleaseUrl));
        if (opened) showNotice(opened.message, opened.ok === false ? "error" : "info");
      } else if (options.openPage) {
        showNotice("Nenhuma atualização disponível para baixar.", "error");
      }
      return;
    }
    const btn = el("check-update-button");
    btn.disabled = true;
    btn.textContent = "Baixando...";
    try {
      const result = await invoke(() => bridge.download_update(updateDownloadUrl, updateAssetSha256 || undefined));
      if (!result || result.ok === false) {
        showNotice(result?.message || "Falha ao baixar atualização.", "error");
        return;
      }
      showNotice("Atualização baixada. Aplicando e reiniciando...");
      const applyResult = await invoke(() => bridge.apply_update(result.downloadedPath));
      if (applyResult && applyResult.ok) {
        window.close();
      } else {
        showNotice(applyResult?.message || "Falha ao aplicar atualização.", "error");
      }
    } finally {
      btn.disabled = false;
    }
  }

  async function saveUpdateMode() {
    const select = el("update-mode-select");
    const mode = select.value;
    const result = await invoke(() => bridge.save_update_mode(mode));
    if (!result) return;
    showNotice(result.message);
  }

  function bindEvents() {
    viewButtons.forEach((button) => button.addEventListener("click", () => selectView(button.dataset.view)));
    el("port-input").addEventListener("input", () => dirtyFields.add("port-input"));
    el("demo-input").addEventListener("change", () => dirtyFields.add("demo-input"));
    // language-select não entra em dirtyFields: saveLanguage já cuida dele na
    // mesma event (marcar e apagar na mesma ação era ordem-dependente).
    el("start-button").addEventListener("click", startServer);
    el("stop-button").addEventListener("click", async () => {
      serverStopping = true;
      el("stop-button").disabled = true;
      try {
        const result = await invoke(() => bridge.stop_server());
        if (result) showNotice(result.message);
      } finally {
        serverStopping = false;
        const status = await refreshStatus();
        if (!status) setServerStatus(Boolean(lastStatus?.serverRunning));
      }
    });
    el("dashboard-button").addEventListener("click", openDashboard);
    el("close-dashboard").addEventListener("click", () => {
      el("dashboard-view").hidden = true;
      el("dashboard-frame").removeAttribute("src");
    });
    el("refresh-pairing").addEventListener("click", () => refreshPairing(true));
    el("firewall-button").addEventListener("click", async () => {
      const result = await invoke(() => bridge.liberar_firewall());
      if (result) showNotice(result.message, result.ok === false ? "error" : "info");
    });
    el("save-settings").addEventListener("click", saveSettings);
    el("language-select").addEventListener("change", saveLanguage);
    el("update-mode-select").addEventListener("change", saveUpdateMode);
    el("check-update-button").addEventListener("click", () => {
      if (updateAvailable) downloadAndApplyUpdate({ openPage: true });
      else checkForUpdate();
    });
    el("shortcut-button").addEventListener("click", async () => {
      const result = await invoke(() => bridge.create_shortcut());
      if (result) showNotice(result.message);
    });
  }

  function start() {
    bridge = window.pywebview.api;
    bindEvents();
    refreshStatus()
      .then((status) => maybeStartupUpdateCheck(status))
      .catch(() => {});
    window.setInterval(refreshStatus, 4000);
  }

  if (window.pywebview?.api) start();
  else window.addEventListener("pywebviewready", start, { once: true });
})();
