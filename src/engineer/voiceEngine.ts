// Motor de voz del ingeniero: Vosk (WASM, sin conexión) + micrófono. Escucha solo mientras se mantiene el botón.
import type { KaldiRecognizer, Model } from "vosk-browser";

export type VoiceEngineOpts = {
  /** Descarga/prepara el modelo y devuelve el .tar.gz (lo hace el proceso principal). */
  loadModelBytes: () => Promise<Uint8Array>;
  /** Frases de la gramática cerrada. */
  getGrammar: () => string[];
  /** Nombre (o parte) del micrófono; "" = el predeterminado. */
  getMicName: () => string;
  onState: (s: { phase: "downloading" | "loading" | "ready" | "error"; message?: string }) => void;
};

/** Dependencias del navegador, sustituibles en los tests. */
export type VoiceDeps = {
  createModel: (url: string) => Promise<Model>;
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
};

const SAMPLE_RATE = 16000;
const TAIL_MS = 250; // la gente suelta el botón justo al terminar la última palabra
const RESULT_TIMEOUT_MS = 1500;
const CHUNK = 2048;

// vosk-browser es CommonJS: según el empaquetado, createModel llega como export con nombre o dentro de default
async function loadVosk(): Promise<(url: string) => Promise<Model>> {
  const mod = (await import("vosk-browser")) as unknown as { createModel?: (u: string) => Promise<Model>; default?: { createModel?: (u: string) => Promise<Model> } };
  const fn = mod.createModel ?? mod.default?.createModel;
  if (!fn) throw new Error("No se pudo cargar el motor de voz");
  return fn;
}

export function createVoiceEngine(opts: VoiceEngineOpts, deps?: Partial<VoiceDeps>): VoiceEngine {
  const mediaDevices = () => deps?.mediaDevices ?? navigator.mediaDevices;
  let model: Model | null = null;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let node: ScriptProcessorNode | null = null;
  let rec: KaldiRecognizer | null = null;
  let texts: string[] = [];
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
    try {
      opts.onState({ phase: "downloading" });
      const bytes = await opts.loadModelBytes();
      if (stopped) return;
      opts.onState({ phase: "loading" });
      const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
      try {
        const createModel = deps?.createModel ?? (await loadVosk());
        model = await createModel(url);
      } finally { URL.revokeObjectURL(url); }
      if (stopped) { model?.terminate(); model = null; return; }
      stream = await openMic();
      ctx = new (deps?.AudioContextCtor ?? AudioContext)({ sampleRate: SAMPLE_RATE });
      const src = ctx.createMediaStreamSource(stream);
      node = ctx.createScriptProcessor(CHUNK, 1, 1);
      node.onaudioprocess = (e) => {
        const data = new Float32Array(e.inputBuffer.getChannelData(0)); // copia: el buffer se reutiliza
        if (holding && rec) rec.acceptWaveformFloat(data, ctx!.sampleRate);
        else { preroll.push(data); if (preroll.length > 1) preroll.shift(); }
      };
      src.connect(node);
      node.connect(ctx.destination); // ScriptProcessor solo funciona conectado; no emite sonido (salida en silencio)
      opts.onState({ phase: "ready" });
    } catch (err) {
      opts.onState({ phase: "error", message: err instanceof Error ? err.message : String(err) });
      throw err;
    }
  }

  return {
    start() { starting ??= doStart(); return starting; },
    isReady: () => !!model && !!node && !stopped,
    hold() {
      if (!model || !ctx || holding) return false;
      void ctx.resume();
      texts = [];
      rec = new model.KaldiRecognizer(ctx.sampleRate, JSON.stringify(opts.getGrammar()));
      rec.on("result", (m) => { const t = (m as { result?: { text?: string } }).result?.text?.trim(); if (t) texts.push(t); });
      for (const c of preroll.splice(0)) rec.acceptWaveformFloat(c, ctx.sampleRate);
      holding = true;
      return true;
    },
    async release() {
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
      return out;
    },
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
}
