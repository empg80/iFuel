// Historial por circuito+coche (trackHistory.json) para el planificador sin iRacing. Funciones puras.

export type HistoryEntry = {
  key: string;
  trackKey: string; // nombre interno del circuito (parte de la clave)
  carKey: string; // CarPath
  track: string; // nombre visible
  car: string;
  tankL: number | null;
  fuelPerLap: number | null;
  /** ritmo de carrera sugerido (s/vuelta) y de dónde sale */
  lapS: number | null;
  lapSource: "avg" | "best" | null;
  pitLossS: number | null;
  laps: number; // vueltas limpias medidas (de la media)
  updated: number;
};

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const pretty = (k: string) => k.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().replace(/\b\w/g, (c) => c.toUpperCase());

type Raw = { best?: Record<string, number>; avg?: Record<string, number>; avgN?: Record<string, number>; fuelPerLap?: number | null; pitLoss?: { loss?: number } | null; track?: string; car?: string; tank?: number; updated?: number };

export function parseHistory(raw: unknown): HistoryEntry[] {
  if (!raw || typeof raw !== "object") return [];
  const out: HistoryEntry[] = [];
  for (const [key, v] of Object.entries(raw as Record<string, Raw>)) {
    const i = key.indexOf("|");
    if (i <= 0 || !v || typeof v !== "object") continue;
    const trackKey = key.slice(0, i), carKey = key.slice(i + 1);
    const prefer = ["race", "practice", "quali"] as const;
    const avgKind = prefer.find((k) => num(v.avg?.[k]) && (v.avgN?.[k] ?? 0) >= 3);
    const bestKind = prefer.find((k) => num(v.best?.[k]));
    const lapS = avgKind ? v.avg![avgKind] : bestKind ? v.best![bestKind] * (bestKind === "race" ? 1.01 : 1.03) : null;
    // sin consumo ni ritmo no hay nada que planificar
    if (!num(v.fuelPerLap) && lapS == null) continue;
    out.push({
      key, trackKey, carKey,
      track: v.track || pretty(trackKey), car: v.car || pretty(carKey),
      tankL: num(v.tank) ? v.tank : null,
      fuelPerLap: num(v.fuelPerLap) ? v.fuelPerLap : null,
      lapS: lapS == null ? null : Math.round(lapS * 10) / 10,
      lapSource: avgKind ? "avg" : bestKind ? "best" : null,
      pitLossS: num(v.pitLoss?.loss) ? Math.round(v.pitLoss!.loss!) : null,
      laps: avgKind ? v.avgN![avgKind] : 0,
      updated: num(v.updated) ? v.updated : 0,
    });
  }
  // el nombre visible del coche se aprende en una pista y vale para todas las demás con ese coche
  const named = new Map<string, string>();
  for (const [key, v] of Object.entries(raw as Record<string, Raw>)) if (v?.car) named.set(key.slice(key.indexOf("|") + 1), v.car);
  for (const e of out) if (named.has(e.carKey)) e.car = named.get(e.carKey)!;
  return out.sort((a, b) => b.updated - a.updated);
}

export const carsOf = (list: HistoryEntry[]): { key: string; name: string }[] => {
  const m = new Map<string, string>();
  for (const e of list) if (!m.has(e.carKey)) m.set(e.carKey, e.car);
  return [...m].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name, "es"));
};
export const tracksOf = (list: HistoryEntry[], carKey: string): HistoryEntry[] =>
  list.filter((e) => e.carKey === carKey).sort((a, b) => a.track.localeCompare(b.track, "es"));
