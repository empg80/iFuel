/** Cápsula de licencia + Safety Rating: usa el color que da iRacing y, si falta, el de la clase (Rookie rojo, D naranja, C amarillo, B verde, A azul, Pro negro). */
const FALLBACK: Record<string, string> = { R: "#d9352f", D: "#f08a24", C: "#f2d024", B: "#35b34a", A: "#2f6fdb", P: "#1c1c1c", PRO: "#1c1c1c" };

export type LicenseBadge = { text: string; bg: string; fg: string };

/** Texto negro o blanco según la luminosidad del fondo (WCAG). */
export function readableOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#fff";
  const n = parseInt(m[1], 16);
  const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.4 ? "#101418" : "#ffffff";
}

export function licenseBadge(licClass?: string | null, sr?: number | null, color?: string | null): LicenseBadge | null {
  if (sr == null || !Number.isFinite(sr)) return null;
  const cls = (licClass ?? "").toUpperCase();
  const bg = color && /^#[0-9a-f]{6}$/i.test(color) ? color : FALLBACK[cls] ?? "#5b6577";
  return { text: `${cls ? cls[0] : ""} ${sr.toFixed(2)}`.trim(), bg, fg: readableOn(bg) };
}

/** iRating compacto: 1850 → "1.9k"; sin dato → "–". */
export function formatIRating(ir?: number | null): string {
  if (ir == null || !Number.isFinite(ir) || ir <= 0) return "–";
  return ir >= 1000 ? `${(ir / 1000).toFixed(1)}k` : String(Math.round(ir));
}
