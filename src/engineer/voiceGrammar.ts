// Frases que entiende el ingeniero por voz (lista cerrada para Vosk) y su traducción a órdenes.
import type { EngineerCommandId } from "./engineer";

export type VoiceCommandId = EngineerCommandId | "help";
export type VoiceIntent = { id: VoiceCommandId; amount?: number };
export type ExtraPhrases = Partial<Record<VoiceCommandId, string[]>>;

const UNITS = ["", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece", "catorce", "quince",
  "dieciséis", "diecisiete", "dieciocho", "diecinueve", "veinte", "veintiuno", "veintidós", "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve"];
const TENS: Record<number, string> = { 30: "treinta", 40: "cuarenta", 50: "cincuenta" };
export const MAX_VOICE_LITERS = 50;

/** Número 1–50 en palabras, con la ortografía del vocabulario del modelo (con acentos). */
export function spanishNumber(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > MAX_VOICE_LITERS) throw new RangeError(`número fuera de rango: ${n}`);
  if (n < 30) return UNITS[n];
  const t = Math.floor(n / 10) * 10;
  return n === t ? TENS[t] : `${TENS[t]} y ${UNITS[n - t]}`;
}

export const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9[\] ]+/g, " ").replace(/\s+/g, " ").trim();

const FIXED: Record<Exclude<VoiceCommandId, "fuelPlus" | "fuelMinus" | "fuelSetN" | "fuelTo">, string[]> = {
  lastLap: ["última vuelta", "tiempo de la última vuelta", "cuánto hice en la última vuelta", "dime la última vuelta"],
  bestLap: ["mejor vuelta", "tiempo de mi mejor vuelta", "dime la mejor vuelta"],
  fuel: ["gasolina", "cuánta gasolina", "cuánta gasolina queda", "combustible", "cuánto combustible", "cuánto combustible queda"],
  remaining: ["cuántas vueltas quedan", "cuánto queda", "cuánto falta", "vueltas restantes"],
  position: ["posición", "en qué posición voy", "dónde voy", "qué posición llevo"],
  fuelBigPlus: ["añade cinco litros más", "mucha más gasolina"],
  fuelBigMinus: ["quita cinco litros más", "mucha menos gasolina"],
  fuelFinish: ["combustible para terminar", "gasolina para terminar", "lo justo para terminar"],
  tyres: ["cuatro neumáticos", "neumáticos", "añade neumáticos", "añade cuatro neumáticos", "cambia neumáticos", "pon neumáticos", "ponme neumáticos", "con neumáticos", "cambio de neumáticos", "cambia los neumáticos", "sin neumáticos", "no cambies neumáticos"],
  clearStop: ["borra la parada", "cancela la parada", "quita la parada", "sin parada"],
  gapAhead: ["distancia al de delante", "a cuánto está el de delante", "cuánto me saca el de delante", "diferencia con el de delante"],
  gapBehind: ["distancia al de detrás", "a cuánto está el de detrás", "cuánta ventaja tengo", "diferencia con el de detrás"],
  tyreStatus: ["cómo van los neumáticos", "estado de los neumáticos", "desgaste de los neumáticos", "cómo están las ruedas"],
  needStop: ["necesito parar", "tengo que parar", "hace falta parar", "debo parar a repostar"],
  pitWhen: ["cuándo entro a boxes", "cuándo paro", "cuándo es la parada", "cuándo debo parar"],
  timeLeft: ["cuánto tiempo queda", "tiempo restante"],
  leaderBest: ["mejor vuelta del líder", "qué hace el líder"],
  gapLeader: ["cuánto me saca el líder", "a cuánto estoy del líder", "distancia al líder"],
  whoAhead: ["quién va delante", "quién tengo delante"],
  whoBehind: ["quién va detrás", "quién tengo detrás"],
  fuelFullTank: ["llena el depósito", "llénalo", "gasolina al máximo", "depósito lleno"],
  tyresFront: ["neumáticos delanteros", "cambia los delanteros", "solo delanteros"],
  tyresRear: ["neumáticos traseros", "cambia los traseros", "solo traseros"],
  tyresLeft: ["neumáticos izquierdos", "lado izquierdo"],
  tyresRight: ["neumáticos derechos", "lado derecho"],
  windshield: ["parabrisas", "limpia el parabrisas"],
  fastRepair: ["reparación rápida", "repara el coche"],
  incidents: ["cuántos incidentes llevo", "incidentes", "cuántos incidentes tengo"],
  help: ["ayuda", "qué puedo pedirte", "qué comandos hay"],
};
// "añade cinco litros más" / "mucha más gasolina" son sinónimos de la variante normal: se tratan en table() para no duplicar
delete (FIXED as Record<string, unknown>).fuelBigPlus;
delete (FIXED as Record<string, unknown>).fuelBigMinus;

const ADD = ["añade {n} litros", "añade {n} litro", "suma {n} litros", "pon {n} litros más", "{n} litros más", "ponme {n} litros más"];
// "reposta"/"repostaje" NO están en el vocabulario del modelo de Vosk (el log lo avisa): no usarlas.
const SET = ["pon {n} litros", "ponme {n} litros"]; // repostaje de N litros
const TO = ["hasta {n} litros", "llena hasta {n} litros"]; // el depósito a N litros en total
const SUB = ["quita {n} litros", "quita {n} litro", "resta {n} litros", "pon {n} litros menos", "{n} litros menos", "ponme {n} litros menos"];

// Entradas con la ortografía original (con acentos: es la que tiene el vocabulario del modelo) indexadas por su forma normalizada.
type Entry = { say: string; intent: VoiceIntent };
function table(extra: ExtraPhrases = {}): Map<string, Entry> {
  const m = new Map<string, Entry>();
  const put = (phrase: string, intent: VoiceIntent) => { const k = norm(phrase); if (k && !m.has(k)) m.set(k, { say: phrase.trim(), intent }); };
  for (const [id, list] of Object.entries(FIXED)) for (const p of list) put(p, { id: id as VoiceCommandId });
  for (let n = 1; n <= MAX_VOICE_LITERS; n++) {
    for (const w of n === 1 ? ["uno", "un"] : [spanishNumber(n)]) {
      for (const t of ADD) put(t.replace("{n}", w), { id: "fuelPlus", amount: n });
      for (const t of SUB) put(t.replace("{n}", w), { id: "fuelMinus", amount: n });
      for (const t of SET) put(t.replace("{n}", w), { id: "fuelSetN", amount: n });
      for (const t of TO) put(t.replace("{n}", w), { id: "fuelTo", amount: n });
    }
  }
  for (const [id, list] of Object.entries(extra)) for (const p of list ?? []) put(p, { id: id as VoiceCommandId });
  return m;
}

/** Frases para la gramática de Vosk (con "[unk]" para que el ruido no se convierta en una orden). */
export function buildGrammar(extra: ExtraPhrases = {}): string[] {
  return [...[...table(extra).values()].map((e) => e.say), "[unk]"];
}

// Vosk con gramática de frases acaba combinando palabras sueltas ("llena depósito", "borra parada"):
// al comparar se ignoran artículos y preposiciones.
const STOP = new Set(["el", "la", "los", "las", "de", "del", "al", "mi", "me", "por", "favor"]);
const loose = (k: string) => k.split(" ").filter((w) => !STOP.has(w)).join(" ");

/** Texto reconocido → orden, o null si no es una frase de la lista. */
export function parseUtterance(text: string, extra: ExtraPhrases = {}): VoiceIntent | null {
  const k = norm(text ?? "");
  if (!k || k === "[unk]") return null;
  const t = table(extra);
  const hit = t.get(k);
  if (hit) return { ...hit.intent };
  const lk = loose(k);
  if (!lk) return null;
  for (const [key, e] of t) if (loose(key) === lk) return { ...e.intent };
  return null;
}
