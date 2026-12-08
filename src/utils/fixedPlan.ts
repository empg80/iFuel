// Plan de paradas fijado por el piloto en el Planificador. Se guarda en localStorage y no se recalcula solo:
// en carrera la pestaña Estrategia lo muestra y avisa si el consumo real ya no permite cumplirlo.
import { useSyncExternalStore } from "react";

export type FixedStop = { lap: number; refuelL: number | null };
export type FixedPlan = {
  stops: FixedStop[]; // parada n: se entra a boxes al terminar la vuelta `lap`
  totalLaps: number;
  fuelPerLap: number; // consumo con el que se planificó
  tankL: number;
  label: string; // circuito (informativo)
};

const KEY = "ifuel-fixed-plan";
const ok = (p: unknown): p is FixedPlan => {
  const q = p as FixedPlan | null;
  return !!q && Array.isArray(q.stops) && Number.isFinite(q.totalLaps) && Number.isFinite(q.fuelPerLap) && Number.isFinite(q.tankL);
};
function read(): FixedPlan | null {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"); return ok(v) ? v : null; } catch { return null; }
}
let value: FixedPlan | null = read();
const subs = new Set<() => void>();
export function getFixedPlan(): FixedPlan | null { return value; }
export function setFixedPlan(p: FixedPlan | null): void {
  value = p;
  try { if (p) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY); } catch { /* en memoria */ }
  subs.forEach((cb) => cb());
}
export function useFixedPlan(): FixedPlan | null {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, getFixedPlan, getFixedPlan);
}

/** Primera parada que aún no se ha hecho (se para al final de la vuelta `lap`) y cuántas quedan. */
export function nextFixedStop(plan: FixedPlan, lap: number): { index: number; stop: FixedStop; left: number } | null {
  const index = plan.stops.findIndex((s) => s.lap >= lap);
  if (index < 0) return null;
  return { index, stop: plan.stops[index], left: plan.stops.length - index };
}

export type FixedPlanCheck = { tone: "good" | "warn" | "bad"; text: string } | null;

/**
 * ¿Llega el combustible actual hasta la próxima parada del plan (o a meta si no quedan)? Con el consumo real.
 * `marginLaps` es el margen de seguridad en vueltas.
 */
export function checkFixedPlan(plan: FixedPlan, lap: number, fuel: number | null, burn: number | null, marginLaps: number): FixedPlanCheck {
  if (lap <= 0 || fuel == null || burn == null || !(burn > 0) || !(fuel >= 0)) return null;
  const next = nextFixedStop(plan, lap);
  const target = next ? next.stop.lap : plan.totalLaps;
  const what = next ? `la parada de la V${target}` : `la meta (V${target})`;
  const reach = lap + fuel / burn - Math.max(0, marginLaps); // última vuelta que se completa con margen
  const diff = reach - target;
  if (diff >= 0) return { tone: "good", text: `Llegas a ${what} con ${diff.toFixed(1).replace(".", ",")} v de margen` };
  if (diff >= -0.75) return { tone: "warn", text: `Justo para ${what}: faltan ${(-diff).toFixed(1).replace(".", ",")} v. Ahorra combustible o adelanta la parada` };
  return { tone: "bad", text: `No llegas a ${what}: faltan ${(-diff).toFixed(1).replace(".", ",")} v. Adelanta la parada` };
}

/** Pasos de la duración de carrera: múltiplos de 5 (las carreras son de 25', 30'…). */
export function stepMultiple(v: number, dir: 1 | -1, step: number, min: number, max: number): number {
  const r = dir > 0 ? (Math.floor(v / step + 1e-9) + 1) * step : (Math.ceil(v / step - 1e-9) - 1) * step;
  return Math.min(max, Math.max(min, r));
}
