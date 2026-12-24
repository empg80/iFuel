// Ventana de reincorporación: cuando estás fuera de pista, dice si puedes volver ya o si viene un coche.
// Función pura (computeRejoin) + un seguidor con histéresis (createRejoinTracker).
//
// Para cada coche que viene por detrás se calcula su ETA = distancia hasta tu punto / SU velocidad.
// Alrededor de cada ETA hay una zona de peligro: BEFORE_S antes de que llegue y AFTER_S después de que pase.
// El hueco seguro es el tiempo libre entre zonas de peligro dentro del horizonte.

export const HORIZON_S = 12; // línea de tiempo visible
export const BEFORE_S = 2.0; // margen antes de que llegue el rival
export const AFTER_S = 1.0; // margen después de que pase
export const MIN_WINDOW_S = 3; // hueco mínimo para considerar "entra ya"
const FALLBACK_SPEED_MS = 45; // si no se conoce la velocidad de un rival (~160 km/h)
const MIN_SPEED_MS = 8; // un coche casi parado no se trata como "llega en 40 s"

// iRacing TrackSurface: 0 fuera de pista, 1 box, 2 entrando a boxes, 3 en pista
const SURFACE_OFF_TRACK = 0;
const SURFACE_ON_TRACK = 3;

/**
 * @param {{
 *   mySurface:number, myOnPitRoad:boolean, myPct:number, trackLengthM:number|null,
 *   cars:Array<{idx:number, carNum:string|number|null, pct:number, speed:number|null, surface:number, onPit?:number|boolean}>,
 *   myIdx:number, fallbackSpeedMs?:number
 * }} i
 * @returns {null | {state:"bad"|"wait"|"go", carNum:string|number|null, etaSec:number|null, waitSec:number|null,
 *   freeSec:number, danger:Array<{from:number,to:number}>}}
 */
export function computeRejoin(i) {
  if (i.mySurface !== SURFACE_OFF_TRACK || i.myOnPitRoad) return null;
  if (!(i.trackLengthM > 0) || !(i.myPct >= 0)) return null;
  const fallback = i.fallbackSpeedMs > 0 ? i.fallbackSpeedMs : FALLBACK_SPEED_MS;

  const threats = [];
  for (const c of i.cars) {
    if (c.idx === i.myIdx || c.surface !== SURFACE_ON_TRACK || c.onPit || !(c.pct >= 0)) continue;
    let d = i.myPct - c.pct; // >0: el rival está por detrás
    if (d < -0.5) d += 1;
    if (d > 0.5) d -= 1;
    const speed = Math.max(MIN_SPEED_MS, Number.isFinite(c.speed) ? c.speed : fallback);
    const eta = (d * i.trackLengthM) / speed;
    if (eta < -AFTER_S || eta > HORIZON_S + BEFORE_S) continue;
    threats.push({ carNum: c.carNum ?? null, eta });
  }
  threats.sort((a, b) => a.eta - b.eta);

  // Zonas de peligro fusionadas, recortadas a [0, HORIZON_S]
  const danger = [];
  for (const t of threats) {
    const from = Math.max(0, t.eta - BEFORE_S);
    const to = Math.min(HORIZON_S, t.eta + AFTER_S);
    if (to <= from) continue;
    const last = danger.at(-1);
    if (last && from <= last.to) last.to = Math.max(last.to, to);
    else danger.push({ from, to });
  }

  // Primer hueco seguro de al menos MIN_WINDOW_S
  let cursor = 0;
  let win = null;
  for (const z of [...danger, { from: HORIZON_S, to: HORIZON_S }]) {
    if (z.from - cursor >= MIN_WINDOW_S) { win = { start: cursor, end: z.from }; break; }
    cursor = Math.max(cursor, z.to);
  }

  const nearest = threats.find((t) => t.eta >= 0) ?? null;
  const inDangerNow = danger.length > 0 && danger[0].from <= 0;

  if (win && win.start <= 0) {
    return { state: "go", carNum: nearest?.carNum ?? null, etaSec: nearest?.eta ?? null, waitSec: 0, freeSec: round1(win.end - win.start), danger };
  }
  // Un coche encima (llega o está pasando ahora): no entres. Si ya pasó, toca esperar el hueco.
  if (inDangerNow && nearest && nearest.eta <= BEFORE_S) {
    return { state: "bad", carNum: nearest.carNum, etaSec: round1(nearest.eta), waitSec: win ? round1(win.start) : null, freeSec: 0, danger };
  }
  const blocker = nearest ?? threats.at(-1) ?? null;
  return {
    state: "wait", carNum: blocker?.carNum ?? null, etaSec: blocker ? round1(Math.max(0, blocker.eta)) : null,
    waitSec: win ? round1(win.start) : null, freeSec: win ? round1(win.end - win.start) : 0, danger,
  };
}

const round1 = (n) => Math.round(n * 10) / 10;

/**
 * Evita parpadeos: el widget solo aparece tras HOLD_MS fuera de pista (una rueda en la hierba no cuenta)
 * y se mantiene LINGER_MS tras volver a pista para no cortar el aviso justo al entrar.
 */
export function createRejoinTracker({ holdMs = 700, lingerMs = 600 } = {}) {
  let offSince = null;
  let lastActive = null;
  let lastValue = null;
  return function update(value, nowMs) {
    if (!value) {
      offSince = null;
      if (lastValue && lastActive != null && nowMs - lastActive < lingerMs) return { ...lastValue, state: "go", waitSec: 0, linger: true };
      lastValue = null;
      return null;
    }
    offSince ??= nowMs;
    if (nowMs - offSince < holdMs) return null;
    lastActive = nowMs;
    lastValue = value;
    return value;
  };
}
