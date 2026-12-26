import { useEffect, useRef } from "react";
import type { IfuelState } from "../useIfuelWebSocket";
import { useOverlayState } from "../contexts/useOverlayState";
import { speak, playPttCue } from "../spotter/engine";
import { isNaturalVoice, preloadVoice } from "../spotter/natural";
import {
  DEFAULT_ENGINEER_PHRASES, ENGINEER_COMMANDS, runEngineerCommand,
  type EngineerCommandId, type EngineerPhrases, type EngineerState,
} from "./engineer";

const PLANNED_FUEL_MS = 1500; // tras mandar un repostaje, el estado tarda un instante en reflejarlo

/** Ingeniero de pista: los atajos globales (Electron) llegan por IPC; responde por voz y ajusta la parada en iRacing. */
export function useEngineer(state: IfuelState | null) {
  const overlay = useOverlayState() as { spotterVolume?: number; spotterVoiceName?: string };
  const stateRef = useRef(state);
  const voiceRef = useRef({ volume: 0.8, voiceName: "system" });
  useEffect(() => {
    stateRef.current = state;
    voiceRef.current = { volume: overlay.spotterVolume ?? 0.8, voiceName: overlay.spotterVoiceName ?? "system" };
  });
  const cfgRef = useRef<{ phrases: EngineerPhrases; fuelStep: number; fuelBigStep: number }>({ phrases: DEFAULT_ENGINEER_PHRASES, fuelStep: 1, fuelBigStep: 5 });
  const plannedRef = useRef<{ liters: number; at: number } | null>(null);

  useEffect(() => {
    if (isNaturalVoice(overlay.spotterVoiceName ?? "system")) preloadVoice(overlay.spotterVoiceName ?? "system");
  }, [overlay.spotterVoiceName]);

  useEffect(() => {
    const api = window.ifuelOverlay;
    if (!api?.onEngineerCommand) return;
    const applyCfg = (c: { phrases?: Record<string, string>; fuelStep?: number; fuelBigStep?: number } | null | undefined) => {
      if (!c) return;
      cfgRef.current = {
        phrases: { ...DEFAULT_ENGINEER_PHRASES, ...(c.phrases ?? {}) },
        fuelStep: c.fuelStep ?? 1,
        fuelBigStep: c.fuelBigStep ?? 5,
      };
    };
    void api.getEngineerConfig?.().then(applyCfg).catch(() => {});
    const offCfg = api.onEngineerConfig?.(applyCfg);

    const say = (text: string) => speak(text, voiceRef.current.volume, true, voiceRef.current.voiceName);

    const offCmd = api.onEngineerCommand(async (rawId) => {
      if (!(ENGINEER_COMMANDS as readonly string[]).includes(rawId)) return;
      const id = rawId as EngineerCommandId;
      const cfg = cfgRef.current;
      const st = stateRef.current as unknown as EngineerState;
      const live = !!stateRef.current && !stateRef.current.isReplayPlaying;
      const planned = plannedRef.current && Date.now() - plannedRef.current.at < PLANNED_FUEL_MS ? plannedRef.current.liters : null;
      const r = runEngineerCommand(id, live ? st : null, cfg.phrases, { fuelStep: cfg.fuelStep, fuelBigStep: cfg.fuelBigStep, plannedFuel: planned });
      if (r.order) {
        const res = await api.pitCommand?.(r.order).catch(() => ({ ok: false }));
        if (!res?.ok) { say(cfg.phrases.failed ?? DEFAULT_ENGINEER_PHRASES.failed); return; }
        if (r.planned) plannedRef.current = { liters: r.planned.liters, at: Date.now() };
        if (r.order.kind === "clear") plannedRef.current = { liters: 0, at: Date.now() };
      }
      say(r.say);
    });
    // Botón de hablar del volante: por ahora solo pitidos (la voz se engancha en el paso siguiente)
    const offPtt = api.onEngineerPtt?.((p) => playPttCue(p.state, voiceRef.current.volume));
    return () => { offCmd?.(); offCfg?.(); offPtt?.(); };
  }, []);
}
