import { ConfigProvider, theme, App as AntdApp } from "antd";
import zhCN from "antd/locale/zh_CN";
import { useState, useEffect, useMemo } from "react";
import App from "./App";

import { useFontSizeStore } from "./store/fontSize";

const getTheme = () => {
  return (
    document.body.getAttribute("data-vscode-theme-kind") === "vscode-light"
  );
};

const ThemeWrapper = () => {
  const [isLightTheme, setIsLightTheme] = useState(getTheme());
  const fontSize = useFontSizeStore((state) => state.fontSize);
  const setFontSize = useFontSizeStore((state) => state.setFontSize);

  useEffect(() => {
    document.documentElement.style.setProperty(
      "--app-font-size",
      `${fontSize}px`
    );
  }, [fontSize]);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsLightTheme(getTheme());
    });

    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["data-vscode-theme-kind"],
    });

    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (data?.command === "SET_CONFIG" && typeof data.payload?.fontSize === "number") {
        setFontSize(data.payload.fontSize);
      }
    };
    window.addEventListener("message", handleMessage);

    return () => {
      observer.disconnect();
      window.removeEventListener("message", handleMessage);
    };
  }, [setFontSize]);

  const antdTheme = useMemo(
    () => ({
      algorithm: isLightTheme ? theme.defaultAlgorithm : theme.darkAlgorithm,
      token: {
        fontSize: fontSize,
        fontSizeSM: 14,
        colorBorderSecondary: "var(--vscode-chat-requestBorder)",
        colorText: "var(--vscode-foreground)",
        colorTextDescription: "var(--vscode-descriptionForeground)",
        colorTextSecondary: "var(--vscode-descriptionForeground)",
        colorBorder: "var(--vscode-chat-requestBorder)",
        colorSplit: "var(--vscode-chat-requestBorder)",
        colorLink: "var(--vscode-textLink-foreground)",
        colorLinkHover: "var(--vscode-textLink-activeForeground)",
        colorIcon: "var(--vscode-icon-foreground)",
        colorIconHover: "var(--vscode-foreground)",
        borderRadius: 10,
      },
      components: {
        Card: {
          colorBgContainer: "transparent",
          padding: 10,
          paddingLG: 10,
        },
        Drawer: {
          colorBgElevated: "transparent",
        },
      },
    }),
    [isLightTheme, fontSize]
  );

  return (
    <ConfigProvider
      theme={antdTheme}
      locale={zhCN}
      getPopupContainer={(node) => node?.parentElement || document.body}
    >
      <AntdApp>
        <main className={isLightTheme ? "" : "dark"}>
          <App />
        </main>
      </AntdApp>
    </ConfigProvider>
  );
};

export default ThemeWrapper;
