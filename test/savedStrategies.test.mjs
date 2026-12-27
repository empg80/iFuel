import test from "node:test";
import assert from "node:assert/strict";
import { parseSaved, addStrategy, duplicateStrategy, removeStrategy, summarize, toText, MAX_SAVED, PLANNER_KEYS } from "../src/utils/savedStrategies.ts";

const V = { durationMin: 180, tankL: 75, lapS: 101.5, fuelPerLap: 3.15, pitLossS: 58, marginLaps: 1, drivers: 1, driverChangeS: 30, maxDriveMin: 0, maxTotalMin: 0, yellowPct: 0 };

test("guardar, duplicar y borrar", () => {
  let l = addStrategy([], "  Plan A  ", "P217", "Daytona", V, 1000);
  assert.equal(l[0].name, "Plan A");
  l = duplicateStrategy(l, l[0].id, 2000);
  assert.equal(l.length, 2);
  assert.equal(l[0].name, "Plan A (copia)");
  assert.notEqual(l[0].id, l[1].id);
  l = removeStrategy(l, l[0].id);
  assert.equal(l.length, 1);
});
test("misma marca de tiempo no repite id", () => {
  let l = addStrategy([], "a", "", "", V, 5);
  l = addStrategy(l, "b", "", "", V, 5);
  assert.notEqual(l[0].id, l[1].id);
});
test("parseSaved descarta basura y limita", () => {
  assert.deepEqual(parseSaved("no es json"), []);
  assert.deepEqual(parseSaved({}), []);
  const good = addStrategy([], "ok", "c", "t", V, 1);
  const bad = [{ id: "x", name: "sin valores" }, { id: "y", name: "nan", values: { ...V, tankL: "75" } }, null, 7, ...good];
  assert.equal(parseSaved(bad).length, 1);
  const many = Array.from({ length: 80 }, (_, i) => ({ ...good[0], id: "i" + i }));
  assert.equal(parseSaved(many).length, MAX_SAVED);
  assert.equal(parseSaved([{ ...good[0], name: "a\u0000b" }])[0].name, "a b");
});
test("resumen: más depósito = menos paradas; sin datos → null", () => {
  const a = summarize(V), b = summarize({ ...V, tankL: 150 });
  assert.ok(a.stops > b.stops);
  assert.ok(a.pitTimeS > b.pitTimeS);
  assert.equal(summarize({ ...V, fuelPerLap: 0 }), null);
  assert.equal(PLANNER_KEYS.length, 11);
});
test("texto exportado incluye stints y avisos", () => {
  const s = addStrategy([], "Daytona 3h", "P217", "Daytona", V, 1)[0];
  const t = toText(s);
  assert.match(t, /Daytona 3h — P217 · Daytona/);
  assert.match(t, /S1: \d+ v \(desde V1\) → repostar \d+ L/);
  assert.match(t, /→ meta/);
  assert.match(toText({ ...s, values: { ...V, fuelPerLap: 0 } }), /Sin plan/);
});
