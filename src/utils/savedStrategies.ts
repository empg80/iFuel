// Estrategias del planificador guardadas con nombre (localStorage): guardar, duplicar, borrar, comparar y exportar a texto. Puro.
import { planStints, type StintInput } from "./stintPlan.ts";

export const PLANNER_KEYS = ["durationMin", "tankL", "lapS", "fuelPerLap", "pitLossS", "marginLaps", "drivers", "driverChangeS", "maxDriveMin", "maxTotalMin", "yellowPct"] as const;
export type PlannerKey = (typeof PLANNER_KEYS)[number];
export type PlannerValues = Record<PlannerKey, number>;
export type SavedStrategy = { id: string; name: string; car: string; track: string; values: PlannerValues; created: number };

export const MAX_SAVED = 30;
const MAX_NAME = 60;

const cleanText = (v: unknown, max: number) => (typeof v === "string" ? Array.from(v, (c) => (c.charCodeAt(0) < 32 ? " " : c)).join("").trim().slice(0, max) : "");

/** Lee lo guardado descartando cualquier cosa que no tenga la forma esperada. */
export function parseSaved(raw: unknown): SavedStrategy[] {
  let arr: unknown = raw;
  if (typeof raw === "string") { try { arr = JSON.parse(raw); } catch { return []; } }
  if (!Array.isArray(arr)) return [];
  const out: SavedStrategy[] = [];
  for (const x of arr) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const v = o.values as Record<string, unknown> | undefined;
    if (!v || typeof v !== "object") continue;
    const values = {} as PlannerValues;
    let ok = true;
    for (const k of PLANNER_KEYS) { const n = v[k]; if (typeof n !== "number" || !Number.isFinite(n)) { ok = false; break; } values[k] = n; }
    const id = cleanText(o.id, 40);
    const name = cleanText(o.name, MAX_NAME);
    if (!ok || !id || !name) continue;
    out.push({ id, name, car: cleanText(o.car, 80), track: cleanText(o.track, 80), values, created: typeof o.created === "number" && Number.isFinite(o.created) ? o.created : 0 });
    if (out.length >= MAX_SAVED) break;
  }
  return out;
}

const newId = (now: number, list: SavedStrategy[]) => { let i = now.toString(36); while (list.some((s) => s.id === i)) i += "x"; return i; };

export function addStrategy(list: SavedStrategy[], name: string, car: string, track: string, values: PlannerValues, now = Date.now()): SavedStrategy[] {
  const nm = cleanText(name, MAX_NAME) || "Estrategia";
  const s: SavedStrategy = { id: newId(now, list), name: nm, car: cleanText(car, 80), track: cleanText(track, 80), values: { ...values }, created: now };
  return [s, ...list].slice(0, MAX_SAVED);
}

export function duplicateStrategy(list: SavedStrategy[], id: string, now = Date.now()): SavedStrategy[] {
  const s = list.find((x) => x.id === id);
  if (!s) return list;
  return addStrategy(list, `${s.name.slice(0, MAX_NAME - 7)} (copia)`, s.car, s.track, s.values, now);
}

export const removeStrategy = (list: SavedStrategy[], id: string) => list.filter((x) => x.id !== id);

export const toInput = (v: PlannerValues): StintInput => ({
  durationS: v.durationMin * 60, tankL: v.tankL, lapS: v.lapS, fuelPerLap: v.fuelPerLap, pitLossS: v.pitLossS, marginLaps: v.marginLaps,
  drivers: v.drivers, driverChangeS: v.driverChangeS, maxDriveS: v.maxDriveMin * 60, maxTotalS: v.maxTotalMin * 60, yellowPct: v.yellowPct,
});

export type Summary = { totalLaps: number; stops: number; maxStintLaps: number; totalFuelL: number; pitTimeS: number; warnings: string[] } | null;

export function summarize(v: PlannerValues): Summary {
  const p = planStints(toInput(v));
  if (!p) return null;
  const swap = v.drivers > 1 ? v.driverChangeS : 0;
  return { totalLaps: p.totalLaps, stops: p.stops, maxStintLaps: p.maxStintLaps, totalFuelL: p.totalFuelL, pitTimeS: p.stops * (v.pitLossS + swap), warnings: p.warnings };
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/** Texto para pegar en Discord o notas: datos de entrada y plan stint a stint. */
export function toText(s: SavedStrategy): string {
  const v = s.values;
  const p = planStints(toInput(v));
  const head = `${s.name}${s.car || s.track ? ` — ${[s.car, s.track].filter(Boolean).join(" · ")}` : ""}`;
  const inp = `${Math.round(v.durationMin)} min · depósito ${v.tankL.toFixed(0)} L · ${mmss(v.lapS)}/v · ${v.fuelPerLap.toFixed(2)} L/v · boxes ${v.pitLossS.toFixed(0)} s · margen ${v.marginLaps} v`
    + (v.drivers > 1 ? ` · ${v.drivers} pilotos` : "") + (v.yellowPct > 0 ? ` · ${v.yellowPct}% amarillas` : "");
  if (!p) return `${head}\n${inp}\nSin plan: faltan datos.`;
  const lines = p.stints.map((x) => `S${x.n}${v.drivers > 1 ? ` P${x.driver + 1}` : ""}: ${x.laps} v (desde V${x.fromLap})${x.refuelL != null ? ` → repostar ${Math.round(x.refuelL)} L` : " → meta"}`);
  return [head, inp, `${p.totalLaps} vueltas · ${p.stops} paradas · ${Math.round(p.totalFuelL)} L en total`, ...lines, ...p.warnings.map((w) => `⚠ ${w}`)].join("\n");
}
