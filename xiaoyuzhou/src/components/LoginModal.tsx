import React, { useState } from "react";
import { Button, Modal, message, Input } from "antd";
import { MobileOutlined, MessageOutlined } from "@ant-design/icons";
import { useRequest } from "../hooks/useRequest";
import { useUserStore } from "../store/user";

interface LoginModalProps {
  open: boolean;
  onClose: () => void;
}

const LoginModal: React.FC<LoginModalProps> = ({ open, onClose }) => {
  const [phoneNumber, setPhoneNumber] = useState("");
  const [code, setCode] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [countdown, setCountdown] = useState(0);

  const { request } = useRequest();
  const { login } = useUserStore();

  const handleSendCode = async () => {
    if (!phoneNumber || phoneNumber.length !== 11) {
      message.error("请输入正确的 11 位手机号");
      return;
    }

    setIsSending(true);
    try {
      const result = await request<any>("XIAOYUZHOU_SEND_CODE" as any, {
        phoneNumber
      });
      if (result.code === 0) {
        message.success("验证码已发送");
        setCountdown(60);
        const timer = setInterval(() => {
          setCountdown((prev) => {
            if (prev <= 1) {
              clearInterval(timer);
              return 0;
            }
            return prev - 1;
          });
        }, 1000);
      } else {
        message.error("验证码发送失败，请稍后重试");
      }
    } catch {
      message.error("验证码发送失败，请稍后重试");
    } finally {
      setIsSending(false);
    }
  };

  const handleLogin = async () => {
    if (!phoneNumber || !code) {
      message.error("请输入手机号和验证码");
      return;
    }

    setIsLoggingIn(true);
    try {
      const result = await request<any>("XIAOYUZHOU_LOGIN_WITH_SMS" as any, {
        phoneNumber,
        verifyCode: code
      });

      if (result.code === 0 && result.data?.userInfo) {
        // 真实 token 仅保存在主进程钥匙串中，前端只保留展示用用户信息
        login({
          nickname: result.data.userInfo.nickname,
          avatar: result.data.userInfo.avatar,
          uid: result.data.userInfo.uid,
          musicid: result.data.userInfo.uid,
        } as any);
        message.success("登录成功");
        onClose();
      } else {
        message.error("验证码不正确或已过期，请重新获取");
      }
    } catch {
      message.error("登录失败，请稍后重试");
    } finally {
      setIsLoggingIn(false);
    }
  };

  return (
    <Modal
      title={
        <span>
          <MobileOutlined /> 小宇宙手机号登录
        </span>
      }
      open={open}
      onCancel={onClose}
      footer={null}
      width={400}
      centered
    >
      <div className="login-qr-container" style={{ padding: '20px 0' }}>
         <div style={{ marginBottom: 16 }}>
           <Input
             prefix={<MobileOutlined style={{ color: "rgba(0,0,0,.25)" }} />}
             placeholder="请输入 11 位手机号"
             value={phoneNumber}
             onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, "").slice(0, 11))}
             size="large"
           />
         </div>
         <div style={{ display: "flex", gap: 8, marginBottom: 24 }}>
           <Input
             prefix={<MessageOutlined style={{ color: "rgba(0,0,0,.25)" }} />}
             placeholder="短信验证码"
             value={code}
             onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
             size="large"
           />
           <Button
             size="large"
             onClick={handleSendCode}
             disabled={isSending || countdown > 0 || phoneNumber.length !== 11}
           >
             {countdown > 0 ? `${countdown}s 后重新发送` : "获取验证码"}
           </Button>
         </div>

         <Button
           type="primary"
           size="large"
           block
           onClick={handleLogin}
           loading={isLoggingIn}
           disabled={!phoneNumber || code.length < 4}
         >
           登录
         </Button>
      </div>

      <div className="login-tips">
        <p>请使用已绑定小宇宙的手机号登录，以同步订阅与收听记录。</p>
      </div>
    </Modal>
  );
};

export default LoginModal;
