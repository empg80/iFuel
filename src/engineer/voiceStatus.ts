import { useSyncExternalStore } from "react";

/** Estado visible de la voz del ingeniero (lo escribe el motor de voz y lo lee el indicador). */
export type VoiceUiState = { phase: "off" | "downloading" | "loading" | "ready" | "error"; pct?: number; message?: string; listening?: boolean };

let current: VoiceUiState = { phase: "off" };
const subs = new Set<() => void>();
export const getVoiceUi = () => current;
export function setVoiceUi(next: VoiceUiState) {
  current = next;
  // el tutorial (otra ventana) necesita saber en qué punto está la voz
  try { void (window as unknown as { ifuelOverlay?: { reportEngineer?: (p: unknown) => Promise<void> } }).ifuelOverlay?.reportEngineer?.({ voice: { phase: next.phase, pct: next.pct, message: next.message } }); } catch { /* sin ventana (tests) */ }
  subs.forEach((f) => f());
}
export const useVoiceUi = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, getVoiceUi, getVoiceUi);
