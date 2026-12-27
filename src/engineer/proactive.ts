// Avisos automáticos del ingeniero (fase 3). Función pura: recibe la memoria anterior, el estado y los avisos activados,
// y devuelve qué decir. No repite lo que ya cubre el spotter (combustible crítico, ventana, box, última vuelta, bandera, lluvia).
import { DEFAULT_ENGINEER_PHRASES, fill, speakDuration, type EngineerPhrases, type EngineerState } from "./engineer.ts";

/** Avisos que el usuario activa uno a uno (todos apagados por defecto). */
export const PROACTIVE_IDS = ["fuelLaps", "incidents", "milestones", "position"] as const;
export type ProactiveId = (typeof PROACTIVE_IDS)[number];
export const PROACTIVE_LABELS: Record<ProactiveId, string> = {
  fuelLaps: "Gasolina para pocas vueltas (4 y 2)",
  incidents: "Incidentes (cuando suben)",
  milestones: "Hitos de carrera (mitad, 10 y 5 vueltas, 10 y 5 minutos)",
  position: "Cambios de posición",
};

type St = NonNullable<EngineerState> & { sessionType?: string | null };
export type ProactiveMemory = {
  fuelStep: number | null; // el umbral más bajo ya anunciado en este stint
  incidents: number | null;
  incidentsCand: number | null;
  incidentsSince: number;
  incidentsSpoken: number | null;
  startRemain: number | null; // vueltas que quedaban cuando se vio la sesión por primera vez
  lastRemain: number | null;
  marks: string[];
  pos: number | null; // última posición anunciada (o inicial)
  posCand: number | null;
  posSince: number;
};
export const initialProactiveMemory = (): ProactiveMemory => ({
  fuelStep: null, incidents: null, incidentsCand: null, incidentsSince: 0, incidentsSpoken: null,
  startRemain: null, lastRemain: null, marks: [], pos: null, posCand: null, posSince: 0,
});

const FUEL_STEPS = [4, 2];
const FUEL_RESET = 5.5; // tras repostar (más de 5,5 vueltas) vuelven a avisar
const HOLD_MS = 3000; // posición e incidentes deben mantenerse este tiempo antes de decirse
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function proactiveFor(
  mem: ProactiveMemory,
  st: St | null,
  enabled: readonly string[],
  nowMs: number,
  phrases: EngineerPhrases = {},
): { say: string[]; mem: ProactiveMemory } {
  const next: ProactiveMemory = { ...mem, marks: [...mem.marks] };
  const say: string[] = [];
  if (!st) return { say, mem: next };
  const on = (id: ProactiveId) => enabled.includes(id);
  const t = (k: string, v: Record<string, string | number> = {}) => fill(phrases[k] ?? DEFAULT_ENGINEER_PHRASES[k] ?? "", v);
  const race = /race|carrera/i.test(st.sessionType ?? "");

  // Gasolina por vueltas (el spotter ya dice "combustible crítico")
  if (num(st.estLaps) && st.estLaps > 0) {
    if (st.estLaps > FUEL_RESET) next.fuelStep = null;
    else if (on("fuelLaps")) {
      const crossed = FUEL_STEPS.filter((s) => st.estLaps! <= s && (mem.fuelStep == null || s < mem.fuelStep));
      if (crossed.length) {
        const step = Math.min(...crossed);
        say.push(t("alertFuelLaps", { vueltas: step }));
        next.fuelStep = step;
      }
    } else next.fuelStep = mem.fuelStep;
  }

  // Incidentes propios: se dicen cuando suben y se mantienen 3 s (varios toques seguidos = un solo aviso)
  const mine = st.standings?.find((r) => num(r?.incidents))?.incidents;
  if (num(mine)) {
    if (mem.incidents == null) { next.incidents = mine; next.incidentsSpoken = mine; }
    else {
      next.incidents = mine;
      if (mine < (mem.incidentsSpoken ?? 0)) next.incidentsSpoken = mine; // sesión nueva
      if (mine > (next.incidentsSpoken ?? 0)) {
        if (mine !== mem.incidentsCand) { next.incidentsCand = mine; next.incidentsSince = nowMs; }
        else if (nowMs - mem.incidentsSince >= HOLD_MS) {
          if (on("incidents")) say.push(mine === 1 ? t("incidentsOne") : t("incidents", { n: mine }));
          next.incidentsSpoken = mine;
          next.incidentsCand = null;
        }
      }
    }
  }

  // Hitos de carrera
  const laps = st.sessionLapsRemainEx;
  const secs = st.sessionTimeRemain;
  const lapsOk = num(laps) && laps > 0 && laps < 30000;
  const secsOk = num(secs) && secs > 0 && secs < 1e6;
  if (lapsOk) {
    // la cuenta sube = sesión nueva: se olvida lo anunciado
    if (mem.lastRemain != null && laps > mem.lastRemain + 1) { next.marks = []; next.startRemain = laps; }
    if (next.startRemain == null) next.startRemain = laps;
    next.lastRemain = laps;
  }
  if (race && on("milestones")) {
    const mark = (key: string, text: string) => { if (!next.marks.includes(key)) { next.marks.push(key); say.push(text); } };
    if (lapsOk) {
      const total = next.startRemain ?? laps;
      if (total >= 8 && laps <= Math.floor(total / 2) && laps > 10) mark("half", t("alertHalf"));
      if (total > 12 && laps <= 10 && laps > 5) mark("l10", t("remainingLaps", { vueltas: 10 }));
      if (total > 6 && laps <= 5 && laps > 1) mark("l5", t("remainingLaps", { vueltas: 5 }));
    } else if (secsOk) {
      if (secs <= 600 && secs > 300) mark("t10", t("remainingTime", { tiempo: speakDuration(600) }));
      if (secs <= 300 && secs > 60) mark("t5", t("remainingTime", { tiempo: speakDuration(300) }));
    }
  }

  // Posición (solo en carrera): un cambio estable de 3 s
  const pos = st.relativeMyPosition;
  if (race && num(pos) && pos > 0) {
    if (mem.pos == null) { next.pos = pos; next.posCand = null; }
    else if (pos === mem.pos) next.posCand = null;
    else if (pos !== mem.posCand) { next.posCand = pos; next.posSince = nowMs; }
    else if (nowMs - mem.posSince >= HOLD_MS) {
      if (on("position")) say.push(t(pos < mem.pos ? "alertPosUp" : "alertPosDown", { posicion: pos }));
      next.pos = pos; next.posCand = null;
    }
  }
  return { say, mem: next };
}
