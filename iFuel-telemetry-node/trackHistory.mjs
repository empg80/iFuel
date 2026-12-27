// Histórico por circuito + coche: mejores vueltas (carrera / qualy / práctica) y consumo por vuelta.
// Se guarda en trackHistory.json (userData) y sirve de semilla del cálculo de combustible en sesiones futuras.
import fs from "node:fs";

const FUEL_ALPHA = 0.3;
const AVG_ALPHA = 0.2; // media móvil del ritmo de vueltas limpias
const MAX_ENTRIES = 300;

export const sessionKind = (type) => (/race/i.test(type ?? "") ? "race" : /qual/i.test(type ?? "") ? "quali" : "practice");
export const historyKey = (track, car) => (track && car ? `${track}|${car}` : null);

export function createTrackHistory(file) {
  let data = {};
  try {
    if (file && fs.existsSync(file)) data = JSON.parse(fs.readFileSync(file, "utf8")) ?? {};
  } catch {
    // archivo ilegible: se aparta (no se pierde) y se empieza limpio
    try { if (file) fs.renameSync(file, `${file}.corrupto`); } catch { /* ignorar */ }
    data = {};
  }
  let dirty = false;

  const entry = (key) => (data[key] ??= { best: {}, fuelPerLap: null, fuelSamples: 0, updated: 0 });
  return {
    get(key) {
      return key ? (data[key] ?? null) : null;
    },
    /** Devuelve true si es un nuevo récord de ese tipo de sesión. */
    recordLap(key, kind, lapTime) {
      if (!key || !(lapTime > 20) || !(lapTime < 1200)) return false;
      const e = entry(key);
      const prev = e.best[kind];
      e.updated = Date.now();
      // ritmo medio (vueltas sin parada): sirve de ritmo de carrera cuando se planifica sin iRacing
      e.avg ??= {};
      e.avg[kind] = e.avg[kind] == null ? lapTime : e.avg[kind] * (1 - AVG_ALPHA) + lapTime * AVG_ALPHA;
      e.avgN ??= {};
      e.avgN[kind] = (e.avgN[kind] ?? 0) + 1;
      dirty = true;
      if (prev == null || lapTime < prev) {
        e.best[kind] = lapTime;
        dirty = true;
        return true;
      }
      return false;
    },
    /** Nombres visibles y capacidad del depósito: permiten elegir coche y circuito en el planificador sin iRacing. */
    recordMeta(key, { track, car, tank } = {}) {
      if (!key) return;
      const e = entry(key);
      const t = typeof track === "string" ? track.slice(0, 80) : null;
      const c = typeof car === "string" ? car.slice(0, 80) : null;
      const k = Number.isFinite(tank) && tank > 1 && tank < 1000 ? +tank.toFixed(1) : null;
      if ((t && e.track !== t) || (c && e.car !== c) || (k && e.tank !== k)) {
        if (t) e.track = t;
        if (c) e.car = c;
        if (k) e.tank = k;
        dirty = true;
      }
    },
    recordFuel(key, perLap) {
      if (!key || !(perLap > 0.05) || !(perLap < 50)) return;
      const e = entry(key);
      e.fuelPerLap = e.fuelPerLap == null ? perLap : e.fuelPerLap * (1 - FUEL_ALPHA) + perLap * FUEL_ALPHA;
      e.fuelSamples += 1;
      e.updated = Date.now();
      dirty = true;
    },
    /** Última pérdida de parada medida (segundos), con los litros repostados y el ritmo de repostaje (L/s) de esa parada. */
    recordPitLoss(key, { loss, liters, rate } = {}) {
      if (!key || !(loss > 0) || !(loss <= 180)) return;
      const e = entry(key);
      e.pitLoss = { loss: +loss.toFixed(1), liters: Number.isFinite(liters) ? +liters.toFixed(1) : null, rate: rate > 0 ? +rate.toFixed(2) : null };
      e.updated = Date.now();
      dirty = true;
    },
    save() {
      if (!dirty || !file) return;
      try {
        const keys = Object.keys(data);
        if (keys.length > MAX_ENTRIES) {
          keys.sort((a, b) => (data[a].updated ?? 0) - (data[b].updated ?? 0));
          for (const k of keys.slice(0, keys.length - MAX_ENTRIES)) delete data[k];
        }
        // escritura atómica: un corte a mitad no deja el historial (mejores vueltas, consumos) corrupto
        const tmp = `${file}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(data, null, 1), "utf8");
        fs.renameSync(tmp, file);
        dirty = false;
      } catch (e) {
        console.error("Error guardando trackHistory:", e);
      }
    },
  };
}
