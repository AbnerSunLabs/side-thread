import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button, Modal, QRCode, Segmented } from "antd";
import {
  CheckCircleFilled,
  ExportOutlined,
  MobileOutlined,
  QrcodeOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
} from "@ant-design/icons";
import { useRequest } from "../hooks/useRequest";
import { useUserStore } from "../store/user";
import { XiaoyuzhouLogo } from "./XiaoyuzhouLogo";

interface LoginModalProps {
  open: boolean;
  onClose: () => void;
}

type LoginTab = "qr" | "web";
type QrStage = "loading" | "waiting" | "scanned" | "expired" | "error";

const POLL_INTERVAL_MS = 1500;

const LoginModal: React.FC<LoginModalProps> = ({ open, onClose }) => {
  const [activeTab, setActiveTab] = useState<LoginTab>("qr");
  const [qrId, setQrId] = useState("");
  const [qrUrl, setQrUrl] = useState("");
  const [qrStage, setQrStage] = useState<QrStage>("loading");
  const [qrError, setQrError] = useState("");
  const [isOpeningWebLogin, setIsOpeningWebLogin] = useState(false);
  const [webError, setWebError] = useState("");

  const pollTimerRef = useRef<number | null>(null);
  const pollingRef = useRef(false);
  const qrRequestSeqRef = useRef(0);

  const { request, messageApi } = useRequest();
  const { isLoggedIn, login } = useUserStore();

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    pollingRef.current = false;
  }, []);

  const fetchQrcode = useCallback(async () => {
    stopPolling();
    const seq = ++qrRequestSeqRef.current;
    setQrStage("loading");
    setQrError("");
    setQrId("");
    setQrUrl("");

    try {
      const result = await request<any>("XIAOYUZHOU_CREATE_LOGIN_QR", {});
      if (seq !== qrRequestSeqRef.current) return;

      if (result?.code === 0 && result.data?.id && result.data?.url) {
        setQrId(String(result.data.id));
        setQrUrl(String(result.data.url));
        setQrStage("waiting");
      } else {
        setQrStage("error");
        setQrError(result?.message || "获取登录二维码失败，请稍后重试");
      }
    } catch {
      if (seq !== qrRequestSeqRef.current) return;
      setQrStage("error");
      setQrError("获取登录二维码失败，请检查网络后重试");
    }
  }, [request, stopPolling]);

  // 已通过官方登录窗或设置页完成登录时自动关闭弹窗
  useEffect(() => {
    if (open && isLoggedIn) {
      stopPolling();
      onClose();
    }
  }, [open, isLoggedIn, onClose, stopPolling]);

  // 打开弹窗且处于扫码页时自动生成二维码，关闭或切换时停止轮询
  useEffect(() => {
    if (!open) {
      qrRequestSeqRef.current += 1;
      stopPolling();
      setWebError("");
      return;
    }

    if (activeTab === "qr") {
      void fetchQrcode();
    } else {
      qrRequestSeqRef.current += 1;
      stopPolling();
    }

    return () => {
      stopPolling();
    };
  }, [open, activeTab, fetchQrcode, stopPolling]);

  // 轮询扫码状态
  useEffect(() => {
    if (!open || activeTab !== "qr" || !qrId) return;
    if (qrStage !== "waiting" && qrStage !== "scanned") return;

    const seq = qrRequestSeqRef.current;
    const tick = async () => {
      if (pollingRef.current || seq !== qrRequestSeqRef.current) return;
      pollingRef.current = true;
      try {
        const result = await request<any>("XIAOYUZHOU_POLL_LOGIN_QR", {
          id: qrId,
        });
        if (seq !== qrRequestSeqRef.current) return;

        if (result?.code === 0 && result.data) {
          const status = result.data.status;
          if (status === "CONFIRMED") {
            stopPolling();
            if (result.data.userInfo) {
              login({
                nickname: result.data.userInfo.nickname,
                avatar: result.data.userInfo.avatar,
                uid: result.data.userInfo.uid,
                musicid: result.data.userInfo.uid,
              } as any);
            }
            messageApi.success("小宇宙登录成功");
            onClose();
            return;
          }
          if (status === "SCANNED") {
            setQrStage("scanned");
            return;
          }
          if (status === "EXPIRED" || status === "USED") {
            stopPolling();
            setQrStage("expired");
            return;
          }
        }
      } catch {
        // 单次轮询网络抖动不中断等待，下个周期自动重试
      } finally {
        pollingRef.current = false;
      }
    };

    pollTimerRef.current = window.setInterval(() => {
      void tick();
    }, POLL_INTERVAL_MS);

    return () => {
      stopPolling();
    };
  }, [open, activeTab, qrId, qrStage, request, login, messageApi, onClose, stopPolling]);

  const handleOpenWebLogin = async () => {
    setIsOpeningWebLogin(true);
    setWebError("");
    try {
      // 官方登录页包含滑块与短信输入流程，预留 5 分钟等待窗口避免 30s 误报超时
      const result = await request<any>("XIAOYUZHOU_OPEN_WEB_LOGIN", {}, 5 * 60 * 1000);
      if (result?.code === 0) {
        messageApi.success("小宇宙登录成功");
        onClose();
      } else if (!result?.data?.canceled && result?.message) {
        setWebError(result.message);
        messageApi.error(result.message);
      }
    } catch {
      const msg = "打开官方登录页失败，请稍后重试";
      setWebError(msg);
      messageApi.error(msg);
    } finally {
      setIsOpeningWebLogin(false);
    }
  };

  const qrAntdStatus =
    qrStage === "loading"
      ? "loading"
      : qrStage === "expired"
        ? "expired"
        : qrStage === "scanned"
          ? "scanned"
          : "active";

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={360}
      centered
      destroyOnHidden
      className="xyz-login-modal"
      style={{ maxWidth: "calc(100vw - 24px)" }}
    >
      <div className="xyz-login-sheet">
        <div className="xyz-login-header">
          <div className="xyz-login-brand">
            <XiaoyuzhouLogo className="xyz-login-brand-icon" />
          </div>
          <div className="xyz-login-titles">
            <h3>登录小宇宙</h3>
            <p>同步订阅、收件箱与收听进度</p>
          </div>
        </div>

        <Segmented
          block
          className="xyz-login-tabs"
          value={activeTab}
          onChange={(val) => setActiveTab(val as LoginTab)}
          options={[
            {
              value: "qr",
              label: (
                <span className="xyz-login-tab-label">
                  <QrcodeOutlined />
                  <span>扫码登录</span>
                </span>
              ),
            },
            {
              value: "web",
              label: (
                <span className="xyz-login-tab-label">
                  <MobileOutlined />
                  <span>手机号登录</span>
                </span>
              ),
            },
          ]}
        />

        {activeTab === "qr" ? (
          <div className="xyz-login-qr-panel">
            {qrStage === "error" ? (
              <div className="xyz-login-qr-error">
                <p>{qrError || "获取二维码失败"}</p>
                <Button
                  type="primary"
                  icon={<ReloadOutlined />}
                  onClick={() => void fetchQrcode()}
                >
                  重新获取
                </Button>
              </div>
            ) : (
              <>
                <div className="xyz-login-qr-card">
                  <QRCode
                    type="svg"
                    value={qrUrl || "https://www.xiaoyuzhoufm.com/"}
                    size={168}
                    bordered={false}
                    color="#111827"
                    bgColor="#ffffff"
                    status={qrAntdStatus}
                    onRefresh={() => void fetchQrcode()}
                  />
                </div>

                {qrStage === "scanned" ? (
                  <div className="xyz-login-status is-success">
                    <CheckCircleFilled />
                    <span>已扫码，请在小宇宙 App 中确认登录</span>
                  </div>
                ) : qrStage === "expired" ? (
                  <div className="xyz-login-status is-warning">
                    <span>二维码已失效，请点击刷新</span>
                  </div>
                ) : (
                  <div className="xyz-login-status">
                    <span>
                      {qrStage === "loading"
                        ? "正在获取登录二维码…"
                        : "打开小宇宙 App「扫一扫」即可登录"}
                    </span>
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="xyz-login-web-panel">
            <div className="xyz-login-info-card">
              <div className="xyz-login-info-item">
                <SafetyCertificateOutlined className="xyz-login-info-icon" />
                <div>
                  <div className="xyz-login-info-title">通过小宇宙官方登录页验证</div>
                  <div className="xyz-login-info-desc">
                    小宇宙短信验证码需完成官方安全滑块校验，登录完成后将自动同步并返回。
                  </div>
                </div>
              </div>
            </div>

            {webError ? (
              <div className="xyz-login-inline-error">{webError}</div>
            ) : null}

            <Button
              type="primary"
              size="large"
              block
              icon={<ExportOutlined />}
              loading={isOpeningWebLogin}
              onClick={() => void handleOpenWebLogin()}
              className="xyz-login-primary-btn"
            >
              {isOpeningWebLogin ? "正在等待官方页登录…" : "打开小宇宙官方登录页"}
            </Button>
          </div>
        )}

        <div className="xyz-login-footnote">
          登录信息仅安全保存在 macOS 钥匙串中
        </div>
      </div>
    </Modal>
  );
};

export default LoginModal;
