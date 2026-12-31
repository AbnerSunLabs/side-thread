(() => {
  const api = window.touchfishShell;
  if (!api) return;

  const el = {
    html: document.documentElement,
    glassCapsule: document.getElementById("glassCapsule"),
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
    formXiaoyuzhouSms: document.getElementById("formXiaoyuzhouSms"),
    inputXyzPhone: document.getElementById("inputXyzPhone"),
    inputXyzCode: document.getElementById("inputXyzCode"),
    btnSendXyzCode: document.getElementById("btnSendXyzCode"),
    btnSubmitXyzLogin: document.getElementById("btnSubmitXyzLogin"),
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
  let xyzCountdown = 0;
  let xyzCountdownTimer = null;

  function clearManualInputs(target) {
    if (!target || target === "x") {
      el.inputXCookie.value = "";
      el.inputXAuth.value = "";
      el.formManualX.hidden = true;
    }
    if (!target || target === "xiaoyuzhou") {
      el.inputXyzPhone.value = "";
      el.inputXyzCode.value = "";
      el.formXiaoyuzhouSms.hidden = true;
    }
  }

  function hideNotice() {
    el.titleNotice.hidden = true;
    el.glassCapsule.classList.remove("is-suppressed");
    pendingAuthApp = null;
  }

  function showNotice(text, level = "info", authApp = null) {
    el.noticeText.textContent = text;
    el.titleNotice.classList.toggle("is-error", level === "error");
    pendingAuthApp = authApp || null;
    el.noticeAction.hidden = !pendingAuthApp;
    el.titleNotice.hidden = false;
    el.glassCapsule.classList.add("is-suppressed");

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

    el.glassCapsule.setAttribute("data-active", snapshot.activeApp);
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

    el.badgeWeread.textContent = snapshot.auth.weread ? "已登录" : "未登录";
    el.badgeWeread.classList.toggle("online", snapshot.auth.weread);
    el.btnLogoutWeread.hidden = !snapshot.auth.weread;

    const xyzLoggedIn = Boolean(snapshot.auth.xiaoyuzhou);
    el.badgeXiaoyuzhou.textContent = xyzLoggedIn
      ? snapshot.auth.xiaoyuzhouNickname || "已登录"
      : "未登录";
    el.badgeXiaoyuzhou.classList.toggle("online", xyzLoggedIn);
    el.btnLogoutXiaoyuzhou.hidden = !xyzLoggedIn;
    el.btnLoginXiaoyuzhou.hidden = xyzLoggedIn;
    if (xyzLoggedIn) el.formXiaoyuzhouSms.hidden = true;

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
    el.versionLabel.textContent = snapshot.appVersion ? ` · v${snapshot.appVersion}` : "";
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
  el.btnLoginX.addEventListener("click", () => void runLogin("x"));

  el.btnLoginXiaoyuzhou.addEventListener("click", () => {
    el.formXiaoyuzhouSms.hidden = !el.formXiaoyuzhouSms.hidden;
    if (!el.formXiaoyuzhouSms.hidden) el.inputXyzPhone.focus();
  });

  el.btnSendXyzCode.addEventListener("click", async () => {
    const phone = el.inputXyzPhone.value.replace(/\D/g, "").slice(0, 11);
    el.inputXyzPhone.value = phone;
    if (phone.length !== 11) {
      showNotice("请输入正确的 11 位手机号", "error");
      return;
    }
    el.btnSendXyzCode.disabled = true;
    try {
      const res = await api.sendXiaoyuzhouCode(phone);
      if (!res.ok) {
        showNotice(res.error || "验证码发送失败，请稍后重试", "error");
        el.btnSendXyzCode.disabled = false;
        return;
      }
      showNotice("验证码已发送");
      xyzCountdown = 60;
      el.btnSendXyzCode.textContent = `${xyzCountdown}s`;
      if (xyzCountdownTimer) clearInterval(xyzCountdownTimer);
      xyzCountdownTimer = setInterval(() => {
        xyzCountdown -= 1;
        if (xyzCountdown <= 0) {
          clearInterval(xyzCountdownTimer);
          xyzCountdownTimer = null;
          el.btnSendXyzCode.disabled = false;
          el.btnSendXyzCode.textContent = "获取验证码";
          return;
        }
        el.btnSendXyzCode.textContent = `${xyzCountdown}s`;
      }, 1000);
    } catch {
      el.btnSendXyzCode.disabled = false;
      showNotice("验证码发送失败，请稍后重试", "error");
    }
  });

  el.formXiaoyuzhouSms.addEventListener("submit", async (e) => {
    e.preventDefault();
    const phone = el.inputXyzPhone.value.replace(/\D/g, "").slice(0, 11);
    const code = el.inputXyzCode.value.replace(/\D/g, "").slice(0, 6);
    el.btnSubmitXyzLogin.disabled = true;
    try {
      const res = await api.loginXiaoyuzhouSms(phone, code);
      if (!res.ok) {
        showNotice(res.error || "登录失败", "error");
        return;
      }
      clearManualInputs("xiaoyuzhou");
      if (res.snapshot) snapshot = res.snapshot;
      else snapshot = await api.getSnapshot();
      render();
    } finally {
      el.btnSubmitXyzLogin.disabled = false;
    }
  });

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
