import {
  createLoginQrcode,
  getDiscoveryFeed,
  getEpisodeDetail,
  getEpisodeList,
  getEpisodeTranscript,
  getGlobalCredential,
  getInboxList,
  getPilotDiscoveryList,
  getPodcastDetail,
  getSubscriptions,
  getTopList,
  loginWithSms,
  onTokenRefreshed,
  pollLoginQrcode,
  searchPodcasts,
  sendSmsCode,
  setGlobalCredential,
  updateSubscription,
  type XiaoyuzhouCredential,
  type XiaoyuzhouUserInfo,
} from "../../../src/api/xiaoyuzhou";
import { getDeviceId } from "../../../src/api/xiaoyuzhouShared";
import { sanitizeErrorMessage, type WebviewMessage } from "./wereadService";

export interface XiaoyuzhouAuthSnapshot {
  credential: XiaoyuzhouCredential | null;
  userInfo: XiaoyuzhouUserInfo | null;
  deviceId: string | null;
}

export interface XiaoyuzhouApiClient {
  createLoginQrcode: typeof createLoginQrcode;
  pollLoginQrcode: typeof pollLoginQrcode;
  sendSmsCode: typeof sendSmsCode;
  loginWithSms: typeof loginWithSms;
  getDiscoveryFeed: typeof getDiscoveryFeed;
  getInboxList: typeof getInboxList;
  getPilotDiscoveryList: typeof getPilotDiscoveryList;
  getTopList: typeof getTopList;
  searchPodcasts: typeof searchPodcasts;
  getPodcastDetail: typeof getPodcastDetail;
  getEpisodeList: typeof getEpisodeList;
  getEpisodeDetail: typeof getEpisodeDetail;
  getSubscriptions: typeof getSubscriptions;
  getEpisodeTranscript: typeof getEpisodeTranscript;
  updateSubscription: typeof updateSubscription;
}

const DEFAULT_API: XiaoyuzhouApiClient = {
  createLoginQrcode,
  pollLoginQrcode,
  sendSmsCode,
  loginWithSms,
  getDiscoveryFeed,
  getInboxList,
  getPilotDiscoveryList,
  getTopList,
  searchPodcasts,
  getPodcastDetail,
  getEpisodeList,
  getEpisodeDetail,
  getSubscriptions,
  getEpisodeTranscript,
  updateSubscription,
};

export interface XiaoyuzhouServiceDeps {
  getAuthState: () => XiaoyuzhouAuthSnapshot;
  saveAuthState: (
    credential: XiaoyuzhouCredential,
    userInfo: XiaoyuzhouUserInfo | null,
    deviceId?: string,
  ) => void;
  clearAuthState: () => void;
  postMessage: (message: WebviewMessage) => void;
  notify: (text: string, level?: "info" | "error") => void;
  onAuthRequired: (reason?: string) => void;
  onAuthChanged?: () => void;
  onWebviewLogout?: () => void;
  onOpenWebLogin?: () => Promise<{ ok: boolean; canceled?: boolean; error?: string }>;
  onPlayingStatus?: (status: { title: string; isPlaying: boolean }) => void;
  beforeRequest?: () => Promise<void>;
  api?: Partial<XiaoyuzhouApiClient>;
}

function sanitizeApiResult<T>(result: { code: number; message?: string; data: T }): {
  code: number;
  message?: string;
  data: T;
} {
  if (!result.message) return result;
  return { ...result, message: sanitizeErrorMessage(result.message) };
}

export class XiaoyuzhouDesktopService {
  private readonly api: XiaoyuzhouApiClient;
  private authState: XiaoyuzhouAuthSnapshot = {
    credential: null,
    userInfo: null,
    deviceId: null,
  };
  private accountEpoch = 0;
  private isPlaying = false;
  private currentTitle = "";

  constructor(private readonly deps: XiaoyuzhouServiceDeps) {
    this.api = { ...DEFAULT_API, ...(deps.api || {}) };
    this.syncAuthState();
    onTokenRefreshed((credential, previousCredential) => {
      // 仅当刷新来源凭据与当前活跃账号一致时才持久化，避免并发旧请求或切号后互相覆盖
      const active = this.authState.credential;
      if (
        !active ||
        active.refreshToken !== previousCredential.refreshToken ||
        active.accessToken !== previousCredential.accessToken
      ) {
        setGlobalCredential(active);
        return;
      }
      void this.persistRefreshedCredential(credential, this.accountEpoch);
    });
  }

  public getPlayingStatus() {
    return { title: this.currentTitle, isPlaying: this.isPlaying };
  }

  public resetAccountEpoch() {
    this.accountEpoch += 1;
  }

  public syncAuthState() {
    const saved = this.deps.getAuthState();
    if (saved.credential?.accessToken && saved.credential.refreshToken) {
      const deviceId =
        saved.deviceId || getDeviceId(saved.credential.refreshToken || saved.credential.accessToken);
      this.authState = {
        credential: saved.credential,
        userInfo: saved.userInfo,
        deviceId,
      };
      setGlobalCredential(saved.credential);
    } else {
      this.authState = { credential: null, userInfo: null, deviceId: null };
      setGlobalCredential(null);
    }
    this.notifyAuthState();
  }

  public async createLoginQrcode() {
    if (this.deps.beforeRequest) {
      await this.deps.beforeRequest();
    }
    return sanitizeApiResult(await this.api.createLoginQrcode());
  }

  public async pollLoginQrcode(id: string) {
    const epoch = this.accountEpoch;
    if (this.deps.beforeRequest) {
      await this.deps.beforeRequest();
    }
    const result = await this.api.pollLoginQrcode(id);
    if (epoch !== this.accountEpoch) {
      return { code: -1, message: "账号已切换，请重试", data: null };
    }
    if (result.code === 0 && result.data?.status === "CONFIRMED" && result.data.credential) {
      this.accountEpoch += 1;
      this.commitLogin(result.data.credential, result.data.userInfo ?? null);
    }
    return sanitizeApiResult(result);
  }

  public async sendSmsCode(phoneNumber: string, areaCode = "+86") {
    if (this.deps.beforeRequest) {
      await this.deps.beforeRequest();
    }
    return sanitizeApiResult(await this.api.sendSmsCode(phoneNumber, areaCode));
  }

  public async loginWithSms(phoneNumber: string, verifyCode: string, areaCode = "+86") {
    const epoch = this.accountEpoch;
    if (this.deps.beforeRequest) {
      await this.deps.beforeRequest();
    }
    const result = await this.api.loginWithSms(phoneNumber, verifyCode, areaCode);
    if (epoch !== this.accountEpoch) {
      return { code: -1, message: "账号已切换，请重试", data: null };
    }
    if (result.code === 0 && result.data) {
      this.accountEpoch += 1;
      this.commitLogin(result.data.credential, result.data.userInfo);
    }
    return sanitizeApiResult(result);
  }

  public syncClearedAuth() {
    this.accountEpoch += 1;
    this.authState = { credential: null, userInfo: null, deviceId: null };
    this.isPlaying = false;
    this.currentTitle = "";
    setGlobalCredential(null);
    this.pause();
    this.notifyAuthState();
  }

  public logout() {
    this.accountEpoch += 1;
    this.authState = { credential: null, userInfo: null, deviceId: null };
    this.isPlaying = false;
    this.currentTitle = "";
    setGlobalCredential(null);
    this.deps.clearAuthState();
    this.pause();
    this.notifyAuthState();
    this.deps.onAuthChanged?.();
  }

  public sendPlayPauseCommand() {
    this.deps.postMessage({
      command: "XIAOYUZHOU_PLAY_PAUSE_COMMAND",
      payload: true,
    });
  }

  public sendNextEpisodeCommand() {
    this.deps.postMessage({
      command: "XIAOYUZHOU_PLAY_NEXT_COMMAND",
      payload: true,
    });
  }

  public pause() {
    this.deps.postMessage({
      command: "XIAOYUZHOU_PAUSE_COMMAND",
      payload: true,
    });
  }

  public async handleMessage(message: WebviewMessage) {
    const { command = "", payload, uuid } = message;
    const epoch = this.accountEpoch;

    try {
      switch (command) {
        case "XIAOYUZHOU_CREATE_LOGIN_QR": {
          const result = await this.createLoginQrcode();
          this.postReply(epoch, {
            command: "XIAOYUZHOU_CREATE_LOGIN_QR_RESULT",
            payload: result,
            uuid,
          });
          break;
        }

        case "XIAOYUZHOU_POLL_LOGIN_QR": {
          const result = await this.pollLoginQrcode(String(payload?.id || ""));
          const safePayload =
            result.code === 0 && result.data
              ? {
                  code: 0,
                  data: {
                    status: result.data.status,
                    ...(result.data.userInfo ? { userInfo: result.data.userInfo } : {}),
                  },
                }
              : { code: result.code, message: result.message, data: null };
          // 扫码确认后会递增 epoch，回包必须发给当前页面，且绝不回传原始令牌
          this.deps.postMessage({
            command: "XIAOYUZHOU_POLL_LOGIN_QR_RESULT",
            payload: safePayload,
            uuid,
          });
          break;
        }

        case "XIAOYUZHOU_OPEN_WEB_LOGIN": {
          if (!this.deps.onOpenWebLogin) {
            this.postReply(epoch, {
              command: "XIAOYUZHOU_OPEN_WEB_LOGIN_RESULT",
              payload: { code: -1, message: "当前暂不支持网页登录", data: null },
              uuid,
            });
            break;
          }
          const result = await this.deps.onOpenWebLogin();
          this.deps.postMessage({
            command: "XIAOYUZHOU_OPEN_WEB_LOGIN_RESULT",
            payload: result.ok
              ? { code: 0, data: { ok: true } }
              : {
                  code: result.canceled ? 1 : -1,
                  message: result.canceled ? "" : result.error || "登录失败，请稍后重试",
                  data: { canceled: Boolean(result.canceled) },
                },
            uuid,
          });
          break;
        }

        case "XIAOYUZHOU_SEND_CODE": {
          const result = await this.sendSmsCode(
            String(payload?.phoneNumber || ""),
            String(payload?.areaCode || "+86"),
          );
          this.postReply(epoch, {
            command: "XIAOYUZHOU_SEND_CODE_RESULT",
            payload: result,
            uuid,
          });
          break;
        }

        case "XIAOYUZHOU_LOGIN_WITH_SMS": {
          const result = await this.loginWithSms(
            String(payload?.phoneNumber || ""),
            String(payload?.verifyCode || ""),
            String(payload?.areaCode || "+86"),
          );
          // 令牌仅保留在主进程钥匙串中，绝不回传前端渲染层
          const safePayload =
            result.code === 0 && result.data
              ? { code: 0, data: { userInfo: result.data.userInfo } }
              : { code: result.code, message: result.message, data: null };
          // 登录成功会递增 epoch，回包必须发给当前页面，不能按登录前的旧代次丢弃
          this.deps.postMessage({
            command: "XIAOYUZHOU_LOGIN_WITH_SMS_RESULT",
            payload: safePayload,
            uuid,
          });
          break;
        }

        case "XIAOYUZHOU_GET_USER_INFO": {
          this.postReply(epoch, {
            command: "XIAOYUZHOU_GET_USER_INFO_RESULT",
            payload: {
              code: 0,
              data: {
                isLoggedIn: Boolean(
                  this.authState.credential?.accessToken && this.authState.credential.refreshToken,
                ),
                userInfo: this.authState.userInfo,
              },
            },
            uuid,
          });
          break;
        }

        case "XIAOYUZHOU_LOGOUT": {
          try {
            this.logout();
            this.deps.postMessage({
              command: "XIAOYUZHOU_LOGOUT_RESULT",
              payload: { code: 0, data: true },
              uuid,
            });
            this.deps.onWebviewLogout?.();
          } catch (error) {
            this.deps.postMessage({
              command: "XIAOYUZHOU_LOGOUT_RESULT",
              payload: {
                code: -1,
                message: sanitizeErrorMessage(error, "退出登录失败"),
                data: false,
              },
              uuid,
            });
          }
          break;
        }

        case "XIAOYUZHOU_GET_DISCOVERY_FEED": {
          await this.runAuthed(epoch, uuid, command, () =>
            this.api.getDiscoveryFeed(payload?.loadMoreKey, this.authState.credential),
          );
          break;
        }

        case "XIAOYUZHOU_GET_INBOX_LIST": {
          await this.runAuthed(epoch, uuid, command, () =>
            this.api.getInboxList(payload?.loadMoreKey || null, this.authState.credential),
          );
          break;
        }

        case "XIAOYUZHOU_GET_PILOT_DISCOVERY_LIST": {
          await this.runAuthed(epoch, uuid, command, () =>
            this.api.getPilotDiscoveryList(this.authState.credential),
          );
          break;
        }

        case "XIAOYUZHOU_GET_TOP_LIST": {
          await this.runAuthed(epoch, uuid, command, () =>
            this.api.getTopList(payload?.category || "HOT", this.authState.credential),
          );
          break;
        }

        case "XIAOYUZHOU_SEARCH_PODCASTS": {
          await this.runAuthed(epoch, uuid, command, () =>
            this.api.searchPodcasts(
              String(payload?.keyword || ""),
              payload?.loadMoreKey,
              this.authState.credential,
            ),
          );
          break;
        }

        case "XIAOYUZHOU_GET_PODCAST_DETAIL": {
          await this.runAuthed(epoch, uuid, command, () =>
            this.api.getPodcastDetail(String(payload?.pid || ""), this.authState.credential),
          );
          break;
        }

        case "XIAOYUZHOU_GET_EPISODE_LIST": {
          await this.runAuthed(epoch, uuid, command, () =>
            this.api.getEpisodeList(
              String(payload?.pid || ""),
              payload?.order || "desc",
              payload?.loadMoreKey,
              this.authState.credential,
            ),
          );
          break;
        }

        case "XIAOYUZHOU_GET_EPISODE_DETAIL": {
          await this.runAuthed(epoch, uuid, command, () =>
            this.api.getEpisodeDetail(String(payload?.eid || ""), this.authState.credential),
          );
          break;
        }

        case "XIAOYUZHOU_GET_SUBSCRIPTIONS": {
          await this.runAuthed(epoch, uuid, command, () =>
            this.api.getSubscriptions(payload?.loadMoreKey || null, this.authState.credential),
          );
          break;
        }

        case "XIAOYUZHOU_GET_EPISODE_TRANSCRIPT": {
          const { eid, mediaId } = payload || {};
          await this.runAuthed(
            epoch,
            uuid,
            command,
            () => this.api.getEpisodeTranscript(eid, mediaId, this.authState.credential),
            false,
          );
          break;
        }

        case "XIAOYUZHOU_UPDATE_SUBSCRIPTION": {
          await this.runAuthed(epoch, uuid, command, () =>
            this.api.updateSubscription(
              String(payload?.pid || ""),
              payload?.mode || "ON",
              this.authState.credential,
            ),
          );
          break;
        }

        case "XIAOYUZHOU_UPDATE_PLAYING_STATUS": {
          const { title, isPlaying } = payload || {};
          this.isPlaying = Boolean(isPlaying);
          this.currentTitle = typeof title === "string" ? title : "";
          this.deps.onPlayingStatus?.({
            title: this.currentTitle,
            isPlaying: this.isPlaying,
          });
          break;
        }

        default:
          break;
      }
    } catch (error: unknown) {
      this.postReply(epoch, {
        command: `${command}_RESULT`,
        payload: {
          code: -1,
          message: sanitizeErrorMessage(error, "请求失败"),
        },
        uuid,
      });
    }
  }

  private commitLogin(credential: XiaoyuzhouCredential, userInfo: XiaoyuzhouUserInfo | null) {
    const deviceId = this.authState.deviceId || getDeviceId(credential.refreshToken);
    this.authState = { credential, userInfo, deviceId };
    setGlobalCredential(credential);
    this.deps.saveAuthState(credential, userInfo, deviceId);
    this.notifyAuthState();
    this.deps.onAuthChanged?.();
  }

  private async persistRefreshedCredential(
    credential: XiaoyuzhouCredential,
    epoch: number,
  ) {
    if (epoch !== this.accountEpoch) return;
    if (!this.authState.credential) return;
    if (
      credential.accessToken === this.authState.credential.accessToken &&
      credential.refreshToken === this.authState.credential.refreshToken
    ) {
      return;
    }
    const latest = getGlobalCredential();
    if (
      latest &&
      (latest.accessToken !== credential.accessToken || latest.refreshToken !== credential.refreshToken)
    ) {
      return;
    }
    this.authState = {
      ...this.authState,
      credential,
      deviceId: this.authState.deviceId || getDeviceId(credential.refreshToken),
    };
    this.deps.saveAuthState(credential, this.authState.userInfo, this.authState.deviceId || undefined);
    this.notifyAuthState();
    this.deps.onAuthChanged?.();
  }

  private async persistLatestIfNeeded(epoch: number) {
    const latest = getGlobalCredential();
    if (!latest) return;
    await this.persistRefreshedCredential(latest, epoch);
  }

  private notifyAuthState() {
    this.deps.postMessage({
      command: "XIAOYUZHOU_AUTH_SYNC",
      payload: {
        isLoggedIn: Boolean(
          this.authState.credential?.accessToken && this.authState.credential.refreshToken,
        ),
        userInfo: this.authState.userInfo,
      },
    });
  }

  private postReply(epoch: number, message: WebviewMessage) {
    if (epoch !== this.accountEpoch) {
      this.deps.postMessage({
        command: message.command,
        payload: { code: -1, message: "账号已切换，请刷新" },
        uuid: message.uuid,
      });
      return;
    }
    this.deps.postMessage(message);
  }

  private async runAuthed(
    epoch: number,
    uuid: string | undefined,
    command: string,
    runner: () => Promise<{ code: number; message?: string; data: unknown }>,
    persistRefresh = true,
  ) {
    if (!this.authState.credential) {
      if (epoch === this.accountEpoch) {
        this.deps.onAuthRequired("请先登录小宇宙");
      }
      this.postReply(epoch, {
        command: `${command}_RESULT`,
        payload: { code: -1, message: "请先登录小宇宙", data: null },
        uuid,
      });
      return;
    }

    if (this.deps.beforeRequest) {
      await this.deps.beforeRequest();
    }
    const result = await runner();
    if (epoch !== this.accountEpoch) {
      setGlobalCredential(this.authState.credential);
      this.postReply(epoch, {
        command: `${command}_RESULT`,
        payload: { code: -1, message: "账号已切换，请刷新" },
        uuid,
      });
      return;
    }
    if (persistRefresh) {
      await this.persistLatestIfNeeded(epoch);
    }
    if (result.code === 401 || result.code === 403) {
      this.deps.onAuthRequired("小宇宙登录已失效，请重新登录");
    }
    this.postReply(epoch, {
      command: `${command}_RESULT`,
      payload: sanitizeApiResult(result),
      uuid,
    });
  }
}
