import type { IbtCorner, IbtCornerMetrics } from "../types/ibt";

/** Curva donde la vuelta elegida pierde (o gana) tiempo frente a la mejor, con consejos concretos. */
export type CornerAdvice = { id: number; apexM: number; lossS: number; tips: string[] };
export type LapAdvice = {
  lap: number;
  /** curvas donde pierdes ≥ umbral, de más a menos */
  losses: CornerAdvice[];
  /** curvas donde esta vuelta fue mejor que tu mejor, de más a menos */
  gains: CornerAdvice[];
  /** suma de la pérdida en curvas (el resto del delta está en rectas y transiciones) */
  cornerLossS: number;
};

export const MIN_LOSS_S = 0.03;

/** Frases comparando la vuelta con la referencia. Solo se dicen diferencias claras (mismos umbrales que el análisis de sesión). */
export function cornerTipsForLap(ref: IbtCornerMetrics, m: IbtCornerMetrics, lossS: number): string[] {
  const tips: string[] = [];
  if (ref.brakeStartM != null && m.brakeStartM != null) {
    const diff = ref.brakeStartM - m.brakeStartM; // >0: frenas antes que en la mejor
    if (diff > 8) tips.push(lossS > 0 ? `Frenas ~${Math.round(diff)} m antes que en tu mejor: retrasa la frenada` : `Frenas ~${Math.round(diff)} m antes que en tu mejor`);
    else if (diff < -8) tips.push(`Frenas ~${Math.round(-diff)} m más tarde que en tu mejor${lossS > 0 ? ": vigila el bloqueo y la entrada" : ""}`);
  } else if (ref.brakeStartM == null && m.brakeStartM != null && lossS > 0) tips.push("Frenas aquí y en tu mejor vuelta no hacía falta: levanta el pie en lugar de frenar");
  if (ref.peakBrake != null && m.peakBrake != null && Math.abs(ref.peakBrake - m.peakBrake) > 0.08) {
    tips.push(m.peakBrake < ref.peakBrake ? `Presión máxima de freno ${Math.round(m.peakBrake * 100)} % frente a ${Math.round(ref.peakBrake * 100)} %: frena más fuerte al inicio` : `Presión máxima de freno ${Math.round(m.peakBrake * 100)} % frente a ${Math.round(ref.peakBrake * 100)} %: suaviza para no bloquear`);
  }
  const dk = ref.minKph - m.minKph;
  if (dk > 2) tips.push(`Velocidad mínima ${Math.round(dk)} km/h menor: mantén más velocidad en el vértice`);
  else if (dk < -2 && lossS > 0) tips.push(`Vértice ${Math.round(-dk)} km/h más rápido pero pierdes tiempo: probablemente sales peor, sacrifica entrada por salida`);
  if (ref.throttleAfterApexM != null && m.throttleAfterApexM != null && m.throttleAfterApexM - ref.throttleAfterApexM > 10) tips.push(`Aceleras ~${Math.round(m.throttleAfterApexM - ref.throttleAfterApexM)} m más tarde tras el vértice`);
  const dx = ref.exitKph - m.exitKph;
  if (dx > 3) tips.push(`Salida ${Math.round(dx)} km/h más lenta: prioriza la tracción de salida`);
  if (!tips.length && lossS > 0) tips.push("Sin diferencia clara de frenada ni de velocidad: revisa la trazada y el punto de giro");
  return tips;
}

export function lapAdvice(corners: IbtCorner[], lap: number, minLoss = MIN_LOSS_S): LapAdvice {
  const losses: CornerAdvice[] = [], gains: CornerAdvice[] = [];
  let cornerLossS = 0;
  for (const c of corners) {
    const row = c.rows.find((r) => r.lap === lap);
    if (!row || !Number.isFinite(row.loss)) continue;
    cornerLossS += row.loss;
    if (row.loss >= minLoss) losses.push({ id: c.id, apexM: c.apexM, lossS: row.loss, tips: cornerTipsForLap(c.ref, row, row.loss) });
    else if (row.loss <= -minLoss) gains.push({ id: c.id, apexM: c.apexM, lossS: row.loss, tips: [] });
  }
  losses.sort((a, b) => b.lossS - a.lossS);
  gains.sort((a, b) => a.lossS - b.lossS);
  return { lap, losses, gains, cornerLossS };
}
