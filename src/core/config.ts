import * as vscode from 'vscode';

const CONFIG_SECTION = 'sidethread';
const LEGACY_CONFIG_SECTION = 'touchfish';

const MIGRATE_KEYS = [
  'showImg',
  'fontSize',
  'xiaoyuzhouAccessToken',
  'xiaoyuzhouRefreshToken',
  'xiaoyuzhouUserInfo',
  'xiaoyuzhouDeviceId',
  'xiaoyuzhouStatusBarShowLyric',
  'enableXiaoyuzhou',
  'enableWeread',
  'wereadCookie',
  'enableX',
  'xCookie',
  'xAuthorization',
] as const;

const X_SECRET_KEYS = new Set(['xCookie', 'xAuthorization']);

let migratePromise: Promise<void> | undefined;

export const setConfigByKey = async (key: string, value: string) => {
  const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
  // 使用全局配置 (true = 全局)
  await cfg.update(key, value, true);
};

export const getConfigByKey = (key: string): string | undefined => {
  const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
  if (X_SECRET_KEYS.has(key)) {
    // X 凭证只认用户级全局值，避免工作区配置覆盖当前账号
    const inspected = cfg.inspect<string>(key);
    const value = inspected?.globalValue;
    return typeof value === 'string' ? value : undefined;
  }
  // 优先检查工作区配置，如果没有则使用全局配置
  return cfg.get(key) as string | undefined;
};

/** 将旧版 touchfish.* 全局配置拷到 sidethread.*，已有新值则不覆盖 */
export const migrateLegacyTouchfishSettings = async () => {
  const oldCfg = vscode.workspace.getConfiguration(LEGACY_CONFIG_SECTION);
  const newCfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
  for (const key of MIGRATE_KEYS) {
    const oldInspect = oldCfg.inspect(key);
    const newInspect = newCfg.inspect(key);
    const oldVal = oldInspect?.globalValue;
    if (oldVal === undefined) continue;
    if (newInspect?.globalValue !== undefined) continue;
    await newCfg.update(key, oldVal, true);
  }
};

export const ensureLegacySettingsMigrated = () => {
  if (!migratePromise) {
    migratePromise = migrateLegacyTouchfishSettings().catch((error) => {
      // 迁移失败不能把拒绝结果缓存到整个扩展会话，否则纠正设置后仍无法加载 X
      migratePromise = undefined;
      throw error;
    });
  }
  return migratePromise;
};
