// Plan de relevos de equipo (endurance): fichas de piloto (ritmo, consumo, iRating, máximo al volante) y reparto de stints
// con el ritmo y el consumo de CADA piloto. Puro (sin React). Las fichas vienen de iFuel (texto exportado), de un .ibt o se escriben a mano.
export type ProfileSource = "manual" | "ifuel" | "ibt";
export type DriverProfile = { id: string; name: string; lapS: number; fuelPerLap: number; iRating: number | null; maxDriveMin: number; seq?: number; source: ProfileSource };

export const MAX_DRIVERS = 12;
export const MAX_SEQ = 4;
export const DEFAULT_SEQ = 2;
const MAX_NAME = 40;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const cleanName = (v: unknown) => (typeof v === "string" ? Array.from(v, (c) => (c.charCodeAt(0) < 32 ? " " : c)).join("").trim().slice(0, MAX_NAME) : "");
const inRange = (v: number | null, lo: number, hi: number) => v != null && v >= lo && v <= hi;

/** Un piloto sin ritmo y consumo válidos no puede entrar en el reparto. */
export const hasData = (p: DriverProfile) => inRange(p.lapS, 20, 1200) && inRange(p.fuelPerLap, 0.05, 60);

export function newProfile(name: string, over: Partial<DriverProfile> = {}, now = Date.now()): DriverProfile {
  return { id: now.toString(36) + Math.random().toString(36).slice(2, 6), name: cleanName(name) || "Piloto", lapS: 0, fuelPerLap: 0, iRating: null, maxDriveMin: 0, source: "manual", ...over };
}

const PREFIX = "ifuel-piloto/1 ";

/** Ficha que un piloto con iFuel pega en Discord: una línea, sin datos personales más allá de lo que él decide compartir. */
export function exportProfile(p: Pick<DriverProfile, "name" | "lapS" | "fuelPerLap" | "iRating">, car = "", track = ""): string {
  return PREFIX + JSON.stringify({ n: cleanName(p.name), l: Math.round(p.lapS * 1000) / 1000, f: Math.round(p.fuelPerLap * 1000) / 1000, r: p.iRating ?? undefined, c: cleanName(car), t: cleanName(track) });
}

/** Lee todas las fichas que encuentre en un texto pegado (una por línea o mezcladas con otro texto). */
export function parseProfiles(text: string): { profiles: DriverProfile[]; car: string; track: string; rejected: number } {
  const out: DriverProfile[] = [];
  let rejected = 0, car = "", track = "";
  if (typeof text !== "string") return { profiles: out, car, track, rejected };
  let from = 0;
  for (;;) {
    const i = text.indexOf(PREFIX, from);
    if (i < 0 || out.length >= MAX_DRIVERS) break;
    const start = i + PREFIX.length;
    const nl = text.indexOf("\n", start);
    const line = text.slice(start, nl < 0 ? undefined : nl);
    from = nl < 0 ? text.length : nl;
    try {
      const o = JSON.parse(line.slice(0, line.lastIndexOf("}") + 1)) as Record<string, unknown>;
      const lapS = num(o.l), fuel = num(o.f), ir = num(o.r);
      if (!inRange(lapS, 20, 1200) || !inRange(fuel, 0.05, 60) || (ir != null && !inRange(ir, 0, 30000))) { rejected++; continue; }
      out.push(newProfile(cleanName(o.n) || "Piloto", { lapS: lapS!, fuelPerLap: fuel!, iRating: ir != null ? Math.round(ir) : null, source: "ifuel" }, Date.now() + out.length));
      car = car || cleanName(o.c); track = track || cleanName(o.t);
    } catch { rejected++; }
  }
  return { profiles: out, car, track, rejected };
}

const seqOk = (n: number | null | undefined): n is number => n != null && n >= 1 && n <= MAX_SEQ;

/** Lee el equipo guardado descartando lo que no tenga la forma esperada. */
export function parseTeam(raw: unknown): DriverProfile[] {
  let arr: unknown = raw;
  if (typeof raw === "string") { try { arr = JSON.parse(raw); } catch { return []; } }
  if (!Array.isArray(arr)) return [];
  const out: DriverProfile[] = [];
  for (const x of arr) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const id = cleanName(o.id), name = cleanName(o.name);
    const lapS = num(o.lapS), fuel = num(o.fuelPerLap), max = num(o.maxDriveMin), ir = num(o.iRating);
    if (!id || !name || lapS == null || fuel == null || max == null || max < 0 || max > 2000 || lapS < 0 || fuel < 0) continue;
    const source: ProfileSource = o.source === "ifuel" || o.source === "ibt" ? o.source : "manual";
    out.push({ id, name, lapS, fuelPerLap: fuel, iRating: ir != null && ir >= 0 && ir <= 30000 ? Math.round(ir) : null, maxDriveMin: max, ...(seqOk(num(o.seq)) ? { seq: Math.round(num(o.seq)!) } : {}), source });
    if (out.length >= MAX_DRIVERS) break;
  }
  return out;
}

export type TeamInput = {
  durationMin: number; tankL: number; pitLossS: number; driverChangeS: number; marginLaps: number;
  maxStintMin: number; // máximo continuo al volante (0 = sin límite)
  maxTotalMin: number; // máximo por piloto en toda la carrera (0 = sin límite)
  seqStints?: number; // stints seguidos por turno de piloto (1–4; por defecto 2: se dobla). Cada piloto puede fijar el suyo (seq)
  mode: "equal" | "pace"; // equal: reparto equilibrado · pace: más vueltas a los más rápidos (hasta +50 % sobre el reparto igual)
};
export type TeamStint = { n: number; driverId: string; name: string; fromLap: number; laps: number; startS: number; endS: number; driveS: number; refuelL: number | null; fuelL: number };
export type TeamPlan = {
  totalLaps: number; stops: number; pitTimeS: number; totalFuelL: number; stints: TeamStint[];
  drivers: { id: string; name: string; driveS: number; pct: number; stints: number }[]; warnings: string[];
} | null;

const MODE_CAP = 1.5;

export function planTeam(inp: TeamInput, team: DriverProfile[]): TeamPlan {
  const durationS = inp.durationMin * 60;
  const usable = team.filter(hasData);
  if (!(durationS > 0) || !(inp.tankL > 0) || usable.length === 0) return null;
  const warnings: string[] = [];
  for (const p of team) if (!hasData(p)) warnings.push(`${p.name} no tiene ritmo y consumo: no entra en el reparto`);
  const share = durationS / usable.length;
  const totalCap = inp.maxTotalMin > 0 ? inp.maxTotalMin * 60 : inp.mode === "pace" ? share * MODE_CAP : Infinity;
  const capOf = (p: DriverProfile) => Math.min(totalCap, p.maxDriveMin > 0 ? p.maxDriveMin * 60 : Infinity);
  const drove = new Map<string, number>(usable.map((p) => [p.id, 0]));
  const count = new Map<string, number>(usable.map((p) => [p.id, 0]));
  const stints: TeamStint[] = [];
  let t = 0, lap = 1, prev: string | null = null, pitTime = 0, relaxed = false, streak = 0;
  const teamSeq = Math.min(MAX_SEQ, Math.max(1, Math.round(inp.seqStints ?? DEFAULT_SEQ)));
  const seqOf = (p: DriverProfile) => (seqOk(p.seq) ? p.seq : teamSeq);

  const maxLapsFor = (p: DriverProfile) => {
    let m = Math.floor(inp.tankL / p.fuelPerLap - Math.max(0, inp.marginLaps));
    if (inp.maxStintMin > 0) m = Math.min(m, Math.floor((inp.maxStintMin * 60) / p.lapS));
    return m;
  };
  for (let guard = 0; t < durationS && guard < 200; guard++) {
    const can = usable.filter((p) => maxLapsFor(p) >= 1);
    if (!can.length) return null;
    const remaining = (p: DriverProfile) => capOf(p) - (drove.get(p.id) ?? 0);
    // el piloto que está en su turno sigue (stints seguidos) mientras le queden turnos, tiempo y combustible por vuelta
    const stay: DriverProfile | undefined = prev != null && streak > 0 && streak < seqOf(can.find((p) => p.id === prev) ?? usable[0]) ? can.find((p) => p.id === prev && remaining(p) >= p.lapS) : undefined;
    let pool = stay ? [stay] : can.filter((p) => remaining(p) >= p.lapS && (usable.length < 2 || p.id !== prev));
    if (!pool.length) { // todos al tope: se relaja, con aviso
      pool = can.filter((p) => usable.length < 2 || p.id !== prev);
      if (!pool.length) pool = can;
      relaxed = true;
    }
    const pick: DriverProfile = stay ?? (inp.mode === "pace"
      ? pool.reduce((a, b) => (b.lapS < a.lapS ? b : a))
      : pool.reduce((a, b) => ((drove.get(b.id) ?? 0) < (drove.get(a.id) ?? 0) ? b : a)));
    let laps = Math.min(maxLapsFor(pick), Math.ceil((durationS - t) / pick.lapS));
    if (!relaxed || remaining(pick) >= pick.lapS) laps = Math.max(1, Math.min(laps, Math.floor(Math.max(remaining(pick), pick.lapS) / pick.lapS)));
    const driveS = laps * pick.lapS;
    const start = t;
    t += driveS;
    const last = t >= durationS;
    let refuel: number | null = null;
    if (!last) {
      const more = streak + 1 < seqOf(pick) && remaining(pick) - driveS >= pick.lapS;
      const swap = usable.length > 1 && !more ? Math.max(0, inp.driverChangeS) : 0;
      const loss = Math.max(0, inp.pitLossS) + swap;
      t += loss; pitTime += loss;
      refuel = Math.min(inp.tankL, laps * pick.fuelPerLap + Math.max(0, inp.marginLaps) * pick.fuelPerLap);
    }
    stints.push({ n: stints.length + 1, driverId: pick.id, name: pick.name, fromLap: lap, laps, startS: start, endS: start + driveS, driveS, refuelL: refuel, fuelL: laps * pick.fuelPerLap });
    lap += laps;
    drove.set(pick.id, (drove.get(pick.id) ?? 0) + driveS);
    count.set(pick.id, (count.get(pick.id) ?? 0) + 1);
    streak = prev === pick.id ? streak + 1 : 1;
    prev = pick.id;
  }
  // El repostaje de cada parada es para el SIGUIENTE stint: se recalcula con el consumo del piloto que sale
  for (let k = 0; k < stints.length - 1; k++) {
    const nx = usable.find((p) => p.id === stints[k + 1].driverId)!;
    stints[k].refuelL = Math.min(inp.tankL, (stints[k + 1].laps + Math.max(0, inp.marginLaps)) * nx.fuelPerLap);
  }
  const totalDrive = [...drove.values()].reduce((a, b) => a + b, 0) || 1;
  const drivers = usable.map((p) => ({ id: p.id, name: p.name, driveS: drove.get(p.id) ?? 0, pct: ((drove.get(p.id) ?? 0) / totalDrive) * 100, stints: count.get(p.id) ?? 0 }));
  for (const d of drivers) if (d.stints === 0) warnings.push(`${d.name} no conduce en este plan`);
  if (inp.mode === "equal" && drivers.length > 1) {
    const pcts = drivers.filter((d) => d.stints > 0).map((d) => d.pct);
    if (pcts.length > 1 && Math.max(...pcts) - Math.min(...pcts) > 12) warnings.push("Reparto desigual: los turnos fijados (stints seguidos) y el orden sin repetir piloto no dan para igualar el tiempo; ajusta los seguidos o prueba otro orden");
  }
  if (relaxed) warnings.push("Se han superado los máximos de conducción de algún piloto: hacen falta más pilotos o más margen");
  if (inp.mode === "pace" && !(inp.maxTotalMin > 0)) warnings.push("Modo ritmo: ningún piloto pasa de un 50 % más del reparto igual (pon un máximo si la carrera tiene otro tope)");
  return { totalLaps: lap - 1, stops: stints.length - 1, pitTimeS: pitTime, totalFuelL: stints.reduce((a, s) => a + s.fuelL, 0), stints, drivers, warnings };
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const hhmm = (s: number) => `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`;

/** Texto para pegar en Discord. */
export function teamPlanText(title: string, plan: NonNullable<TeamPlan>): string {
  const lines = plan.stints.map((s) => `S${s.n} ${s.name}: ${s.laps} v (V${s.fromLap}) ${hhmm(s.startS)}–${hhmm(s.endS)}${s.refuelL != null ? ` → repostar ${Math.round(s.refuelL)} L` : " → meta"}`);
  const per = plan.drivers.map((d) => `${d.name} ${mmss(d.driveS)} (${Math.round(d.pct)} %, ${d.stints} stints)`).join(" · ");
  return [title, `${plan.totalLaps} vueltas · ${plan.stops} paradas · ${Math.round(plan.pitTimeS)} s en boxes`, ...lines, per, ...plan.warnings.map((w) => `⚠ ${w}`)].join("\n");
}
