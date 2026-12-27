import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHistory, carsOf, tracksOf } from "../src/utils/historyEntries.ts";

const raw = {
  "monza full|bmwm8gte": { best: { race: 110, practice: 109.5 }, avg: { race: 111.2 }, avgN: { race: 8 }, fuelPerLap: 3.1, pitLoss: { loss: 21.5 }, track: "Autodromo Nazionale Monza", car: "BMW M8 GTE", tank: 90, updated: 5 },
  "spa up|bmwm8gte": { best: { practice: 140 }, fuelPerLap: 4.2, updated: 9 },
  "monza full|mx5": { best: { quali: 120 }, updated: 1 },
  "vacio|x": { best: {} },
  "sin-clave": { fuelPerLap: 2 },
};
test("parseHistory: ritmo medio si hay ≥3 vueltas, si no el mejor con margen; descarta lo inútil", () => {
  const l = parseHistory(raw);
  assert.deepEqual(l.map((e) => e.key), ["spa up|bmwm8gte", "monza full|bmwm8gte", "monza full|mx5"], "orden: más reciente primero");
  const m = l.find((e) => e.key === "monza full|bmwm8gte");
  assert.deepEqual([m.lapS, m.lapSource, m.tankL, m.fuelPerLap, m.pitLossS, m.laps, m.track, m.car], [111.2, "avg", 90, 3.1, 22, 8, "Autodromo Nazionale Monza", "BMW M8 GTE"]);
  const spa = l.find((e) => e.key === "spa up|bmwm8gte");
  assert.equal(spa.lapS, 144.2); assert.equal(spa.lapSource, "best"); assert.equal(spa.track, "Spa Up"); assert.equal(spa.tankL, null);
  assert.equal(l.find((e) => e.key === "monza full|mx5").lapS, 123.6, "qualy sola: +3 %");
});
test("coches y circuitos de un coche", () => {
  const l = parseHistory(raw);
  assert.deepEqual(carsOf(l).map((c) => c.name), ["BMW M8 GTE", "Mx5"]);
  assert.deepEqual(tracksOf(l, "bmwm8gte").map((e) => e.track), ["Autodromo Nazionale Monza", "Spa Up"]);
});
test("entrada inválida", () => { assert.deepEqual(parseHistory(null), []); assert.deepEqual(parseHistory("x"), []); });
