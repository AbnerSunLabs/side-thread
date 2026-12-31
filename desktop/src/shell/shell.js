(() => {
  const api = window.touchfishShell;
  if (!api) return;

  const el = {
    html: document.documentElement,
    sidebarRail: document.getElementById("sidebarRail"),
    titleNotice: document.getElementById("titleNotice"),
    noticeText: document.getElementById("noticeText"),
    noticeAction: document.getElementById("noticeAction"),
    btnTheme: document.getElementById("btnTheme"),
    btnPin: document.getElementById("btnPin"),
    btnMore: document.getElementById("btnMore"),
    railWeread: document.getElementById("railWeread"),
    railXiaoyuzhou: document.getElementById("railXiaoyuzhou"),
    railX: document.getElementById("railX"),
    stagePlaceholder: document.getElementById("stagePlaceholder"),
    settingsPanel: document.getElementById("settingsPanel"),
    btnCloseSettings: document.getElementById("btnCloseSettings"),
    cardWeread: document.getElementById("cardWeread"),
    cardXiaoyuzhou: document.getElementById("cardXiaoyuzhou"),
    cardX: document.getElementById("cardX"),
    badgeWeread: document.getElementById("badgeWeread"),
    badgeXiaoyuzhou: document.getElementById("badgeXiaoyuzhou"),
    badgeX: document.getElementById("badgeX"),
    btnLoginWeread: document.getElementById("btnLoginWeread"),
    btnLoginXiaoyuzhou: document.getElementById("btnLoginXiaoyuzhou"),
    btnLoginX: document.getElementById("btnLoginX"),
    btnToggleManualX: document.getElementById("btnToggleManualX"),
    btnLogoutWeread: document.getElementById("btnLogoutWeread"),
    btnLogoutXiaoyuzhou: document.getElementById("btnLogoutXiaoyuzhou"),
    btnLogoutX: document.getElementById("btnLogoutX"),
    formManualX: document.getElementById("formManualX"),
    inputXCookie: document.getElementById("inputXCookie"),
    inputXAuth: document.getElementById("inputXAuth"),
    prefThemeDark: document.getElementById("prefThemeDark"),
    prefThemeLight: document.getElementById("prefThemeLight"),
    prefShowImg: document.getElementById("prefShowImg"),
    prefFontDec: document.getElementById("prefFontDec"),
    prefFontInc: document.getElementById("prefFontInc"),
    prefFontVal: document.getElementById("prefFontVal"),
    prefAlwaysOnTop: document.getElementById("prefAlwaysOnTop"),
    versionLabel: document.getElementById("versionLabel"),
  };

  let snapshot = null;
  let settingsOpen = false;
  let highlightedApp = null;
  let noticeTimer = null;
  let pendingAuthApp = null;

  function clearManualInputs(target) {
    if (!target || target === "x") {
      el.inputXCookie.value = "";
      el.inputXAuth.value = "";
      el.formManualX.hidden = true;
    }
  }

  function hideNotice() {
    el.titleNotice.hidden = true;
    pendingAuthApp = null;
  }

  function showNotice(text, level = "info", authApp = null) {
    el.noticeText.textContent = text;
    el.titleNotice.classList.toggle("is-error", level === "error");
    pendingAuthApp = authApp || null;
    el.noticeAction.hidden = !pendingAuthApp;
    el.titleNotice.hidden = false;

    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(hideNotice, authApp ? 6500 : 2600);
  }

  function syncSettingsDom() {
    el.settingsPanel.hidden = !settingsOpen;
    el.stagePlaceholder.hidden = settingsOpen;
    el.btnMore.setAttribute("aria-pressed", String(settingsOpen));
    el.cardWeread.classList.toggle("is-highlighted", settingsOpen && highlightedApp === "weread");
    el.cardXiaoyuzhou.classList.toggle("is-highlighted", settingsOpen && highlightedApp === "xiaoyuzhou");
    el.cardX.classList.toggle("is-highlighted", settingsOpen && highlightedApp === "x");
    if (!settingsOpen) {
      highlightedApp = null;
      clearManualInputs();
    }
  }

  async function setSettingsOpen(open, focusApp) {
    settingsOpen = Boolean(open);
    highlightedApp = settingsOpen ? focusApp || null : null;
    syncSettingsDom();
    snapshot = await api.setModalOpen(settingsOpen);
    render();
  }

  function render() {
    if (!snapshot) return;

    if (typeof snapshot.modalOpen === "boolean" && snapshot.modalOpen !== settingsOpen) {
      settingsOpen = snapshot.modalOpen;
      syncSettingsDom();
    }

    const isLight = snapshot.theme === "light";
    el.html.setAttribute("data-theme", snapshot.theme);
    el.btnTheme.title = isLight ? "切换深色 (⌘⇧T)" : "切换浅色 (⌘⇧T)";
    el.btnTheme.setAttribute("aria-label", isLight ? "切换深色" : "切换浅色");

    el.sidebarRail.setAttribute("data-active", snapshot.activeApp);
    const rails = [
      [el.railWeread, "weread"],
      [el.railXiaoyuzhou, "xiaoyuzhou"],
      [el.railX, "x"],
    ];
    rails.forEach(([btn, app]) => {
      const active = snapshot.activeApp === app;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    el.btnPin.classList.toggle("is-active", snapshot.alwaysOnTop);
    el.btnPin.setAttribute("aria-pressed", String(snapshot.alwaysOnTop));
    el.btnPin.title = snapshot.alwaysOnTop ? "取消置顶 (⌘⇧P)" : "窗口置顶 (⌘⇧P)";

    const syncAccountCard = (loggedIn, badgeEl, loginBtn, logoutBtn, defaultLabel) => {
      badgeEl.textContent = loggedIn ? "已登录" : "未登录";
      badgeEl.classList.toggle("online", loggedIn);
      loginBtn.textContent = loggedIn ? "重新登录" : defaultLabel;
      loginBtn.classList.toggle("btn-primary", !loggedIn);
      loginBtn.classList.toggle("btn-subtle", loggedIn);
      loginBtn.hidden = false;
      logoutBtn.hidden = !loggedIn;
    };

    syncAccountCard(
      Boolean(snapshot.auth.weread),
      el.badgeWeread,
      el.btnLoginWeread,
      el.btnLogoutWeread,
      "扫码登录",
    );
    syncAccountCard(
      Boolean(snapshot.auth.xiaoyuzhou),
      el.badgeXiaoyuzhou,
      el.btnLoginXiaoyuzhou,
      el.btnLogoutXiaoyuzhou,
      "扫码 / 短信登录",
    );
    syncAccountCard(
      Boolean(snapshot.auth.x),
      el.badgeX,
      el.btnLoginX,
      el.btnLogoutX,
      "网页登录",
    );

    el.prefThemeDark.classList.toggle("active", !isLight);
    el.prefThemeLight.classList.toggle("active", isLight);
    el.prefShowImg.checked = snapshot.showImg;
    el.prefFontVal.textContent = String(snapshot.fontSize);
    el.prefFontDec.disabled = snapshot.fontSize <= 12;
    el.prefFontInc.disabled = snapshot.fontSize >= 24;
    el.prefAlwaysOnTop.checked = snapshot.alwaysOnTop;
    el.versionLabel.textContent = snapshot.appVersion ? ` · v${snapshot.appVersion}` : "";
  }

  async function runLogin(target) {
    const btn =
      target === "weread"
        ? el.btnLoginWeread
        : target === "xiaoyuzhou"
          ? el.btnLoginXiaoyuzhou
          : el.btnLoginX;
    btn.disabled = true;
    try {
      const result = await api.openLogin(target);
      if (result.ok) {
        snapshot = await api.getSnapshot();
        render();
      } else if (!result.canceled && result.error) {
        showNotice(result.error, "error");
      }
    } finally {
      btn.disabled = false;
    }
  }

  el.railWeread.addEventListener("click", async () => {
    hideNotice();
    snapshot = await api.switchApp("weread");
    render();
  });

  el.railXiaoyuzhou.addEventListener("click", async () => {
    hideNotice();
    snapshot = await api.switchApp("xiaoyuzhou");
    render();
  });

  el.railX.addEventListener("click", async () => {
    hideNotice();
    snapshot = await api.switchApp("x");
    render();
  });

  el.btnCloseSettings.addEventListener("click", () => {
    void setSettingsOpen(false);
  });

  el.noticeAction.addEventListener("click", () => {
    const target = pendingAuthApp || snapshot?.activeApp || "weread";
    hideNotice();
    void setSettingsOpen(true, target);
  });

  el.btnTheme.addEventListener("click", async () => {
    if (!snapshot) return;
    snapshot = await api.setTheme(snapshot.theme === "light" ? "dark" : "light");
    render();
  });

  el.btnPin.addEventListener("click", async () => {
    if (!snapshot) return;
    snapshot = await api.setAlwaysOnTop(!snapshot.alwaysOnTop);
    render();
    showNotice(snapshot.alwaysOnTop ? "已置顶" : "已取消置顶");
  });

  el.btnMore.addEventListener("click", () => {
    const rect = el.btnMore.getBoundingClientRect();
    void api.openQuickMenu({
      x: Math.round(rect.left),
      y: Math.round(rect.bottom + 6),
    });
  });

  el.btnLoginWeread.addEventListener("click", () => void runLogin("weread"));
  el.btnLoginXiaoyuzhou.addEventListener("click", () => void runLogin("xiaoyuzhou"));
  el.btnLoginX.addEventListener("click", () => void runLogin("x"));

  el.btnToggleManualX.addEventListener("click", () => {
    el.formManualX.hidden = !el.formManualX.hidden;
    if (!el.formManualX.hidden) el.inputXCookie.focus();
  });

  el.formManualX.addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await api.saveManualX({
      cookie: el.inputXCookie.value,
      authorization: el.inputXAuth.value,
    });
    if (!res.ok) {
      showNotice(res.error || "保存失败", "error");
      return;
    }
    clearManualInputs();
    snapshot = await api.getSnapshot();
    render();
  });

  el.btnLogoutWeread.addEventListener("click", async () => {
    const res = await api.clearAuth("weread");
    if (!res.ok) {
      showNotice(res.error || "退出登录失败", "error");
      return;
    }
    clearManualInputs("weread");
    if (res.snapshot) snapshot = res.snapshot;
    render();
  });

  el.btnLogoutXiaoyuzhou.addEventListener("click", async () => {
    const res = await api.clearAuth("xiaoyuzhou");
    if (!res.ok) {
      showNotice(res.error || "退出登录失败", "error");
      return;
    }
    clearManualInputs("xiaoyuzhou");
    if (res.snapshot) snapshot = res.snapshot;
    render();
  });

  el.btnLogoutX.addEventListener("click", async () => {
    const res = await api.clearAuth("x");
    if (!res.ok) {
      showNotice(res.error || "退出登录失败", "error");
      return;
    }
    clearManualInputs("x");
    if (res.snapshot) snapshot = res.snapshot;
    render();
  });

  el.prefThemeDark.addEventListener("click", async () => {
    snapshot = await api.setTheme("dark");
    render();
  });

  el.prefThemeLight.addEventListener("click", async () => {
    snapshot = await api.setTheme("light");
    render();
  });

  el.prefShowImg.addEventListener("change", async () => {
    snapshot = await api.setShowImg(el.prefShowImg.checked);
    render();
  });

  el.prefFontDec.addEventListener("click", async () => {
    if (!snapshot || snapshot.fontSize <= 12) return;
    snapshot = await api.setFontSize(snapshot.fontSize - 1);
    render();
  });

  el.prefFontInc.addEventListener("click", async () => {
    if (!snapshot || snapshot.fontSize >= 24) return;
    snapshot = await api.setFontSize(snapshot.fontSize + 1);
    render();
  });

  el.prefAlwaysOnTop.addEventListener("change", async () => {
    snapshot = await api.setAlwaysOnTop(el.prefAlwaysOnTop.checked);
    render();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && settingsOpen) {
      void setSettingsOpen(false);
    }
  });

  api.onSnapshot((next) => {
    snapshot = next;
    render();
  });

  api.onNotify((note) => {
    showNotice(note.text, note.level || "info", note.authApp || null);
  });

  api.onOpenSettings((focusApp) => {
    void setSettingsOpen(true, focusApp);
  });

  void api.getSnapshot().then((initial) => {
    snapshot = initial;
    render();
  });
})();
