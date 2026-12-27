import { test } from "node:test";
import assert from "node:assert/strict";
import { proactiveFor, initialProactiveMemory } from "../src/engineer/proactive.ts";

const ALL = ["fuelLaps", "incidents", "milestones", "position"];
function run(steps, enabled = ALL) {
  let mem = initialProactiveMemory(); const out = [];
  for (const [ms, st] of steps) { const r = proactiveFor(mem, st, enabled, ms); mem = r.mem; out.push(...r.say); }
  return out;
}

test("sin avisos activados no dice nada", () => {
  assert.deepEqual(run([[0, { estLaps: 1.5, sessionType: "Race" }]], []), []);
});
test("gasolina: avisa al cruzar 4 y 2 una sola vez cada umbral y vuelve a avisar tras repostar", () => {
  const f = (l) => [0, { estLaps: l }];
  const say = run([f(6), f(4.2), [1000, { estLaps: 3.9 }], [2000, { estLaps: 3.5 }], [3000, { estLaps: 1.9 }], [4000, { estLaps: 1.5 }], [5000, { estLaps: 20 }], [6000, { estLaps: 3 }]]);
  assert.deepEqual(say, ["Gasolina para menos de 4 vueltas", "Gasolina para menos de 2 vueltas", "Gasolina para menos de 4 vueltas"]);
});
test("gasolina: si se salta el umbral de 4 (p. ej. entra con 1,8) solo dice el más bajo", () => {
  assert.deepEqual(run([[0, { estLaps: 8 }], [1000, { estLaps: 1.8 }]]), ["Gasolina para menos de 2 vueltas"]);
});
test("incidentes: espera 3 s, junta toques seguidos y no dice los de antes de arrancar", () => {
  const s = (n) => ({ standings: [{ incidents: n }] });
  const say = run([[0, s(2)], [1000, s(4)], [2000, s(6)], [5100, s(6)], [9000, s(6)], [20000, s(7)], [24000, s(7)]]);
  assert.deepEqual(say, ["Llevas 6 incidentes", "Llevas 7 incidentes"]);
});
test("incidentes: uno solo usa singular y una sesión nueva (baja a 0) no avisa", () => {
  const s = (n) => ({ standings: [{ incidents: n }] });
  assert.deepEqual(run([[0, s(0)], [1000, s(1)], [5000, s(1)], [9000, s(0)], [13000, s(0)]]), ["Llevas un incidente"]);
});
test("hitos por vueltas: mitad, 10 y 5, cada uno una vez, solo en carrera", () => {
  const r = (l) => ({ sessionType: "Race", sessionLapsRemainEx: l });
  const say = run([[0, r(30)], [1, r(16)], [2, r(15)], [3, r(14)], [4, r(10)], [5, r(9)], [6, r(5)], [7, r(4)]]);
  assert.deepEqual(say, ["Mitad de carrera", "Quedan 10 vueltas", "Quedan 5 vueltas"]);
  assert.deepEqual(run([[0, { sessionType: "Practice", sessionLapsRemainEx: 30 }], [1, { sessionType: "Practice", sessionLapsRemainEx: 5 }]]), []);
});
test("hitos por tiempo: 10 y 5 minutos", () => {
  const r = (s) => ({ sessionType: "Race", sessionTimeRemain: s });
  assert.deepEqual(run([[0, r(900)], [1, r(590)], [2, r(580)], [3, r(299)]]), ["Quedan 10 minutos", "Quedan 5 minutos"]);
});
test("posición: no dice la inicial, espera 3 s y diferencia subir de bajar", () => {
  const p = (n) => ({ sessionType: "Race", relativeMyPosition: n });
  const say = run([[0, p(5)], [1000, p(4)], [2000, p(5)], [3000, p(4)], [7000, p(4)], [9000, p(6)], [13000, p(6)]]);
  assert.deepEqual(say, ["Subes a la posición 4", "Bajas a la posición 6"]);
});
test("posición: en práctica no avisa", () => {
  assert.deepEqual(run([[0, { sessionType: "Practice", relativeMyPosition: 5 }], [9000, { sessionType: "Practice", relativeMyPosition: 3 }]]), []);
});
