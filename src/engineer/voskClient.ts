// Lado de la app: habla con voice-host.html (iframe aislado) y ofrece la misma interfaz mínima de Model/KaldiRecognizer
// que usa voiceEngine, así el motor de voz no cambia.
import type { Model } from "vosk-browser";

export type ClientPort = { postMessage(m: unknown, transfer?: Transferable[]): void; onmessage: ((e: { data: unknown }) => void) | null };
export type HostedVosk = {
  createModel: (url: string, onCreated?: (m: Model) => void, onDiag?: (line: string) => void) => Promise<Model>;
  clearCache: () => Promise<void>;
  dispose: () => void;
};

type Handler = (text: string) => void;

/** `fetchBytes` lee el blob del modelo (el motor de voz lo entrega como URL). */
export function createHostedVosk(port: ClientPort, onDispose: () => void = () => {}, fetchBytes: (url: string) => Promise<ArrayBuffer> = (u) => fetch(u).then((r) => r.arrayBuffer())): HostedVosk {
  const handlers = new Map<number, Handler[]>();
  let nextRid = 1;
  let diag: ((line: string) => void) | undefined;
  let onLoaded: ((ok: boolean, message?: string) => void) | null = null;
  let onCleared: (() => void) | null = null;
  let disposed = false;

  port.onmessage = (e) => {
    const m = e.data as { t?: string; rid?: number; text?: string; line?: string; message?: string } | null;
    if (!m) return;
    if (m.t === "result" && typeof m.rid === "number") for (const h of [...(handlers.get(m.rid) ?? [])]) h(m.text ?? "");
    else if (m.t === "diag" && typeof m.line === "string") diag?.(m.line);
    else if (m.t === "loaded") onLoaded?.(true);
    else if (m.t === "loadError") onLoaded?.(false, m.message);
    else if (m.t === "cleared") onCleared?.();
  };

  class Rec {
    private rid = nextRid++;
    constructor(rate: number, grammar: string) { handlers.set(this.rid, []); port.postMessage({ t: "rec", rid: this.rid, rate, grammar }); }
    on(ev: string, fn: (m: { result?: { text?: string } }) => void) {
      if (ev === "result") handlers.get(this.rid)?.push((text) => fn({ result: { text } }));
    }
    acceptWaveformFloat(data: Float32Array, rate: number) {
      const copy = data.slice().buffer; // copia compacta (el original puede ser una vista)
      port.postMessage({ t: "wave", rid: this.rid, data: copy, rate }, [copy]);
    }
    retrieveFinalResult() { port.postMessage({ t: "final", rid: this.rid }); }
    remove() { port.postMessage({ t: "rm", rid: this.rid }); handlers.delete(this.rid); }
  }

  return {
    createModel(url, onCreated, onDiagLine) {
      diag = onDiagLine;
      const proxy = { KaldiRecognizer: Rec, terminate: () => { port.postMessage({ t: "term" }); } } as unknown as Model;
      onCreated?.(proxy);
      return new Promise<Model>((resolve, reject) => {
        onLoaded = (ok, message) => { onLoaded = null; if (ok) resolve(proxy); else reject(new Error(message || "El reconocedor falló al cargar el modelo de voz")); };
        fetchBytes(url).then((bytes) => { if (!disposed) port.postMessage({ t: "load", bytes }, [bytes]); }).catch((err) => { onLoaded = null; reject(err instanceof Error ? err : new Error(String(err))); });
      });
    },
    clearCache() {
      return new Promise<void>((resolve) => {
        const t = setTimeout(resolve, 5000);
        onCleared = () => { clearTimeout(t); onCleared = null; resolve(); };
        port.postMessage({ t: "clear" });
      });
    },
    dispose() { if (disposed) return; disposed = true; try { port.postMessage({ t: "term" }); } catch { /* cerrado */ } handlers.clear(); port.onmessage = null; onDispose(); },
  };
}

/** Crea el iframe aislado y devuelve el cliente cuando el host avisa de que está listo. */
export function connectHostedVosk(timeoutMs = 15000): Promise<HostedVosk> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden;pointer-events:none";
    frame.src = new URL("voice-host.html", document.baseURI).href;
    const ch = new MessageChannel();
    const fail = (msg: string) => { clearTimeout(timer); try { frame.remove(); } catch { /* ya quitado */ } try { ch.port1.close(); } catch { /* ya cerrado */ } reject(new Error(msg)); };
    const timer = setTimeout(() => fail("No se pudo iniciar el motor de voz (página interna sin respuesta)"), timeoutMs);
    ch.port1.onmessage = (e) => {
      if ((e.data as { t?: string } | null)?.t !== "ready") return;
      clearTimeout(timer);
      resolve(createHostedVosk(ch.port1 as unknown as ClientPort, () => { try { frame.remove(); } catch { /* ya quitado */ } try { ch.port1.close(); } catch { /* ya cerrado */ } }));
    };
    frame.addEventListener("load", () => { try { frame.contentWindow?.postMessage({ t: "port" }, "*", [ch.port2]); } catch { fail("No se pudo conectar con el motor de voz"); } });
    frame.addEventListener("error", () => fail("No se pudo cargar el motor de voz"));
    document.body.appendChild(frame);
  });
}
