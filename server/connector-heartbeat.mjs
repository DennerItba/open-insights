import { ensureConnectorIdentity } from "./connector-identity.mjs";

export function startRegistryHeartbeat({ dataDir, getTunnelStatus, env = process.env, fetchImpl = fetch } = {}) {
  const base = env.WDTECH_REGISTRY_URL;
  const token = env.WDTECH_REGISTRY_TOKEN;
  if (!base || !token) return () => {};
  const url = new URL(base);
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" ||
      url.search || url.hash || url.port || !/^[a-f0-9]{64}$/i.test(token)) {
    throw new Error("Configuração do registro central inválida.");
  }
  let stopped = false;
  let busy = false;
  let controller;
  async function tick() {
    if (stopped || busy) return;
    const tunnel = getTunnelStatus();
    if (tunnel.status !== "running" || !tunnel.publicUrl) return;
    busy = true;
    controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const identity = await ensureConnectorIdentity(dataDir);
      if (stopped) return;
      await fetchImpl(new URL("/v1/heartbeat", url), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ installationId: identity.installationId, token, publicUrl: tunnel.publicUrl }),
        signal: controller.signal,
        redirect: "error",
      });
    } catch {
      // Falha central não deve interromper a operação local; a próxima tentativa é automática.
    } finally {
      clearTimeout(timeout);
      busy = false;
    }
  }
  const timer = setInterval(() => void tick(), 30000);
  timer.unref?.();
  void tick();
  return () => { stopped = true; clearInterval(timer); controller?.abort(); };
}
