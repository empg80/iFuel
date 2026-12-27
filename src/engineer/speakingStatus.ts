import { useSyncExternalStore } from "react";

/** ¿Está hablando el ingeniero? (lo escribe `say` del ingeniero y lo lee el widget de onda). Contador: cada frase suma 1 y resta 1 al acabar o ser interrumpida. */
let count = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export const isEngineerSpeaking = () => count > 0;
/** Marca una frase como en curso; devuelve la función que la da por terminada (idempotente). */
export function beginEngineerSpeech(): () => void {
  count++; emit();
  let done = false;
  return () => { if (done) return; done = true; count = Math.max(0, count - 1); emit(); };
}
export const useEngineerSpeaking = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, isEngineerSpeaking, isEngineerSpeaking);
