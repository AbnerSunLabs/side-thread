import { app, Menu, type MenuItemConstructorOptions } from "electron";
import type { DesktopAppId } from "./secretStore";

export interface MenuActions {
  switchApp: (target: DesktopAppId) => void;
  toggleTheme: () => void;
  toggleAlwaysOnTop: () => void;
  reloadActive: () => void;
  adjustFontSize: (delta: number) => void;
  openSettings: (focusApp?: DesktopAppId) => void;
  openLogin: (target: DesktopAppId) => void;
  xiaoyuzhouPlayPause: () => void;
  xiaoyuzhouNextEpisode: () => void;
}

export function installAppMenu(actions: MenuActions) {
  const isMac = process.platform === "darwin";

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" as const, label: "关于 TouchFish" },
              { type: "separator" as const },
              {
                label: "账号与偏好设置…",
                accelerator: "CmdOrCtrl+,",
                click: () => actions.openSettings(),
              },
              { type: "separator" as const },
              { role: "hide" as const, label: "隐藏 TouchFish" },
              { role: "hideOthers" as const, label: "隐藏其他" },
              { role: "unhide" as const, label: "全部显示" },
              { type: "separator" as const },
              { role: "quit" as const, label: "退出 TouchFish" },
            ],
          },
        ]
      : []),
    {
      label: "编辑",
      submenu: [
        { role: "undo", label: "撤销" },
        { role: "redo", label: "重做" },
        { type: "separator" },
        { role: "cut", label: "剪切" },
        { role: "copy", label: "复制" },
        { role: "paste", label: "粘贴" },
        { role: "selectAll", label: "全选" },
      ],
    },
    {
      label: "视图",
      submenu: [
        {
          label: "切换到微信读书",
          accelerator: "CmdOrCtrl+1",
          click: () => actions.switchApp("weread"),
        },
        {
          label: "切换到小宇宙",
          accelerator: "CmdOrCtrl+2",
          click: () => actions.switchApp("xiaoyuzhou"),
        },
        {
          label: "切换到 X",
          accelerator: "CmdOrCtrl+3",
          click: () => actions.switchApp("x"),
        },
        { type: "separator" },
        {
          label: "小宇宙播放 / 暂停",
          click: () => actions.xiaoyuzhouPlayPause(),
        },
        {
          label: "小宇宙下一集",
          click: () => actions.xiaoyuzhouNextEpisode(),
        },
        { type: "separator" },
        {
          label: "切换深色 / 浅色",
          accelerator: "CmdOrCtrl+Shift+T",
          click: () => actions.toggleTheme(),
        },
        {
          label: "窗口置顶开关",
          accelerator: "CmdOrCtrl+Shift+P",
          click: () => actions.toggleAlwaysOnTop(),
        },
        {
          label: "刷新当前页面",
          accelerator: "CmdOrCtrl+R",
          click: () => actions.reloadActive(),
        },
        { type: "separator" },
        {
          label: "加大字号",
          accelerator: "CmdOrCtrl+=",
          click: () => actions.adjustFontSize(1),
        },
        {
          label: "减小字号",
          accelerator: "CmdOrCtrl+-",
          click: () => actions.adjustFontSize(-1),
        },
      ],
    },
    {
      label: "账号",
      submenu: [
        {
          label: "登录微信读书",
          click: () => actions.openLogin("weread"),
        },
        {
          label: "登录小宇宙",
          click: () => actions.openLogin("xiaoyuzhou"),
        },
        {
          label: "登录 X",
          click: () => actions.openLogin("x"),
        },
        { type: "separator" },
        {
          label: "打开账号管理",
          click: () => actions.openSettings(),
        },
      ],
    },
    {
      label: "窗口",
      submenu: [
        { role: "close", label: "关闭窗口" },
        { role: "minimize", label: "最小化" },
        { role: "zoom", label: "缩放" },
        ...(isMac
          ? [{ type: "separator" as const }, { role: "front" as const, label: "前置全部窗口" }]
          : []),
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
