(() => {
  const views = {
    home: { title: "Visão geral", label: "INÍCIO" },
    pairing: { title: "Parear celular", label: "PAREAMENTO" },
    settings: { title: "Ajustes", label: "AJUSTES" },
  };
  const viewButtons = [...document.querySelectorAll("[data-view]")];
  const viewSections = [...document.querySelectorAll(".view")];
  const notice = document.getElementById("notice");
  const pairFrame = document.getElementById("pairing-frame");
  const pairEmpty = document.getElementById("pairing-empty");
  let bridge;
  let noticeTimer;
  let serverStarting = false;
  let serverStopping = false;
  let currentLanguage = "pt-BR";
  let languageInitialized = false;

  function showNotice(message, kind = "info") {
    notice.textContent = message;
    notice.dataset.kind = kind;
    notice.hidden = false;
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => { notice.hidden = true; }, 5000);
  }

  async function invoke(action) {
    try {
      return await action();
    } catch (error) {
      showNotice(error?.message || "A operação não foi concluída.", "error");
      return null;
    }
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
    document.getElementById("page-title").textContent = config.title;
    document.getElementById("section-label").textContent = config.label;
    document.getElementById("dashboard-view").hidden = true;
    if (name === "pairing") refreshPairing(true);
  }

  function setServerStatus(running) {
    const topStatus = document.getElementById("top-status");
    const badge = document.getElementById("server-badge");
    const state = running ? "online" : "offline";
    topStatus.dataset.state = state;
    topStatus.querySelector("#top-status-label").textContent = running ? "Servidor online" : "Servidor parado";
    document.getElementById("server-status").textContent = running ? "O Atalaia está em execução" : "O servidor está parado";
    badge.dataset.state = state;
    badge.textContent = running ? "ATIVO" : "PARADO";
    document.getElementById("start-button").disabled = running || serverStarting;
    document.getElementById("stop-button").disabled = !running || serverStopping;
    document.getElementById("dashboard-button").disabled = !running || serverStopping;
    if (!running) {
      document.getElementById("dashboard-view").hidden = true;
      document.getElementById("dashboard-frame").removeAttribute("src");
    }
  }

  async function refreshStatus() {
    if (!bridge) return;
    const status = await invoke(() => bridge.get_status());
    if (!status) return;
    setServerStatus(status.serverRunning);
    document.getElementById("league-status").textContent = status.leagueRunning
      ? "League of Legends conectado"
      : "Aguardando o client abrir";
    document.getElementById("league-indicator").dataset.state = status.leagueRunning ? "online" : "offline";
    document.getElementById("port-input").value = status.port;
    document.getElementById("demo-input").checked = status.demo;
    currentLanguage = status.language === "en" ? "en" : "pt-BR";
    languageInitialized = true;
    window.AtalaiaI18n?.setLanguage(currentLanguage);
    document.getElementById("language-select").value = currentLanguage;
    syncDashboardLanguage(currentLanguage);
    if (document.getElementById("view-pairing").classList.contains("active")) {
      refreshPairing();
    }
  }

  async function refreshPairing(force = false) {
    if (!bridge) return;
    const url = await invoke(() => bridge.get_pairing_url());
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
    const button = document.getElementById("start-button");
    serverStarting = true;
    button.disabled = true;
    const result = await invoke(() => bridge.start_server(
      document.getElementById("port-input").value,
      document.getElementById("demo-input").checked,
    ));
    if (result) {
      showNotice(result.message);
      for (let attempt = 0; attempt < 25; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 350));
        await refreshStatus();
        if (document.getElementById("top-status").dataset.state === "online") break;
      }
      if (document.getElementById("top-status").dataset.state !== "online") {
        showNotice("O servidor nao iniciou. Confira o arquivo data/atalaia.log.", "error");
      }
    }
    serverStarting = false;
    button.disabled = document.getElementById("top-status").dataset.state === "online";
  }

  function syncDashboardLanguage(language) {
    const frame = document.getElementById("dashboard-frame");
    frame.contentWindow?.postMessage({ type: "atalaia-language", language }, "*");
  }

  async function saveLanguage() {
    const language = document.getElementById("language-select").value;
    currentLanguage = language === "en" ? "en" : "pt-BR";
    languageInitialized = true;
    const result = await invoke(() => bridge.save_language(currentLanguage));
    if (!result) {
      document.getElementById("language-select").value = currentLanguage;
      return;
    }
    window.AtalaiaI18n?.setLanguage(currentLanguage);
    syncDashboardLanguage(currentLanguage);
    if (document.getElementById("view-pairing").classList.contains("active")) {
      await refreshPairing(true);
    }
    showNotice(result.message);
  }

  async function saveSettings() {
    const result = await invoke(() => bridge.save_settings(
      document.getElementById("port-input").value,
      document.getElementById("demo-input").checked,
    ));
    if (result) showNotice(result.message);
  }

  async function openDashboard() {
    if (document.getElementById("top-status").dataset.state !== "online") {
      showNotice("Inicie o Atalaia para abrir o painel.", "error");
      return;
    }
    const url = await invoke(() => bridge.get_dashboard_url());
    if (!url) {
      showNotice("O painel ainda nao esta pronto. Tente novamente em instantes.", "error");
      return;
    }
    const frame = document.getElementById("dashboard-frame");
    const language = document.getElementById("language-select").value || "pt-BR";
    const dashboardUrl = new URL(url);
    dashboardUrl.searchParams.set("lang", language);
    frame.addEventListener("load", () => syncDashboardLanguage(language), { once: true });
    frame.src = dashboardUrl.toString();
    document.getElementById("dashboard-view").hidden = false;
  }

  function bindEvents() {
    viewButtons.forEach((button) => button.addEventListener("click", () => selectView(button.dataset.view)));
    document.getElementById("start-button").addEventListener("click", startServer);
    document.getElementById("stop-button").addEventListener("click", async () => {
      serverStopping = true;
      document.getElementById("stop-button").disabled = true;
      const result = await invoke(() => bridge.stop_server());
      if (result) showNotice(result.message);
      serverStopping = false;
      await refreshStatus();
    });
    document.getElementById("dashboard-button").addEventListener("click", openDashboard);
    document.getElementById("close-dashboard").addEventListener("click", () => {
      document.getElementById("dashboard-view").hidden = true;
      document.getElementById("dashboard-frame").removeAttribute("src");
    });
    document.getElementById("refresh-pairing").addEventListener("click", () => refreshPairing(true));
    document.getElementById("firewall-button").addEventListener("click", async () => {
      const result = await invoke(() => bridge.liberar_firewall());
      if (result) showNotice(result.message, result.ok === false ? "error" : "info");
    });
    document.getElementById("save-settings").addEventListener("click", saveSettings);
    document.getElementById("language-select").addEventListener("change", saveLanguage);
    document.getElementById("shortcut-button").addEventListener("click", async () => {
      const result = await invoke(() => bridge.create_shortcut());
      if (result) showNotice(result.message);
    });
  }

  function start() {
    bridge = window.pywebview.api;
    bindEvents();
    refreshStatus();
    window.setInterval(refreshStatus, 4000);
  }

  if (window.pywebview?.api) start();
  else window.addEventListener("pywebviewready", start, { once: true });
})();
