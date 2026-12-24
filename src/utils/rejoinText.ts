import type { Rejoin } from "../types/rejoin";

const dec = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/** Textos del widget a partir del estado (mismas palabras que dice el spotter). */
export function rejoinView(r: Rejoin): { glyph: string; unit: string; word: string; sub: string; num: string | null } {
  const car = r.carNum != null && r.carNum !== "" ? `#${r.carNum}` : null;
  if (r.state === "bad") {
    return { glyph: "✕", unit: "", num: null, word: "No entres", sub: `${car ? `Viene el ${car}` : "Viene un coche"}${r.etaSec != null && r.etaSec > 0 ? ` · ${dec(r.etaSec)} s` : ""}` };
  }
  if (r.state === "go") {
    return { glyph: "▶", unit: "", num: null, word: "Entra ya", sub: r.freeSec >= 12 ? "Pista libre" : `Pista libre ${dec(r.freeSec)} s` };
  }
  if (r.waitSec == null) return { glyph: "…", unit: "", num: null, word: "Espera", sub: "Sin hueco en 12 s" };
  return { glyph: "", unit: "s", num: String(Math.max(1, Math.ceil(r.waitSec))), word: "Espera", sub: car ? `Pasa el ${car} · luego libre` : "Luego libre" };
}
