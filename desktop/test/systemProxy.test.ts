import test from "node:test";
import assert from "node:assert/strict";
import { parseResolvedProxyUrl, SystemProxyBridge } from "../src/main/systemProxy";

test("parseResolvedProxyUrl parses Chromium PAC proxy strings", () => {
  assert.equal(parseResolvedProxyUrl("PROXY 127.0.0.1:7890; DIRECT"), "http://127.0.0.1:7890");
  assert.equal(parseResolvedProxyUrl("HTTPS proxy.internal:8443; DIRECT"), "https://proxy.internal:8443");
  assert.equal(parseResolvedProxyUrl("DIRECT"), null);
  assert.equal(parseResolvedProxyUrl("SOCKS5 127.0.0.1:1080; PROXY 127.0.0.1:7890"), "http://127.0.0.1:7890");
  assert.equal(parseResolvedProxyUrl(""), null);
});

test("SystemProxyBridge dynamically syncs and clears macOS proxy without overriding shell env", async () => {
  const env: NodeJS.ProcessEnv = {};
  const bridge = new SystemProxyBridge(env);

  // 1. 启用系统代理时注入 HTTP/HTTPS_PROXY 并保留微信读书直连
  let resolved = await bridge.syncFromResolver(async () => "PROXY 127.0.0.1:7890; DIRECT");
  assert.equal(resolved, "http://127.0.0.1:7890");
  assert.equal(env.HTTPS_PROXY, "http://127.0.0.1:7890");
  assert.equal(env.HTTP_PROXY, "http://127.0.0.1:7890");
  assert.ok(env.NO_PROXY?.includes("weread.qq.com"));
  assert.ok(env.NO_PROXY?.includes("127.0.0.1"));

  // 2. 系统代理切换回直连时清理之前注入的变量
  resolved = await bridge.syncFromResolver(async () => "DIRECT");
  assert.equal(resolved, null);
  assert.equal(env.HTTPS_PROXY, undefined);
  assert.equal(env.HTTP_PROXY, undefined);

  // 3. 外部终端显式配置了 HTTPS_PROXY 时，绝不覆盖
  const externalEnv: NodeJS.ProcessEnv = { HTTPS_PROXY: "http://10.0.0.2:8888" };
  const externalBridge = new SystemProxyBridge(externalEnv);
  const kept = await externalBridge.syncFromResolver(async () => "PROXY 127.0.0.1:7890");
  assert.equal(kept, "http://10.0.0.2:8888");
  assert.equal(externalEnv.HTTPS_PROXY, "http://10.0.0.2:8888");
});
