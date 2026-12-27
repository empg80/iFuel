import { useEffect, useRef, useState } from "react";
import type { IfuelState } from "../useIfuelWebSocket";
import { useOverlayState } from "../contexts/useOverlayState";
import { speak, playPttCue } from "../spotter/engine";
import { isNaturalVoice, preloadVoice } from "../spotter/natural";
import { buildGrammar, parseUtterance, type ExtraPhrases } from "./voiceGrammar";
import { createVoiceEngine, type VoiceEngine } from "./voiceEngine";
import { getVoiceUi, setVoiceUi } from "./voiceStatus";
import { beginEngineerSpeech } from "./speakingStatus";
import { initialProactiveMemory, proactiveFor } from "./proactive";
import {
  DEFAULT_ENGINEER_PHRASES, ENGINEER_COMMANDS, runEngineerCommand,
  type EngineerCommandId, type EngineerPhrases, type EngineerState,
} from "./engineer";

const PLANNED_FUEL_MS = 1500; // tras mandar un repostaje, el estado tarda un instante en reflejarlo

/** Ingeniero de pista: los atajos globales (Electron) llegan por IPC; responde por voz y ajusta la parada en iRacing. */
export function useEngineer(state: IfuelState | null) {
  const overlay = useOverlayState() as { spotterVolume?: number; spotterVoiceName?: string; engineerEnabled?: boolean; engineerVoice?: boolean; engineerAlerts?: string[] };
  const voiceOn = !!overlay.engineerEnabled && !!overlay.engineerVoice;
  const engineRef = useRef<VoiceEngine | null>(null);
  // El motor espera a tener la configuración (micrófono elegido) y se reinicia si el usuario cambia de micrófono
  const [micKey, setMicKey] = useState<string | null>(null);
  const stateRef = useRef(state);
  const voiceRef = useRef({ volume: 0.8, voiceName: "system" });
  useEffect(() => {
    stateRef.current = state;
    voiceRef.current = { volume: overlay.spotterVolume ?? 0.8, voiceName: overlay.spotterVoiceName ?? "system" };
  });
  const cfgRef = useRef<{ phrases: EngineerPhrases; fuelStep: number; fuelBigStep: number; micName: string; voicePhrases: ExtraPhrases }>({ phrases: DEFAULT_ENGINEER_PHRASES, fuelStep: 1, fuelBigStep: 5, micName: "", voicePhrases: {} });
  const plannedRef = useRef<{ liters: number; at: number } | null>(null);
  const voiceHandlerRef = useRef<((t: string[]) => Promise<void>) | null>(null);
  const voiceSayRef = useRef<((t: string) => void) | null>(null);
  const voiceOnRef = useRef(false);
  useEffect(() => { voiceOnRef.current = voiceOn; });

  // Avisos automáticos (fase 3): cada uno con su interruptor en el menú Ingeniero; todos apagados por defecto
  const proMemRef = useRef(initialProactiveMemory());
  const alertsOn = overlay.engineerAlerts;
  useEffect(() => {
    if (!overlay.engineerEnabled || !state || state.isReplayPlaying || state.onPitRoad) return;
    const r = proactiveFor(proMemRef.current, state as unknown as Parameters<typeof proactiveFor>[1], alertsOn ?? [], Date.now(), cfgRef.current.phrases);
    proMemRef.current = r.mem;
    if (r.say.length && !getVoiceUi().listening) voiceSayRef.current?.(r.say.join(", "));
  }, [state, alertsOn, overlay.engineerEnabled]);

  // Motor de voz: solo existe con el ingeniero y la voz activados (y entonces se pide el micrófono)
  useEffect(() => {
    const api = window.ifuelOverlay;
    if (!voiceOn || !api?.voiceEnsureModel || micKey === null) { setVoiceUi({ phase: "off" }); return; }
    let cancelled = false;
    const offStatus = api.onVoiceStatus?.((st) => {
      if (cancelled || getVoiceUi().phase === "ready") return;
      if (st.state === "downloading") setVoiceUi({ phase: "downloading", pct: st.pct ?? 0 });
      else if (st.state === "preparing") setVoiceUi({ phase: "loading" });
      else if (st.state === "error") setVoiceUi({ phase: "error", message: st.message });
    });
    const eng = createVoiceEngine({
      loadModelBytes: () => api.voiceEnsureModel!(),
      onDiag: (line) => { void api.reportEngineer?.({ diag: line }); },
      getGrammar: () => buildGrammar(cfgRef.current.voicePhrases),
      getMicName: () => cfgRef.current.micName,
      onState: (s) => { if (!cancelled) setVoiceUi({ phase: s.phase, message: s.message }); },
    });
    engineRef.current = eng;
    eng.start().then(async () => {
      if (cancelled) return;
      try { const m = await eng.mics(); void api.reportEngineer?.({ mics: m }); } catch { /* sin lista de micrófonos */ }
    }).catch(() => { /* el estado de error ya se muestra en el indicador */ });
    // Nivel de entrada para el medidor del tutorial (solo se envía si hay sonido o acaba de haberlo)
    let quiet = true;
    const meter = setInterval(() => {
      if (!eng.isReady()) return;
      const v = eng.level();
      if (v > 0.002 || !quiet) void api.reportEngineer?.({ micLevel: v });
      quiet = v <= 0.002;
    }, 200);
    return () => { cancelled = true; clearInterval(meter); offStatus?.(); eng.stop(); engineRef.current = null; setVoiceUi({ phase: "off" }); };
  }, [voiceOn, micKey]);

  useEffect(() => {
    const v = overlay.spotterVoiceName ?? "system";
    if (isNaturalVoice(v)) preloadVoice(v);
  }, [overlay.spotterVoiceName]);

  useEffect(() => {
    const api = window.ifuelOverlay;
    if (!api?.onEngineerCommand) return;
    const applyCfg = (c: { phrases?: Record<string, string>; fuelStep?: number; fuelBigStep?: number; micName?: string; voicePhrases?: Record<string, string[]> } | null | undefined) => {
      if (!c) { setMicKey((k) => k ?? ""); return; }
      cfgRef.current = {
        phrases: { ...DEFAULT_ENGINEER_PHRASES, ...(c.phrases ?? {}) },
        fuelStep: c.fuelStep ?? 1,
        fuelBigStep: c.fuelBigStep ?? 5,
        micName: c.micName ?? "",
        voicePhrases: (c.voicePhrases ?? {}) as ExtraPhrases,
      };
      setMicKey(c.micName ?? "");
    };
    void Promise.resolve(api.getEngineerConfig?.()).then(applyCfg).catch(() => setMicKey((k) => k ?? ""));
    const offCfg = api.onEngineerConfig?.(applyCfg);

    const say = (text: string) => speak(text, voiceRef.current.volume, true, voiceRef.current.voiceName, beginEngineerSpeech());

    const execute = async (id: EngineerCommandId, fuelStep?: number) => {
      const cfg = cfgRef.current;
      const st = stateRef.current as unknown as EngineerState;
      const live = !!stateRef.current && !stateRef.current.isReplayPlaying;
      const planned = plannedRef.current && Date.now() - plannedRef.current.at < PLANNED_FUEL_MS ? plannedRef.current.liters : null;
      const r = runEngineerCommand(id, live ? st : null, cfg.phrases, { fuelStep: fuelStep ?? cfg.fuelStep, fuelBigStep: cfg.fuelBigStep, plannedFuel: planned });
      if (r.order) {
        const res = await api.pitCommand?.(r.order).catch(() => ({ ok: false }));
        if (!res?.ok) { say(cfg.phrases.failed ?? DEFAULT_ENGINEER_PHRASES.failed); return; }
        if (r.planned) plannedRef.current = { liters: r.planned.liters, at: Date.now() };
        if (r.order.kind === "clear") plannedRef.current = { liters: 0, at: Date.now() };
      }
      say(r.say);
    };

    const offCmd = api.onEngineerCommand(async (rawId) => {
      if (!(ENGINEER_COMMANDS as readonly string[]).includes(rawId)) return;
      await execute(rawId as EngineerCommandId);
    });

    // Voz: texto reconocido → orden. Lo que no está en la lista no ejecuta nada.
    const handleTexts = async (texts: string[]) => {
      const cfg = cfgRef.current;
      const candidates = texts.length > 1 ? [texts.join(" "), ...[...texts].reverse()] : texts;
      let intent = null;
      for (const t of candidates) { intent = parseUtterance(t, cfg.voicePhrases); if (intent) break; }
      void api.reportEngineer?.({ heard: { text: texts.join(" ").trim(), command: intent?.id ?? null } });
      if (!intent) { say(cfg.phrases.unknown ?? DEFAULT_ENGINEER_PHRASES.unknown); return; }
      if (intent.id === "help") { say(cfg.phrases.help ?? DEFAULT_ENGINEER_PHRASES.help); return; }
      await execute(intent.id, intent.amount);
    };
    voiceHandlerRef.current = handleTexts;
    voiceSayRef.current = say;
    // Botón de hablar del volante: pitido y, con la voz activada, escucha mientras se mantiene
    const offPtt = api.onEngineerPtt?.((p) => {
      playPttCue(p.state, voiceRef.current.volume);
      const eng = engineRef.current;
      if (p.state === "down") {
        if (eng?.isReady()) { if (eng.hold()) setVoiceUi({ ...getVoiceUi(), listening: true }); }
        else if (voiceOnRef.current && getVoiceUi().phase !== "error") say(cfgRef.current.phrases.voiceLoading ?? DEFAULT_ENGINEER_PHRASES.voiceLoading);
      } else if (eng) {
        setVoiceUi({ ...getVoiceUi(), listening: false });
        void eng.release().then((t) => (t.length ? voiceHandlerRef.current?.(t) : voiceHandlerRef.current?.([""])));
      }
    });
    return () => { offCmd?.(); offCfg?.(); offPtt?.(); };
  }, []);
}
