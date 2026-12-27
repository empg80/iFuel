// Ingeniero de pista (fase 1): respuestas habladas y ajustes de boxes por atajo de teclado.
// Módulo puro: recibe el estado y las frases y devuelve qué decir y qué orden mandar a iRacing.

export const ENGINEER_COMMANDS = [
  "lastLap", "bestLap", "fuel", "remaining", "position",
  "fuelPlus", "fuelMinus", "fuelBigPlus", "fuelBigMinus", "fuelFinish", "tyres", "clearStop",
  "gapAhead", "gapBehind", "tyreStatus", "needStop", "incidents",
  // Fase 3: consultas
  "pitWhen", "timeLeft", "leaderBest", "gapLeader", "whoAhead", "whoBehind",
  // Fase 3: órdenes de boxes (solo por voz o botón; no tienen atajo de teclado)
  "fuelSetN", "fuelTo", "fuelFullTank", "tyresFront", "tyresRear", "tyresLeft", "tyresRight", "windshield", "fastRepair",
] as const;
export type EngineerCommandId = (typeof ENGINEER_COMMANDS)[number];

export type PitOrder =
  | { kind: "fuel"; liters: number }
  | { kind: "tyres"; on: boolean }
  | { kind: "tyreSet"; tyres: ("LF" | "RF" | "LR" | "RR")[] }
  | { kind: "windshield"; on: boolean }
  | { kind: "fastRepair"; on: boolean }
  | { kind: "clear" };

type TyreInfo = { wear?: Record<string, (number | null)[]>; temp?: Record<string, (number | null)[]>; lapsAgo?: number | null };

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
  relativeAhead?: { gapSeconds?: number | null; carNum?: number | string | null; driverName?: string | null } | null;
  relativeBehind?: { gapSeconds?: number | null; carNum?: number | string | null; driverName?: string | null } | null;
  lap?: number | null;
  fuelPlan?: { status?: string; windowStartLap?: number | null; windowEndLap?: number | null } | null;
  carData?: { tyres?: TyreInfo | null } | null;
  /** solo la fila propia trae `incidents` (iRacing no da los de los demás) */
  standings?: { incidents?: number | null; position?: number | null; bestLapSeconds?: number | null; gapToLeaderSeconds?: number | null }[] | null;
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
  gapAhead: "Delante, a {tiempo} segundos",
  gapBehind: "Detrás, a {tiempo} segundos",
  noCarAhead: "No tengo ningún coche delante",
  noCarBehind: "No tengo ningún coche detrás",
  tyreStatus: "Neumáticos: el más gastado conserva un {desgaste} por ciento y la temperatura máxima es {temp} grados{edad}",
  tyreStatusNoTemp: "Neumáticos: el más gastado conserva un {desgaste} por ciento{edad}",
  needStopNo: "No necesitas parar, llegas al final con la gasolina que tienes",
  needStopYes: "Sí, te faltan {litros} litros para llegar al final",
  needStopMulti: "Sí, y con una sola parada no basta: te faltan {litros} litros",
  incidents: "Llevas {n} incidentes",
  incidentsOne: "Llevas un incidente",
  incidentsNone: "Sin incidentes",
  noData: "Aún no tengo ese dato",
  pitSoon: "La ventana de parada abre en la vuelta {vuelta}",
  pitOpen: "Puedes parar ya, la ventana cierra en la vuelta {vuelta}",
  pitCritical: "Entra ya a boxes, no llegas con la gasolina que tienes",
  noTime: "Esta sesión no tiene límite de tiempo",
  leaderBest: "El líder ha hecho {tiempo}",
  gapLeader: "A {tiempo} segundos del líder",
  youLead: "Vas líder",
  whoAhead: "Delante va el número {numero}, {nombre}",
  whoBehind: "Detrás viene el número {numero}, {nombre}",
  tyresFront: "Neumáticos delanteros",
  tyresRear: "Neumáticos traseros",
  tyresLeft: "Neumáticos del lado izquierdo",
  tyresRight: "Neumáticos del lado derecho",
  windshieldOn: "Parabrisas",
  windshieldOff: "Sin parabrisas",
  fastRepairOn: "Reparación rápida",
  fastRepairOff: "Sin reparación rápida",
  alertFuelLaps: "Gasolina para menos de {vueltas} vueltas",
  alertHalf: "Mitad de carrera",
  alertPosUp: "Subes a la posición {posicion}",
  alertPosDown: "Bajas a la posición {posicion}",
  failed: "No he podido cambiar la parada",
  unknown: "No te he entendido",
  voiceLoading: "Aún estoy cargando la voz",
  help: "Puedes pedirme la última vuelta, la mejor vuelta, la gasolina, la posición, la distancia al de delante o al de detrás, el estado de los neumáticos, si necesitas parar, cuándo entrar a boxes, tus incidentes, añadir o quitar litros, poner un repostaje, neumáticos delanteros o traseros, o borrar la parada",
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

export function speakDuration(sec: number): string {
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
    case "gapAhead":
    case "gapBehind": {
      const ahead = id === "gapAhead";
      const g = (ahead ? st.relativeAhead : st.relativeBehind)?.gapSeconds;
      if (!num(g)) return { say: t(ahead ? "noCarAhead" : "noCarBehind") };
      return { say: t(id, { tiempo: dec1(Math.abs(g)) }) };
    }
    case "tyreStatus": {
      const ty = st.carData?.tyres;
      const wears = Object.values(ty?.wear ?? {}).flat().filter(num);
      if (!ty || !wears.length) return noData;
      const temps = Object.values(ty.temp ?? {}).flat().filter(num);
      const n = num(ty.lapsAgo) ? ty.lapsAgo : null;
      const edad = n == null ? "" : n === 0 ? ", medido en la última parada" : `, medido hace ${n} ${n === 1 ? "vuelta" : "vueltas"}`;
      const desgaste = Math.round(Math.min(...wears));
      return temps.length
        ? { say: t("tyreStatus", { desgaste, temp: Math.round(Math.max(...temps)), edad }) }
        : { say: t("tyreStatusNoTemp", { desgaste, edad }) };
    }
    case "needStop": {
      if (!num(st.estRefuel)) return noData;
      if (st.estRefuel <= 0) return { say: t("needStopNo") };
      const cap = num(st.fuelCapacity) && st.fuelCapacity > 0 ? st.fuelCapacity : num(st.fuelMax) && st.fuelMax > 0 ? st.fuelMax : null;
      return { say: t(cap != null && st.estRefuel > cap ? "needStopMulti" : "needStopYes", { litros: Math.ceil(st.estRefuel) }) };
    }
    case "incidents": {
      const mine = st.standings?.find((r) => num(r?.incidents))?.incidents;
      if (!num(mine)) return noData;
      return { say: mine === 0 ? t("incidentsNone") : mine === 1 ? t("incidentsOne") : t("incidents", { n: mine }) };
    }
    case "pitWhen": {
      const fp = st.fuelPlan;
      if (!fp || fp.status === "unknown" || fp.status == null) return noData;
      if (fp.status === "no-stop") return { say: t("needStopNo") };
      if (fp.status === "critical") return { say: t("pitCritical") };
      const lap = num(st.lap) ? st.lap : null;
      const start = num(fp.windowStartLap) ? fp.windowStartLap : null;
      const end = num(fp.windowEndLap) ? fp.windowEndLap : null;
      if (start != null && lap != null && lap < start) return { say: t("pitSoon", { vuelta: start }) };
      if (end != null) return { say: t("pitOpen", { vuelta: end }) };
      return noData;
    }
    case "timeLeft":
      return num(st.sessionTimeRemain) && st.sessionTimeRemain > 0 && st.sessionTimeRemain < 1e6
        ? { say: t("remainingTime", { tiempo: speakDuration(st.sessionTimeRemain) }) }
        : { say: t("noTime") };
    case "leaderBest": {
      const l = st.standings?.find((r) => r?.position === 1)?.bestLapSeconds;
      return num(l) && l > 0 ? { say: t("leaderBest", { tiempo: speakLapTime(l) }) } : noData;
    }
    case "gapLeader": {
      if (st.relativeMyPosition === 1) return { say: t("youLead") };
      const me = st.standings?.find((r) => num(r?.incidents));
      return num(me?.gapToLeaderSeconds) && me.gapToLeaderSeconds > 0 ? { say: t("gapLeader", { tiempo: dec1(me.gapToLeaderSeconds) }) } : noData;
    }
    case "whoAhead":
    case "whoBehind": {
      const ahead = id === "whoAhead";
      const c = ahead ? st.relativeAhead : st.relativeBehind;
      if (!c || c.carNum == null) return { say: t(ahead ? "noCarAhead" : "noCarBehind") };
      return { say: t(id, { numero: c.carNum, nombre: (c.driverName ?? "").trim() || "sin nombre" }) };
    }
    case "fuelSetN":
      return setFuel(st, opts.fuelStep, "fuelSet", t);
    case "fuelTo": {
      if (!num(st.fuel)) return noData;
      return setFuel(st, Math.ceil(opts.fuelStep - st.fuel), Math.ceil(opts.fuelStep - st.fuel) <= 0 ? "fuelNone" : "fuelSet", t);
    }
    case "fuelFullTank": {
      const room = tankRoom(st);
      if (room == null) return noData;
      return { say: t("fuelFull", { litros: room }), planned: { liters: room }, order: { kind: "fuel", liters: room } };
    }
    case "tyresFront": return { say: t("tyresFront"), order: { kind: "tyreSet", tyres: ["LF", "RF"] } };
    case "tyresRear": return { say: t("tyresRear"), order: { kind: "tyreSet", tyres: ["LR", "RR"] } };
    case "tyresLeft": return { say: t("tyresLeft"), order: { kind: "tyreSet", tyres: ["LF", "LR"] } };
    case "tyresRight": return { say: t("tyresRight"), order: { kind: "tyreSet", tyres: ["RF", "RR"] } };
    case "windshield": {
      const on = !st.pitService?.windshield;
      return { say: t(on ? "windshieldOn" : "windshieldOff"), order: { kind: "windshield", on } };
    }
    case "fastRepair": {
      const on = !st.pitService?.fastRepair;
      return { say: t(on ? "fastRepairOn" : "fastRepairOff"), order: { kind: "fastRepair", on } };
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
