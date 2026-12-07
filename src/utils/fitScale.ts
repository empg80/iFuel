/** Escala del pitboard: el diseño base es 1280×800 (monitor auxiliar pequeño). En pantallas mayores todo se amplía a la vez,
 *  y la rejilla se estira al formato real (16:9, 16:10…) sin bandas negras. */
export const PB_BASE_W = 1280;
export const PB_BASE_H = 800;
export const PB_MIN_SCALE = 0.75;
export const PB_MAX_SCALE = 2.5;

export function pitboardScale(w: number, h: number): number {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return 1;
  const s = Math.min(w / PB_BASE_W, h / PB_BASE_H);
  // pasos de 1/100 para no repintar con cada píxel al redimensionar
  return Math.round(Math.min(PB_MAX_SCALE, Math.max(PB_MIN_SCALE, s)) * 100) / 100;
}
