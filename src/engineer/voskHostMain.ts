// Punto de entrada de voice-host.html. Solo acepta un MessagePort del documento padre.
import { attachVoskHost, type HostPort, type ModelCtor } from "./voskHost.ts";

async function getModelCtor(): Promise<ModelCtor> {
  // vosk-browser es CommonJS: según el empaquetado, Model llega como export con nombre o dentro de default
  const mod = (await import("vosk-browser")) as unknown as { Model?: ModelCtor; default?: { Model?: ModelCtor } };
  const M = mod.Model ?? mod.default?.Model;
  if (!M) throw new Error("No se pudo cargar el motor de voz");
  return M;
}

function clearCache(): Promise<void> {
  if (typeof indexedDB === "undefined") return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, 4000);
    const done = () => { clearTimeout(t); resolve(); };
    try { const q = indexedDB.deleteDatabase("/vosk"); q.onsuccess = done; q.onerror = done; q.onblocked = done; } catch { done(); }
  });
}

let attached = false;
window.addEventListener("message", (e) => {
  if (attached || e.source !== window.parent) return;
  const d = e.data as { t?: string } | null;
  const port = e.ports?.[0];
  if (d?.t !== "port" || !port) return;
  attached = true;
  attachVoskHost(port as unknown as HostPort, { getModelCtor, clearCache });
  port.postMessage({ t: "ready" });
});
