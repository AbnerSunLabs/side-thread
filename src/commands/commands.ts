/*
 * @Author: YangLiwei
 * @Date: 2022-05-24 16:18:31
 * @LastEditTime: 2026-08-06 09:47:00
 * @LastEditors: YangLiwei 1280426581@qq.com
 * @FilePath: \side-thread\src\commands\commands.ts
 * @Description:
 */
import { commands } from "vscode";
import { setConfigByKey } from "../core/config";
import * as vscode from "vscode";
import { showInfo } from "../utils/errorMessage";

// 打开设置
export const openSetting = commands.registerCommand(
  "sidethread.openConfigPage",
  () => {
    commands.executeCommand(
      "workbench.action.openSettings",
      "@ext:ylw.side-thread",
    );
  },
);

export const setXiaoyuzhouTokenCommand = () => {
  return vscode.commands.registerCommand(
    "sidethread.setXiaoyuzhouToken",
    async () => {
      const accessToken = await vscode.window.showInputBox({
        prompt: "请输入小宇宙 Access Token",
        placeHolder: "x-jike-access-token",
        password: true,
        ignoreFocusOut: true,
      });
      if (accessToken === undefined) return;

      const refreshToken = await vscode.window.showInputBox({
        prompt: "请输入小宇宙 Refresh Token",
        placeHolder: "x-jike-refresh-token",
        password: true,
        ignoreFocusOut: true,
      });
      if (refreshToken === undefined) return;

      await setConfigByKey("xiaoyuzhouAccessToken", accessToken.trim());
      await setConfigByKey("xiaoyuzhouRefreshToken", refreshToken.trim());
      await showInfo("小宇宙 Token 设置成功，打开视图即可使用");
    },
  );
};

export const setXTokenCommand = () => {
  return vscode.commands.registerCommand(
    "sidethread.setXToken",
    async () => {
      const xCookie = await vscode.window.showInputBox({
        prompt: "请输入 X 的 Cookie（包含 ct0 字段即可，无需额外设置 csrf-token）",
        placeHolder: "请输入 X 的 Cookie",
        password: true,
        ignoreFocusOut: true,
      });
      if (xCookie === undefined) return false;
      const trimmedCookie = xCookie.trim();
      if (!trimmedCookie) {
        await showInfo("Cookie 不能为空");
        return false;
      }

      // 验证 cookie 中包含 ct0
      const ct0Match = trimmedCookie.match(/(?:^|;\s*)ct0=([^;]+)/);
      if (!ct0Match) {
        await showInfo("Cookie 中未找到 ct0 字段，请确保 Cookie 完整！");
        return false;
      }

      const xAuthorization = await vscode.window.showInputBox({
        prompt: "请输入 X 的 Authorization (Bearer Token)",
        placeHolder: "Bearer ...",
        password: true,
        ignoreFocusOut: true,
      });
      if (xAuthorization === undefined) return false;
      const trimmedAuthorization = xAuthorization.trim();
      if (!trimmedAuthorization) {
        await showInfo("Authorization 不能为空");
        return false;
      }

      await setConfigByKey("xCookie", trimmedCookie);
      await setConfigByKey("xAuthorization", trimmedAuthorization);
      await showInfo("X 凭据设置成功，ct0 已自动提取为 csrf-token！");
      return true;
    },
  );
};
