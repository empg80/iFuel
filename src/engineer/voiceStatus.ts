import { useSyncExternalStore } from "react";

/** Estado visible de la voz del ingeniero (lo escribe el motor de voz y lo lee el indicador). */
export type VoiceUiState = { phase: "off" | "downloading" | "loading" | "ready" | "error"; pct?: number; message?: string; listening?: boolean };

let current: VoiceUiState = { phase: "off" };
const subs = new Set<() => void>();
export const getVoiceUi = () => current;
export function setVoiceUi(next: VoiceUiState) {
  current = next;
  subs.forEach((f) => f());
}
export const useVoiceUi = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, getVoiceUi, getVoiceUi);
