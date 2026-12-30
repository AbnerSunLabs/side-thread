(() => {
  const api = window.touchfishShell;
  if (!api) return;

  const el = {
    html: document.documentElement,
    titleSection: document.getElementById("titleSection"),
    titleNotice: document.getElementById("titleNotice"),
    noticeText: document.getElementById("noticeText"),
    noticeAction: document.getElementById("noticeAction"),
    quickLoginBtn: document.getElementById("quickLoginBtn"),
    btnReload: document.getElementById("btnReload"),
    btnPin: document.getElementById("btnPin"),
    btnTheme: document.getElementById("btnTheme"),
    btnSettings: document.getElementById("btnSettings"),
    railWeread: document.getElementById("railWeread"),
    railX: document.getElementById("railX"),
    railSettings: document.getElementById("railSettings"),
    dotWeread: document.getElementById("dotWeread"),
    dotX: document.getElementById("dotX"),
    settingsPanel: document.getElementById("settingsPanel"),
    btnCloseSettings: document.getElementById("btnCloseSettings"),
    cardWeread: document.getElementById("cardWeread"),
    cardX: document.getElementById("cardX"),
    badgeWeread: document.getElementById("badgeWeread"),
    badgeX: document.getElementById("badgeX"),
    btnLoginWeread: document.getElementById("btnLoginWeread"),
    btnLoginX: document.getElementById("btnLoginX"),
    btnToggleManualWeread: document.getElementById("btnToggleManualWeread"),
    btnToggleManualX: document.getElementById("btnToggleManualX"),
    btnLogoutWeread: document.getElementById("btnLogoutWeread"),
    btnLogoutX: document.getElementById("btnLogoutX"),
    formManualWeread: document.getElementById("formManualWeread"),
    formManualX: document.getElementById("formManualX"),
    inputWereadCookie: document.getElementById("inputWereadCookie"),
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
    if (!target || target === "weread") {
      el.inputWereadCookie.value = "";
      el.formManualWeread.hidden = true;
    }
    if (!target || target === "x") {
      el.inputXCookie.value = "";
      el.inputXAuth.value = "";
      el.formManualX.hidden = true;
    }
  }

  function showNotice(text, level = "info", authApp = null) {
    el.noticeText.textContent = text;
    el.titleNotice.classList.toggle("is-error", level === "error");
    pendingAuthApp = authApp || null;
    el.noticeAction.hidden = !pendingAuthApp;
    el.titleNotice.hidden = false;

    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      el.titleNotice.hidden = true;
      pendingAuthApp = null;
    }, authApp ? 8000 : 3200);
  }

  function syncSettingsDom() {
    el.settingsPanel.hidden = !settingsOpen;
    el.btnSettings.setAttribute("aria-pressed", String(settingsOpen));
    el.railSettings.classList.toggle("active", settingsOpen);
    el.cardWeread.classList.toggle("is-highlighted", settingsOpen && highlightedApp === "weread");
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

    // 同步主进程 modalOpen（例如通过菜单或快捷键切换应用时自动收起设置面板）
    if (typeof snapshot.modalOpen === "boolean" && snapshot.modalOpen !== settingsOpen) {
      settingsOpen = snapshot.modalOpen;
      syncSettingsDom();
    }

    const isLight = snapshot.theme === "light";
    el.html.setAttribute("data-theme", snapshot.theme);
    el.btnTheme.title = isLight ? "切换深色 (⌘⇧T)" : "切换浅色 (⌘⇧T)";
    el.btnTheme.setAttribute("aria-label", isLight ? "切换深色" : "切换浅色");

    el.titleSection.textContent =
      snapshot.activeApp === "weread" ? "微信读书" : "X";

    el.railWeread.classList.toggle("active", !settingsOpen && snapshot.activeApp === "weread");
    el.railX.classList.toggle("active", !settingsOpen && snapshot.activeApp === "x");

    el.dotWeread.classList.toggle("online", snapshot.auth.weread);
    el.dotX.classList.toggle("online", snapshot.auth.x);

    const activeAuthed = snapshot.auth[snapshot.activeApp];
    el.quickLoginBtn.hidden = activeAuthed;
    el.quickLoginBtn.textContent = "登录";
    el.quickLoginBtn.title =
      snapshot.activeApp === "weread" ? "登录微信读书" : "登录 X";

    el.btnPin.classList.toggle("is-active", snapshot.alwaysOnTop);
    el.btnPin.setAttribute("aria-pressed", String(snapshot.alwaysOnTop));

    el.badgeWeread.textContent = snapshot.auth.weread ? "已登录" : "未登录";
    el.badgeWeread.classList.toggle("online", snapshot.auth.weread);
    el.btnLogoutWeread.hidden = !snapshot.auth.weread;

    el.badgeX.textContent = snapshot.auth.x ? "已登录" : "未登录";
    el.badgeX.classList.toggle("online", snapshot.auth.x);
    el.btnLogoutX.hidden = !snapshot.auth.x;

    el.prefThemeDark.classList.toggle("active", !isLight);
    el.prefThemeLight.classList.toggle("active", isLight);
    el.prefShowImg.checked = snapshot.showImg;
    el.prefFontVal.textContent = String(snapshot.fontSize);
    el.prefFontDec.disabled = snapshot.fontSize <= 12;
    el.prefFontInc.disabled = snapshot.fontSize >= 24;
    el.prefAlwaysOnTop.checked = snapshot.alwaysOnTop;
    el.versionLabel.textContent = snapshot.appVersion ? `版本 v${snapshot.appVersion}` : "";
  }

  async function runLogin(target) {
    const btn = target === "weread" ? el.btnLoginWeread : el.btnLoginX;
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
    snapshot = await api.switchApp("weread");
    render();
  });

  el.railX.addEventListener("click", async () => {
    snapshot = await api.switchApp("x");
    render();
  });

  el.btnSettings.addEventListener("click", () => {
    void setSettingsOpen(!settingsOpen);
  });

  el.railSettings.addEventListener("click", () => {
    void setSettingsOpen(!settingsOpen);
  });

  el.btnCloseSettings.addEventListener("click", () => {
    void setSettingsOpen(false);
  });

  el.quickLoginBtn.addEventListener("click", () => {
    if (!snapshot) return;
    void setSettingsOpen(true, snapshot.activeApp);
  });

  el.noticeAction.addEventListener("click", () => {
    const target = pendingAuthApp || snapshot?.activeApp || "weread";
    el.titleNotice.hidden = true;
    void setSettingsOpen(true, target);
  });

  el.btnReload.addEventListener("click", () => {
    void api.reloadActiveView();
    showNotice("正在刷新当前页面…");
  });

  el.btnPin.addEventListener("click", async () => {
    if (!snapshot) return;
    snapshot = await api.setAlwaysOnTop(!snapshot.alwaysOnTop);
    render();
    showNotice(snapshot.alwaysOnTop ? "窗口已置顶" : "已取消窗口置顶");
  });

  el.btnTheme.addEventListener("click", async () => {
    if (!snapshot) return;
    snapshot = await api.setTheme(snapshot.theme === "light" ? "dark" : "light");
    render();
  });

  el.btnLoginWeread.addEventListener("click", () => void runLogin("weread"));
  el.btnLoginX.addEventListener("click", () => void runLogin("x"));

  el.btnToggleManualWeread.addEventListener("click", () => {
    el.formManualWeread.hidden = !el.formManualWeread.hidden;
    if (!el.formManualWeread.hidden) el.inputWereadCookie.focus();
  });

  el.btnToggleManualX.addEventListener("click", () => {
    el.formManualX.hidden = !el.formManualX.hidden;
    if (!el.formManualX.hidden) el.inputXCookie.focus();
  });

  el.formManualWeread.addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await api.saveManualWeread(el.inputWereadCookie.value);
    if (!res.ok) {
      showNotice(res.error || "保存失败", "error");
      return;
    }
    clearManualInputs();
    snapshot = await api.getSnapshot();
    render();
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
      showNotice(res.error || "清除登录状态失败", "error");
      return;
    }
    clearManualInputs("weread");
    if (res.snapshot) snapshot = res.snapshot;
    render();
  });

  el.btnLogoutX.addEventListener("click", async () => {
    const res = await api.clearAuth("x");
    if (!res.ok) {
      showNotice(res.error || "清除登录状态失败", "error");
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
