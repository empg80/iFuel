import test from "node:test";
import assert from "node:assert/strict";
import { newProfile, hasData, exportProfile, parseProfiles, parseTeam, planTeam, teamPlanText, MAX_DRIVERS } from "../src/utils/teamPlan.ts";

const P = (name, lapS, fuel, extra = {}) => newProfile(name, { lapS, fuelPerLap: fuel, ...extra }, Math.floor(Math.random() * 1e9));
const BASE = { durationMin: 180, tankL: 75, pitLossS: 55, driverChangeS: 30, marginLaps: 1, maxStintMin: 0, maxTotalMin: 0, seqStints: 1, mode: "equal" };
const team = () => [P("Ana", 100, 3.0), P("Beto", 102, 3.1), P("Carlos", 104, 3.2)];

test("reparto equilibrado: con 1 stint por turno nadie repite seguido y el tiempo al volante es parecido", () => {
  const p = planTeam(BASE, team());
  assert.ok(p.totalLaps > 80 && p.stops >= 3);
  for (let i = 1; i < p.stints.length; i++) assert.notEqual(p.stints[i].driverId, p.stints[i - 1].driverId);
  // con pocos stints el reparto no puede ser exacto (5 stints entre 3 pilotos = 2/2/1): la diferencia no pasa de un stint
  const t = p.drivers.map((d) => d.driveS);
  const longest = Math.max(...p.stints.map((s) => s.driveS));
  assert.ok(Math.max(...t) - Math.min(...t) <= 2 * longest, JSON.stringify(t));
  const long = planTeam({ ...BASE, durationMin: 1440 }, team());
  const tl = long.drivers.map((d) => d.driveS);
  assert.ok(Math.max(...tl) - Math.min(...tl) < 0.05 * Math.max(...tl), "en 24 h el reparto es casi exacto: " + JSON.stringify(tl));
  assert.equal(p.stints.at(-1).refuelL, null);
  assert.equal(p.stints.slice(0, -1).every((s) => s.refuelL > 0), true);
});

test("la carrera cubre la duración y las vueltas encadenan", () => {
  const p = planTeam(BASE, team());
  assert.equal(p.stints.reduce((a, s) => a + s.laps, 0), p.totalLaps);
  p.stints.forEach((s, i) => { assert.equal(s.fromLap, 1 + p.stints.slice(0, i).reduce((a, x) => a + x.laps, 0)); });
  assert.ok(p.stints.at(-1).endS >= 180 * 60);
});

test("modo ritmo da más vueltas al rápido y hace más vueltas en total", () => {
  const eq = planTeam(BASE, team());
  const pace = planTeam({ ...BASE, mode: "pace" }, team());
  const share = (p, n) => p.drivers.find((d) => d.name === n).driveS;
  assert.ok(share(pace, "Ana") > share(eq, "Ana"));
  assert.ok(pace.totalLaps >= eq.totalLaps);
  assert.ok(pace.drivers.every((d) => d.driveS <= 180 * 60 / 3 * 1.5 + 110));
  assert.ok(pace.warnings.some((w) => /Modo ritmo/.test(w)));
});

test("respeta el máximo continuo y el máximo por piloto", () => {
  const p = planTeam({ ...BASE, maxStintMin: 30 }, team());
  assert.ok(p.stints.every((s) => s.driveS <= 30 * 60 + 1));
  const q = planTeam({ ...BASE, maxTotalMin: 70 }, team());
  assert.ok(q.drivers.every((d) => d.driveS <= 70 * 60 + 1));
});

test("máximo por piloto propio de la ficha", () => {
  const t = team(); t[0].maxDriveMin = 40;
  const p = planTeam(BASE, t);
  assert.ok(p.drivers.find((d) => d.name === "Ana").driveS <= 40 * 60 + 1);
});

test("máximos imposibles → se relajan y avisa", () => {
  const p = planTeam({ ...BASE, maxTotalMin: 20 }, team());
  assert.ok(p.warnings.some((w) => /máximos de conducción/.test(w)));
  assert.ok(p.stints.at(-1).endS >= 180 * 60);
});

test("sin datos: el piloto se excluye con aviso; sin ningún piloto válido → null", () => {
  const t = [...team(), newProfile("Dani")];
  const p = planTeam(BASE, t);
  assert.ok(p.warnings.some((w) => /Dani/.test(w)));
  assert.ok(!p.drivers.some((d) => d.name === "Dani"));
  assert.equal(planTeam(BASE, [newProfile("X")]), null);
  assert.equal(planTeam({ ...BASE, tankL: 0 }, team()), null);
  assert.equal(hasData(newProfile("X")), false);
});

test("un solo piloto: sin cambio de piloto ni repetición forzada", () => {
  const p = planTeam(BASE, [P("Solo", 100, 3)]);
  assert.ok(p.stops >= 2);
  assert.equal(p.pitTimeS, p.stops * 55);
});

test("el repostaje de cada parada usa el consumo del piloto que sale", () => {
  const t = [P("Gasta", 100, 5.0), P("Ahorra", 100, 2.0)];
  const p = planTeam({ ...BASE, tankL: 70 }, t);
  const k = p.stints.findIndex((s, i) => i < p.stints.length - 1 && p.stints[i + 1].name === "Ahorra");
  if (k >= 0) assert.ok(Math.abs(p.stints[k].refuelL - Math.min(70, (p.stints[k + 1].laps + 1) * 2.0)) < 1e-6);
});

test("exportar e importar fichas", () => {
  const txt = exportProfile({ name: "Ana", lapS: 101.234, fuelPerLap: 3.141, iRating: 2500 }, "Dallara P217", "Daytona");
  const r = parseProfiles(`hola equipo\n${txt}\notra cosa`);
  assert.equal(r.profiles.length, 1);
  assert.deepEqual([r.profiles[0].name, r.profiles[0].lapS, r.profiles[0].fuelPerLap, r.profiles[0].iRating, r.profiles[0].source], ["Ana", 101.234, 3.141, 2500, "ifuel"]);
  assert.deepEqual([r.car, r.track], ["Dallara P217", "Daytona"]);
});

test("importar descarta basura y fichas con valores absurdos", () => {
  const bad = ['ifuel-piloto/1 {"n":"A","l":5,"f":3}', 'ifuel-piloto/1 {"n":"B","l":100,"f":-1}', "ifuel-piloto/1 no es json", 'ifuel-piloto/1 {"n":"C","l":100,"f":3,"r":999999}'].join("\n");
  const r = parseProfiles(bad);
  assert.equal(r.profiles.length, 0);
  assert.equal(r.rejected, 4);
  assert.equal(parseProfiles(undefined).profiles.length, 0);
  const many = Array.from({ length: 40 }, (_, i) => exportProfile({ name: "P" + i, lapS: 100, fuelPerLap: 3, iRating: null })).join("\n");
  assert.equal(parseProfiles(many).profiles.length, MAX_DRIVERS);
});

test("parseTeam valida lo guardado", () => {
  const good = P("Ana", 100, 3);
  assert.equal(parseTeam([good, { id: "x" }, null, { ...good, lapS: "100" }, { ...good, maxDriveMin: -5 }, { ...good, name: "a\u0000b", id: "z" }]).length, 2);
  assert.deepEqual(parseTeam("no json"), []);
});

test("texto exportado del plan", () => {
  const p = planTeam(BASE, team());
  const t = teamPlanText("Daytona 24h", p);
  assert.match(t, /^Daytona 24h/);
  assert.match(t, /S1 \w+: \d+ v \(V1\) 0h00–/);
  assert.match(t, /→ meta/);
});

const runs = (p) => { const r = []; for (const s of p.stints) { if (r.at(-1)?.id === s.driverId) r.at(-1).n++; else r.push({ id: s.driverId, n: 1 }); } return r; };

test("stints seguidos: por defecto se dobla (2 por turno) y no se supera el máximo", () => {
  const { seqStints, ...noSeq } = BASE;
  const p = planTeam({ ...noSeq, durationMin: 720 }, team());
  const r = runs(p);
  assert.ok(r.every((x) => x.n <= 2), JSON.stringify(r));
  assert.ok(r.filter((x) => x.n === 2).length >= r.length - 2, "casi todos los turnos son dobles: " + JSON.stringify(r));
  // entre dos stints del mismo piloto no se paga cambio de piloto
  const first = p.stints.find((s, i) => i && p.stints[i - 1].driverId === s.driverId);
  assert.ok(first);
  const a = p.stints.findIndex((s, i) => i && p.stints[i - 1].driverId === s.driverId);
  assert.equal(p.stints[a].startS - p.stints[a - 1].endS, 55);
});

test("stints seguidos: cada piloto fija el suyo y manda sobre el del equipo", () => {
  const t = team(); t[0].seq = 3; t[1].seq = 1;
  const p = planTeam({ ...BASE, durationMin: 720, seqStints: 2 }, t);
  const r = runs(p);
  assert.ok(r.filter((x) => x.id === t[0].id).every((x) => x.n <= 3) && r.some((x) => x.id === t[0].id && x.n === 3));
  assert.ok(r.filter((x) => x.id === t[1].id).every((x) => x.n === 1));
  assert.ok(r.filter((x) => x.id === t[2].id).every((x) => x.n <= 2));
});

test("stints seguidos: el tope de conducción corta el turno y el cambio sí se paga", () => {
  const t = team(); t.forEach((x) => (x.maxDriveMin = 40));
  const p = planTeam({ ...BASE, durationMin: 120, seqStints: 4 }, t);
  for (let i = 1; i < p.stints.length; i++) {
    const same = p.stints[i].driverId === p.stints[i - 1].driverId;
    assert.equal(p.stints[i].startS - p.stints[i - 1].endS, same ? 55 : 85);
  }
});

test("parseTeam conserva seq válido y descarta el inválido", () => {
  const out = parseTeam([{ id: "a", name: "A", lapS: 100, fuelPerLap: 3, maxDriveMin: 0, seq: 3 }, { id: "b", name: "B", lapS: 100, fuelPerLap: 3, maxDriveMin: 0, seq: 9 }]);
  assert.equal(out[0].seq, 3);
  assert.equal(out[1].seq, undefined);
});
