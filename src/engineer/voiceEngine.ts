// Motor de voz del ingeniero: Vosk (WASM, sin conexión) + micrófono. Escucha solo mientras se mantiene el botón.
import type { KaldiRecognizer, Model } from "vosk-browser";
import { captureWorkerDiag } from "./workerDiag.ts";

export type VoiceEngineOpts = {
  /** Descarga/prepara el modelo y devuelve el .tar.gz (lo hace el proceso principal). */
  loadModelBytes: () => Promise<Uint8Array>;
  /** Frases de la gramática cerrada. */
  getGrammar: () => string[];
  /** Nombre (o parte) del micrófono; "" = el predeterminado. */
  getMicName: () => string;
  /** Mensajes internos del worker de Vosk (para el log: ahí se ve en qué paso se queda si se cuelga). */
  onDiag?: (line: string) => void;
  onState: (s: { phase: "downloading" | "loading" | "ready" | "error"; message?: string }) => void;
};

/** Dependencias del navegador, sustituibles en los tests. */
export type VoiceDeps = {
  /** `onCreated` entrega el modelo en cuanto existe, para poder pararlo si la carga se agota. */
  createModel: (url: string, onCreated?: (m: Model) => void, onDiag?: (line: string) => void) => Promise<Model>;
  /** Borra la caché que Vosk deja en IndexedDB (ver clearVoskCache). */
  clearCache: () => Promise<void>;
  timeouts: { model: number; mic: number };
  mediaDevices: Pick<MediaDevices, "getUserMedia" | "enumerateDevices">;
  AudioContextCtor: typeof AudioContext;
};

export type VoiceEngine = {
  start(): Promise<void>;
  stop(): void;
  isReady(): boolean;
  hold(): boolean;
  /** Suelta el botón: devuelve los textos reconocidos (vacío si no se oyó nada). */
  release(): Promise<string[]>;
  /** Pico de audio (0..1) desde la última llamada: medidor de nivel del tutorial. */
  level(): number;
  /** Etiqueta del micrófono que está en uso y lista de entradas disponibles (sin duplicados "Predeterminado/Comunicaciones"). */
  mics(): Promise<{ active: string; list: string[] }>;
};

const SAMPLE_RATE = 16000;
const TAIL_MS = 250; // la gente suelta el botón justo al terminar la última palabra
const RESULT_TIMEOUT_MS = 1500;
const CHUNK = 2048;

const MODEL_TIMEOUT_MS = 180_000; // descomprimir y cargar el modelo puede tardar en un PC lento
const MIC_TIMEOUT_MS = 20_000;

type ModelCtor = new (url: string, logLevel?: number) => Model;
type ModelEvents = { on: (ev: string, fn: (m: { result?: boolean }) => void) => void };

// vosk-browser es CommonJS: según el empaquetado, Model llega como export con nombre o dentro de default.
// Se usa Model en vez de createModel porque createModel ignora los errores del worker y la promesa no termina nunca.
async function loadVosk(): Promise<DepsCreateModel> {
  const mod = (await import("vosk-browser")) as unknown as { Model?: ModelCtor; default?: { Model?: ModelCtor } };
  const M = mod.Model ?? mod.default?.Model;
  if (!M) throw new Error("No se pudo cargar el motor de voz");
  return (url, onCreated, onDiag) => new Promise<Model>((resolve, reject) => {
    // nivel 0: pasos principales (descarga, extracción, creación del modelo) sin una línea por trozo
    const restore = onDiag ? captureWorkerDiag(onDiag) : () => {};
    let m: Model;
    try { m = new M(url, 0); } finally { restore(); }
    onCreated?.(m);
    let settled = false;
    const fail = (msg: string) => { if (settled) return; settled = true; try { m.terminate(); } catch { /* ya parado */ } reject(new Error(msg)); };
    (m as unknown as ModelEvents).on("load", (e) => { if (e.result) { settled = true; resolve(m); } else fail("El reconocedor no pudo cargar el modelo de voz"); });
    (m as unknown as ModelEvents).on("error", () => fail("El reconocedor falló al cargar el modelo de voz"));
  });
}
type DepsCreateModel = VoiceDeps["createModel"];

/**
 * Vosk guarda el modelo ya extraído en IndexedDB ("/vosk") con una ruta que depende de la URL del blob, que cambia en cada arranque:
 * cada vez se vuelve a extraer y la copia anterior se queda (unos 60 MB por arranque, y se cargan todas al empezar).
 * Se borra antes de crear el modelo; si no se puede (otra ventana la usa), se sigue igualmente.
 */
export function clearVoskCache(): Promise<void> {
  if (typeof indexedDB === "undefined") return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, 4000);
    const done = () => { clearTimeout(t); resolve(); };
    try { const q = indexedDB.deleteDatabase("/vosk"); q.onsuccess = done; q.onerror = done; q.onblocked = done; } catch { done(); }
  });
}

function withTimeout<T>(p: Promise<T>, ms: number, message: string | (() => string), onTimeout?: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => { onTimeout?.(); reject(new Error(typeof message === "function" ? message() : message)); }, ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

function micMessage(err: unknown): string {
  const name = (err as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "No tengo permiso para usar el micrófono (Windows → Privacidad → Micrófono)";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No encuentro el micrófono";
  return err instanceof Error ? err.message : String(err);
}

export function createVoiceEngine(opts: VoiceEngineOpts, deps?: Partial<VoiceDeps>): VoiceEngine {
  const mediaDevices = () => deps?.mediaDevices ?? navigator.mediaDevices;
  let model: Model | null = null;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let node: ScriptProcessorNode | null = null;
  let rec: KaldiRecognizer | null = null;
  let texts: string[] = [];
  let chunks = 0;
  let releasing: Promise<string[]> | null = null;
  let lvl = 0;
  let peak = 0;
  let holding = false;
  let stopped = false;
  let starting: Promise<void> | null = null;
  const preroll: Float32Array[] = []; // último trozo de audio: no perder el comienzo de la frase

  async function openMic(): Promise<MediaStream> {
    const base = { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true };
    let s = await mediaDevices().getUserMedia({ audio: base });
    const want = opts.getMicName().trim().toLowerCase();
    if (want) {
      const dev = (await mediaDevices().enumerateDevices()).find((d) => d.kind === "audioinput" && d.label.toLowerCase().includes(want));
      const cur = s.getAudioTracks()[0]?.getSettings().deviceId;
      if (dev && dev.deviceId !== cur) {
        s.getTracks().forEach((t) => t.stop());
        s = await mediaDevices().getUserMedia({ audio: { ...base, deviceId: { exact: dev.deviceId } } });
      }
    }
    return s;
  }

  async function doStart() {
    let created: Model | null = null;
    let lastDiag = "";
    const diag = (line: string) => { lastDiag = line; opts.onDiag?.(line); };
    try {
      opts.onState({ phase: "downloading" });
      const bytes = await opts.loadModelBytes();
      if (stopped) return;
      opts.onState({ phase: "loading", message: "modelo" });
      await (deps?.clearCache ?? clearVoskCache)();
      const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
      try {
        const createModel = deps?.createModel ?? (await loadVosk());
        model = await withTimeout(createModel(url, (m) => { created = m; }, diag), deps?.timeouts?.model ?? MODEL_TIMEOUT_MS,
          () => `El modelo de voz tardó demasiado en cargar${lastDiag ? ` (último paso: ${lastDiag.slice(0, 90)})` : ""}. Desactiva y vuelve a activar la voz.`, () => { try { created?.terminate(); } catch { /* ya parado */ } });
      } finally { URL.revokeObjectURL(url); }
      if (stopped) { model?.terminate(); model = null; return; }
      opts.onState({ phase: "loading", message: "micrófono" });
      stream = await withTimeout(openMic().catch((e) => { throw new Error(micMessage(e)); }), deps?.timeouts?.mic ?? MIC_TIMEOUT_MS,
        "No he podido abrir el micrófono (¿permiso de Windows o dispositivo ocupado?)");
      ctx = new (deps?.AudioContextCtor ?? AudioContext)({ sampleRate: SAMPLE_RATE });
      const src = ctx.createMediaStreamSource(stream);
      node = ctx.createScriptProcessor(CHUNK, 1, 1);
      node.onaudioprocess = (e) => {
        const data = new Float32Array(e.inputBuffer.getChannelData(0)); // copia: el buffer se reutiliza
        for (let i = 0; i < data.length; i++) { const a = Math.abs(data[i]); if (a > lvl) lvl = a; }
        if (holding && rec) {
          chunks++;
          for (let i = 0; i < data.length; i++) { const a = Math.abs(data[i]); if (a > peak) peak = a; }
          rec.acceptWaveformFloat(data, ctx!.sampleRate);
        }
        else { preroll.push(data); if (preroll.length > 1) preroll.shift(); }
      };
      src.connect(node);
      node.connect(ctx.destination); // ScriptProcessor solo funciona conectado; no emite sonido (salida en silencio)
      opts.onState({ phase: "ready" });
    } catch (err) {
      try { model?.terminate(); } catch { /* ya parado */ }
      model = null;
      opts.onState({ phase: "error", message: err instanceof Error ? err.message : String(err) });
      throw err;
    }
  }

  return {
    start() { starting ??= doStart(); return starting; },
    isReady: () => !!model && !!node && !stopped,
    level() { const v = lvl; lvl = 0; return v; },
    async mics() {
      const devs = (await mediaDevices().enumerateDevices()).filter((d) => d.kind === "audioinput" && d.label);
      const list: string[] = [];
      for (const d of devs) {
        const l = d.label.replace(/^(default|predeterminado|communications|comunicaciones)\s*-\s*/i, "").trim();
        if (l && !list.includes(l)) list.push(l);
      }
      return { active: (stream?.getAudioTracks()[0]?.label ?? "").replace(/^(default|predeterminado|communications|comunicaciones)\s*-\s*/i, "").trim(), list };
    },
    hold() {
      if (!model || !ctx || holding) return false;
      void ctx.resume();
      texts = []; chunks = 0; peak = 0;
      rec = new model.KaldiRecognizer(ctx.sampleRate, JSON.stringify(opts.getGrammar()));
      rec.on("result", (m) => { const t = (m as { result?: { text?: string } }).result?.text?.trim(); if (t) texts.push(t); });
      for (const c of preroll.splice(0)) rec.acceptWaveformFloat(c, ctx.sampleRate);
      holding = true;
      return true;
    },
    // Varios "soltar" seguidos (rebote del botón, varios botones asignados) comparten resultado: antes cada uno
    // devolvía [] y el ingeniero decía «no te he entendido» varias veces
    release() { return (releasing ??= doRelease().finally(() => { releasing = null; })); },
    stop() {
      stopped = true; holding = false;
      try { rec?.remove(); } catch { /* liberado */ }
      rec = null;
      try { node?.disconnect(); } catch { /* desconectado */ }
      stream?.getTracks().forEach((t) => t.stop());
      void ctx?.close().catch(() => {});
      model?.terminate();
      model = null; node = null; ctx = null; stream = null;
    },
  };

  async function doRelease(): Promise<string[]> {
    {
      if (!holding || !rec) return [];
      const r = rec;
      await new Promise((res) => setTimeout(res, TAIL_MS));
      holding = false;
      const done = new Promise<void>((res) => {
        const timer = setTimeout(res, RESULT_TIMEOUT_MS);
        r.on("result", () => { clearTimeout(timer); res(); });
      });
      try { r.retrieveFinalResult(); await done; } catch { /* sin resultado */ }
      try { r.remove(); } catch { /* ya liberado */ }
      rec = null;
      const out = texts; texts = [];
      // Para el informe beta: si pico≈0 el micrófono no entrega audio; si hay audio y sale "[unk]", el problema es el reconocimiento
      opts.onDiag?.(`pulsación: ${chunks} bloques de audio, pico ${peak.toFixed(3)}, resultados ${JSON.stringify(out)}`);
      return out;
    }
  }
}
