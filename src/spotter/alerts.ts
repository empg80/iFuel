// Avisos de voz derivados del estado (clase rápida, amarilla/debris, combustible, box). Función pura:
// recibe el estado anterior que devolvió ella misma y el estado actual, y dice qué locutar.

import { fill, getPhrases } from "./phrases.ts";

/** Avisos que se pueden silenciar uno a uno desde el menú. */
export const ALERT_IDS = ["clear", "fastClass", "yellow", "fuel", "window", "box", "lastLap", "checkered", "rain", "rejoin"] as const;
export type AlertId = (typeof ALERT_IDS)[number];

export type AlertInput = {
  fastTraffic?: { carNum: string | null; classId: number | null; catchInSeconds: number; sameClass?: boolean; blueFlag?: boolean } | null;
  classNames?: Record<number, string>;
  yellow?: { active: boolean; type?: "incident" | "debris" | null; distanceMeters: number | null; carNum: number | string | null } | null;
  fuelStatus?: string | null;
  windowStatus?: string | null;
  pitSuggestedLap?: number | null;
  pitNextLap?: number | null;
  pitLocked?: boolean;
  lastLap?: boolean;
  checkered?: boolean;
  weatherState?: string | null;
  /** Ventana de reincorporación (solo fuera de pista). `linger` = ya has vuelto a pista: no se anuncia. */
  rejoin?: { state: "bad" | "wait" | "go"; carNum: string | number | null; linger?: boolean } | null;
  muted?: string[];
  nowMs: number;
};

export type AlertMemory = {
  fastCar: string | null;
  fastAt: number;
  yellowKey: string | null;
  fuelCritical: boolean;
  windowOpen: boolean;
  windowOpenSince: number | null;
  windowClosedSince: number | null;
  boxLap: number | null;
  lastLap: boolean;
  checkered: boolean;
  weather: string;
  rejoinCand: string | null;
  rejoinSince: number;
  rejoinSpoken: string | null;
};

export const initialAlertMemory = (): AlertMemory => ({
  fastCar: null, fastAt: -1e9, yellowKey: null, fuelCritical: false, windowOpen: false, windowOpenSince: null, windowClosedSince: null, boxLap: null, lastLap: false, checkered: false, weather: "dry", rejoinCand: null, rejoinSince: 0, rejoinSpoken: null,
});

const FAST_REPEAT_MS = 40000;
// Rejoin: un estado debe mantenerse este tiempo para locutarse (el primero sale antes; los cambios esperan para no oscilar)
const REJOIN_FIRST_HOLD_MS = 300;
const REJOIN_CHANGE_HOLD_MS = 1000;
// La ventana debe mantenerse abierta 2 s para avisar y cerrada 15 s para poder volver a avisar (el estado puede oscilar)
const WINDOW_OPEN_HOLD_MS = 2000;
const WINDOW_CLOSE_HOLD_MS = 15000;

function roundMeters(m: number): number {
  return m < 100 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50;
}

export type RejoinCue = "go" | "bad";

export function alertsFor(mem: AlertMemory, i: AlertInput): { say: string[]; mem: AlertMemory; urgent: string | null; cue: RejoinCue | null } {
  const say: string[] = [];
  let urgent: string | null = null;
  let cue: RejoinCue | null = null;
  const next: AlertMemory = { ...mem };
  const P = getPhrases();
  const on = (id: AlertId) => !i.muted?.includes(id);

  const ft = i.fastTraffic;
  if (ft && (ft.carNum != null || ft.blueFlag)) {
    const who = ft.carNum ?? "blue";
    if (who !== mem.fastCar || i.nowMs - mem.fastAt > FAST_REPEAT_MS) {
      if (on("fastClass")) {
        // Sin nombre de clase (las siglas se leían mal): "categoría más rápida" o "coche número X"
        say.push(ft.carNum == null ? P.blue : ft.sameClass ? fill(P.fastClassNoName, { numero: ft.carNum }) : fill(P.fastClass, { numero: ft.carNum }));
      }
      next.fastCar = who;
      next.fastAt = i.nowMs;
    }
  } else if (mem.fastCar != null && i.nowMs - mem.fastAt > 5000) {
    next.fastCar = null; // se fue: el siguiente aviso del mismo coche vuelve a sonar
  }

  const y = i.yellow;
  if (y?.active) {
    const key = `${y.type ?? "y"}:${y.carNum ?? ""}`;
    if (key !== mem.yellowKey) {
      const what = y.type === "debris" ? P.debris : y.type === "incident" ? P.incident : P.yellow;
      const dist = y.distanceMeters != null && y.distanceMeters > 0 ? fill(P.distance, { metros: roundMeters(y.distanceMeters) }) : "";
      if (on("yellow")) say.push(`${what}${dist}`);
      next.yellowKey = key;
    }
  } else next.yellowKey = null;

  const crit = i.fuelStatus === "critical";
  if (crit && !mem.fuelCritical && on("fuel")) say.push(P.fuelCritical);
  next.fuelCritical = crit;

  const open = i.windowStatus === "window" || i.windowStatus === "extra-stop";
  if (open) {
    next.windowClosedSince = null;
    next.windowOpenSince = mem.windowOpenSince ?? i.nowMs;
    if (!mem.windowOpen && i.nowMs - next.windowOpenSince >= WINDOW_OPEN_HOLD_MS) {
      if (on("window")) say.push(P.windowOpen);
      next.windowOpen = true;
    }
  } else {
    next.windowOpenSince = null;
    next.windowClosedSince = mem.windowClosedSince ?? i.nowMs;
    if (mem.windowOpen && i.nowMs - next.windowClosedSince >= WINDOW_CLOSE_HOLD_MS) next.windowOpen = false;
  }

  if (i.pitLocked && i.pitSuggestedLap != null && i.pitSuggestedLap === i.pitNextLap && i.pitNextLap !== mem.boxLap) {
    if (on("box")) say.push(P.boxNow);
    next.boxLap = i.pitNextLap;
  } else if (!i.pitLocked && mem.boxLap != null && i.pitNextLap !== mem.boxLap) {
    next.boxLap = null;
  }

  const last = !!i.lastLap;
  if (last && !mem.lastLap && on("lastLap")) say.push(P.lastLap);
  next.lastLap = last;
  const chk = !!i.checkered;
  if (chk && !mem.checkered && on("checkered")) say.push(P.checkered);
  next.checkered = chk;

  const w = i.weatherState ?? "dry";
  if (w !== mem.weather && on("rain")) {
    if (w === "raining") say.push(P.rainStart);
    else if (mem.weather === "raining") say.push(P.rainStop);
    else if (w === "risk" && mem.weather === "dry") say.push(P.rainRisk);
  }
  next.weather = w;

  const rj = i.rejoin;
  if (!rj) {
    next.rejoinCand = null;
    next.rejoinSpoken = null;
  } else if (!rj.linger) {
    if (rj.state !== mem.rejoinCand) {
      next.rejoinCand = rj.state;
      next.rejoinSince = i.nowMs;
    } else if (rj.state !== mem.rejoinSpoken && i.nowMs - mem.rejoinSince >= (mem.rejoinSpoken == null ? REJOIN_FIRST_HOLD_MS : REJOIN_CHANGE_HOLD_MS)) {
      if (on("rejoin")) {
        const hasNum = rj.carNum != null && rj.carNum !== "";
        const text = rj.state === "bad" ? P.rejoinStop : rj.state === "go" ? P.rejoinGo : hasNum ? fill(P.rejoinWait, { numero: rj.carNum as string | number }) : P.rejoinWaitNoNum;
        say.push(text);
        if (rj.state === "bad") urgent = text; // "No entres" corta cualquier otra locución
        if (rj.state !== "wait") cue = rj.state;
      }
      next.rejoinSpoken = rj.state;
    }
  }
  return { say, mem: next, urgent, cue };
}
