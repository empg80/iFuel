// Lado "host" de la voz: corre dentro de voice-host.html (iframe sin acceso a la app ni a la API de Electron, con su propia CSP,
// la única de la app con 'unsafe-eval' porque Vosk/Emscripten lo necesita). Recibe órdenes por un MessagePort privado.
import { captureWorkerDiag } from "./workerDiag.ts";

export type HostPort = { postMessage(m: unknown, transfer?: Transferable[]): void; onmessage: ((e: { data: unknown }) => void) | null };
type Rec = {
  acceptWaveformFloat(d: Float32Array, rate: number): void; retrieveFinalResult(): void; remove(): void;
  on(ev: string, fn: (m: { result?: { text?: string } }) => void): void;
};
type Mdl = { KaldiRecognizer: new (rate: number, grammar: string) => Rec; terminate(): void; on(ev: string, fn: (m: { result?: boolean }) => void): void };
export type ModelCtor = new (url: string, logLevel?: number) => Mdl;

export type HostEnv = {
  getModelCtor: () => Promise<ModelCtor>;
  clearCache: () => Promise<void>;
  captureDiag?: (onDiag: (line: string) => void) => () => void;
  createUrl?: (bytes: ArrayBuffer) => string;
  revokeUrl?: (url: string) => void;
};

export function attachVoskHost(port: HostPort, env: HostEnv): void {
  const send = (m: Record<string, unknown>) => { try { port.postMessage(m); } catch { /* puerto cerrado */ } };
  const capture = env.captureDiag ?? captureWorkerDiag;
  const mkUrl = env.createUrl ?? ((b: ArrayBuffer) => URL.createObjectURL(new Blob([b])));
  const rmUrl = env.revokeUrl ?? ((u: string) => URL.revokeObjectURL(u));
  let model: Mdl | null = null;
  const recs = new Map<number, Rec>();

  port.onmessage = (e) => {
    const m = e.data as { t?: string; rid?: number; bytes?: ArrayBuffer; data?: ArrayBuffer; rate?: number; grammar?: string } | null;
    if (!m || typeof m.t !== "string") return;
    try {
      switch (m.t) {
        case "clear":
          void env.clearCache().finally(() => send({ t: "cleared" }));
          break;
        case "load": {
          if (!(m.bytes instanceof ArrayBuffer)) { send({ t: "loadError", message: "modelo no válido" }); break; }
          const url = mkUrl(m.bytes);
          void env.getModelCtor().then((M) => {
            const restore = capture((line) => send({ t: "diag", line }));
            let mm: Mdl;
            try { mm = new M(url, 0); } finally { restore(); }
            model = mm;
            mm.on("load", (r) => { rmUrl(url); if (r.result) send({ t: "loaded" }); else send({ t: "loadError", message: "El reconocedor no pudo cargar el modelo de voz" }); });
            mm.on("error", () => { rmUrl(url); send({ t: "loadError", message: "El reconocedor falló al cargar el modelo de voz" }); });
          }).catch((err) => { rmUrl(url); send({ t: "loadError", message: err instanceof Error ? err.message : String(err) }); });
          break;
        }
        case "rec": {
          if (!model || typeof m.rid !== "number" || typeof m.rate !== "number" || typeof m.grammar !== "string") break;
          const rid = m.rid;
          const r = new model.KaldiRecognizer(m.rate, m.grammar);
          r.on("result", (res) => send({ t: "result", rid, text: res.result?.text ?? "" }));
          recs.set(rid, r);
          break;
        }
        case "wave":
          if (typeof m.rid === "number" && m.data instanceof ArrayBuffer && typeof m.rate === "number") recs.get(m.rid)?.acceptWaveformFloat(new Float32Array(m.data), m.rate);
          break;
        case "final":
          if (typeof m.rid === "number") recs.get(m.rid)?.retrieveFinalResult();
          break;
        case "rm":
          if (typeof m.rid === "number") { try { recs.get(m.rid)?.remove(); } catch { /* ya liberado */ } recs.delete(m.rid); }
          break;
        case "term":
          for (const r of recs.values()) { try { r.remove(); } catch { /* ya liberado */ } }
          recs.clear();
          try { model?.terminate(); } catch { /* ya parado */ }
          model = null;
          break;
      }
    } catch (err) {
      send({ t: "diag", line: `host: ${m.t} falló: ${err instanceof Error ? err.message : String(err)}` });
    }
  };
}
