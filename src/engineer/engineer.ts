// Ingeniero de pista (fase 1): respuestas habladas y ajustes de boxes por atajo de teclado.
// Módulo puro: recibe el estado y las frases y devuelve qué decir y qué orden mandar a iRacing.

export const ENGINEER_COMMANDS = [
  "lastLap", "bestLap", "fuel", "remaining", "position",
  "fuelPlus", "fuelMinus", "fuelBigPlus", "fuelBigMinus", "fuelFinish", "tyres", "clearStop",
] as const;
export type EngineerCommandId = (typeof ENGINEER_COMMANDS)[number];

export type PitOrder =
  | { kind: "fuel"; liters: number }
  | { kind: "tyres"; on: boolean }
  | { kind: "clear" };

export type EngineerState = {
  fuel?: number | null;
  fuelCapacity?: number | null;
  fuelMax?: number | null;
  fuelAvg?: number | null;
  estLaps?: number | null;
  estRefuel?: number | null;
  lapTime?: number | null;
  myBestLapTime?: number | null;
  relativeMyPosition?: number | null;
  sessionLapsRemainEx?: number | null;
  sessionTimeRemain?: number | null;
  pitService?: { fuelAdd: number; tyres: "all" | "some" | "none"; windshield: boolean; fastRepair: boolean } | null;
} | null;

export type EngineerPhrases = Record<string, string>;

export const DEFAULT_ENGINEER_PHRASES: EngineerPhrases = {
  lastLap: "Última vuelta, {tiempo}",
  bestLap: "Tu mejor vuelta, {tiempo}",
  fuel: "Quedan {litros} litros, gasolina para {vueltas} vueltas",
  remainingLaps: "Quedan {vueltas} vueltas",
  remainingTime: "Quedan {tiempo}",
  position: "Vas en posición {posicion}",
  fuelSet: "{litros} litros, total {total}",
  fuelNone: "Sin repostaje",
  fuelFull: "Depósito lleno, {litros} litros",
  fuelFinish: "Para terminar, {litros} litros, total {total}",
  tyresOn: "Cuatro neumáticos",
  tyresOff: "Sin cambio de neumáticos",
  clearStop: "Parada borrada",
  noData: "Aún no tengo ese dato",
  failed: "No he podido cambiar la parada",
  unknown: "No te he entendido",
  voiceLoading: "Aún estoy cargando la voz",
  help: "Puedes pedirme la última vuelta, la mejor vuelta, la gasolina, la posición, añadir o quitar litros, cuatro neumáticos o borrar la parada",
};

export const fill = (tpl: string, vars: Record<string, string | number>) =>
  tpl.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : ""));

// 12,4 → "12 coma 4": así lo leen bien las voces del sistema y se puede montar con los clips de las voces naturales
const dec1 = (n: number) => String(Math.round(n * 10) / 10).replace(".", " coma ");

/** 85,437 s → "1 minuto 25 con 4". Los TTS leen bien esta forma y es la que se dice en carrera. */
export function speakLapTime(sec: number): string {
  const total = Math.round(sec * 10) / 10;
  const m = Math.floor(total / 60);
  const s = Math.floor(total - m * 60);
  const d = Math.round((total - m * 60 - s) * 10) % 10;
  return `${m > 0 ? `${m} ${m === 1 ? "minuto" : "minutos"} ` : ""}${s} con ${d}`;
}

function speakDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec - h * 3600) / 60);
  const parts: string[] = [];
  if (h > 0) parts.push(`${h} ${h === 1 ? "hora" : "horas"}`);
  if (m > 0 || h === 0) parts.push(`${m} ${m === 1 ? "minuto" : "minutos"}`);
  return parts.join(" ");
}

export type EngineerResult = { say: string; order?: PitOrder; planned?: { liters: number } };

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * @param plannedFuel litros de repostaje que ya se mandaron hace un instante (el estado tarda ~250 ms en reflejarlos)
 */
export function runEngineerCommand(
  id: EngineerCommandId,
  st: EngineerState,
  P: EngineerPhrases,
  opts: { fuelStep: number; fuelBigStep: number; plannedFuel?: number | null },
): EngineerResult {
  const t = (key: string, vars: Record<string, string | number> = {}) => fill(P[key] ?? DEFAULT_ENGINEER_PHRASES[key] ?? "", vars);
  const noData = { say: t("noData") };
  if (!st) return noData;

  switch (id) {
    case "lastLap":
      return num(st.lapTime) && st.lapTime > 0 ? { say: t("lastLap", { tiempo: speakLapTime(st.lapTime) }) } : noData;
    case "bestLap":
      return num(st.myBestLapTime) && st.myBestLapTime > 0 ? { say: t("bestLap", { tiempo: speakLapTime(st.myBestLapTime) }) } : noData;
    case "fuel":
      if (!num(st.fuel)) return noData;
      return num(st.estLaps) && st.estLaps > 0
        ? { say: t("fuel", { litros: dec1(st.fuel), vueltas: dec1(st.estLaps) }) }
        : { say: t("fuel", { litros: dec1(st.fuel), vueltas: "?" }).replace(/, gasolina para \? vueltas/, "") };
    case "remaining":
      if (num(st.sessionLapsRemainEx) && st.sessionLapsRemainEx > 0 && st.sessionLapsRemainEx < 30000) return { say: t("remainingLaps", { vueltas: st.sessionLapsRemainEx }) };
      if (num(st.sessionTimeRemain) && st.sessionTimeRemain > 0 && st.sessionTimeRemain < 1e6) return { say: t("remainingTime", { tiempo: speakDuration(st.sessionTimeRemain) }) };
      return noData;
    case "position":
      return num(st.relativeMyPosition) && st.relativeMyPosition > 0 ? { say: t("position", { posicion: st.relativeMyPosition }) } : noData;

    case "fuelPlus":
    case "fuelMinus":
    case "fuelBigPlus":
    case "fuelBigMinus": {
      const step = id.startsWith("fuelBig") ? opts.fuelBigStep : opts.fuelStep;
      const delta = id.endsWith("Plus") ? step : -step;
      return adjustFuel(st, delta, opts.plannedFuel ?? null, t);
    }
    case "fuelFinish": {
      if (!num(st.estRefuel) || st.estRefuel <= 0) return noData;
      return setFuel(st, Math.ceil(st.estRefuel), "fuelFinish", t);
    }
    case "tyres": {
      const on = st.pitService?.tyres !== "all";
      return { say: t(on ? "tyresOn" : "tyresOff"), order: { kind: "tyres", on } };
    }
    case "clearStop":
      return { say: t("clearStop"), order: { kind: "clear" } };
  }
}

type T = (key: string, vars?: Record<string, string | number>) => string;

function tankRoom(st: NonNullable<EngineerState>): number | null {
  const cap = num(st.fuelCapacity) && st.fuelCapacity > 0 ? st.fuelCapacity : num(st.fuelMax) && st.fuelMax > 0 ? st.fuelMax : null;
  if (cap == null || !num(st.fuel)) return null;
  return Math.max(0, Math.floor(cap - st.fuel));
}

function adjustFuel(st: NonNullable<EngineerState>, delta: number, planned: number | null, t: T): EngineerResult {
  const room = tankRoom(st);
  if (room == null) return { say: t("noData") };
  const current = planned ?? st.pitService?.fuelAdd ?? 0;
  const next = Math.min(room, Math.max(0, Math.round(current + delta)));
  if (delta > 0 && next === Math.min(room, Math.round(current)) && next >= room) return { say: t("fuelFull", { litros: next }), planned: { liters: next }, order: { kind: "fuel", liters: next } };
  return setFuel(st, next, next === 0 ? "fuelNone" : "fuelSet", t);
}

function setFuel(st: NonNullable<EngineerState>, liters: number, key: "fuelSet" | "fuelNone" | "fuelFinish", t: T): EngineerResult {
  const room = tankRoom(st);
  if (room == null) return { say: t("noData") };
  const l = Math.min(room, Math.max(0, Math.round(liters)));
  const total = Math.round((st.fuel as number) + l);
  const finalKey = l === 0 ? "fuelNone" : key;
  return { say: t(finalKey, { litros: l, total }), order: { kind: "fuel", liters: l }, planned: { liters: l } };
}
