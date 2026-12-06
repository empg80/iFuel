// SOF (strength of field) y variación estimada de iRating por clase. Solo sintaxis TS borrable (se testea con Node).
// iRacing no publica la fórmula exacta: se usa el modelo de probabilidades por pares (Elo multijugador, base 1600/ln 2)
// y el reparto 200/N. Es una ESTIMACIÓN con la clasificación actual, sin ajuste por abandonos.

export type IRatingRow = { position: number; carNumber: string; classId: number; iRating: number | null };

const B = 1600 / Math.LN2;

/** SOF = -B * ln( media de 2^(-iR/1600) ). Devuelve null si no hay ningún iRating. */
export function sof(ratings: number[]): number | null {
  const r = ratings.filter((x) => Number.isFinite(x) && x > 0);
  if (r.length === 0) return null;
  const mean = r.reduce((s, x) => s + Math.exp(-x / B), 0) / r.length;
  return -B * Math.log(mean);
}

/** SOF de cada clase (entero), con los coches que tienen iRating. */
export function sofByClass(rows: IRatingRow[]): Map<number, number> {
  const by = new Map<number, number[]>();
  for (const r of rows) {
    if (r.iRating == null) continue;
    const l = by.get(r.classId) ?? [];
    l.push(r.iRating);
    by.set(r.classId, l);
  }
  const out = new Map<number, number>();
  for (const [id, l] of by) {
    const s = sof(l);
    if (s != null) out.set(id, Math.round(s));
  }
  return out;
}

/** Probabilidad de que i termine por delante de j. */
function beats(ri: number, rj: number): number {
  const a = Math.exp(-ri / B);
  const c = Math.exp(-rj / B);
  return ((1 - a) * c) / ((1 - c) * a + (1 - a) * c);
}

/**
 * Variación estimada de iRating de cada coche (por número) si la carrera acabara ahora, calculada por clase
 * con la posición actual. Los coches sin iRating no cuentan. Suma cero dentro de cada clase.
 */
export function projectIRatingDeltas(rows: IRatingRow[]): Map<string, number> {
  const out = new Map<string, number>();
  const by = new Map<number, IRatingRow[]>();
  for (const r of rows) {
    if (r.iRating == null || !(r.iRating > 0)) continue;
    const l = by.get(r.classId) ?? [];
    l.push(r);
    by.set(r.classId, l);
  }
  for (const list of by.values()) {
    const n = list.length;
    if (n < 2) continue;
    const sorted = [...list].sort((a, b) => a.position - b.position);
    sorted.forEach((r, idx) => {
      let expected = 0;
      for (const o of sorted) if (o !== r) expected += beats(r.iRating as number, o.iRating as number);
      const beaten = n - 1 - idx;
      out.set(r.carNumber, Math.round(((beaten - expected) * 200) / n));
    });
  }
  return out;
}
