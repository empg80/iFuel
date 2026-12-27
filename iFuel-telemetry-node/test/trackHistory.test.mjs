import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createTrackHistory, sessionKind, historyKey } from "../trackHistory.mjs";

test("sessionKind y clave", () => {
  assert.equal(sessionKind("Race"), "race");
  assert.equal(sessionKind("Lone Qualify"), "quali");
  assert.equal(sessionKind("Open Practice"), "practice");
  assert.equal(historyKey("fuji", "gt3"), "fuji|gt3");
  assert.equal(historyKey("", "gt3"), null);
});
test("récords por tipo y persistencia", () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "th-")), "h.json");
  const h = createTrackHistory(f);
  assert.equal(h.recordLap("a|b", "race", 100), true);
  assert.equal(h.recordLap("a|b", "race", 101), false);
  assert.equal(h.recordLap("a|b", "race", 99.5), true);
  assert.equal(h.recordLap("a|b", "quali", 5), false); // inválida
  h.recordFuel("a|b", 3);
  h.recordFuel("a|b", 4);
  h.save();
  const h2 = createTrackHistory(f);
  assert.equal(h2.get("a|b").best.race, 99.5);
  assert.ok(Math.abs(h2.get("a|b").fuelPerLap - 3.3) < 1e-9);
});
test("archivo corrupto no rompe", () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "th-")), "h.json");
  fs.writeFileSync(f, "{nope");
  assert.equal(createTrackHistory(f).get("x"), null);
});

test("recordPitLoss guarda la última pérdida de parada del circuito+coche", async () => {
  const { createTrackHistory } = await import("../trackHistory.mjs");
  const h = createTrackHistory(null);
  h.recordPitLoss("spielberg gp|bmwm8gte", { loss: 21.52, liters: 20.4, rate: 1.4321 });
  assert.deepEqual(h.get("spielberg gp|bmwm8gte").pitLoss, { loss: 21.5, liters: 20.4, rate: 1.43 });
  h.recordPitLoss("x|y", { loss: 500 }); // absurdo: se ignora
  assert.equal(h.get("x|y"), null);
});

test("historial: escritura atómica y un archivo dañado se aparta en vez de perderse", async () => {
  const fs = await import("node:fs"); const os = await import("node:os"); const path = await import("node:path");
  const { createTrackHistory } = await import("../trackHistory.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ifuel-th-"));
  const file = path.join(dir, "trackHistory.json");
  fs.writeFileSync(file, "{ esto no es json");
  const h = createTrackHistory(file);
  assert.equal(h.get("a|b"), null);
  assert.equal(fs.existsSync(`${file}.corrupto`), true, "el dañado se conserva aparte");
  h.recordPitLoss("a|b", { loss: 20, liters: 10, rate: 1.4 });
  h.save();
  assert.equal(fs.existsSync(`${file}.tmp`), false, "no queda el temporal");
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8"))["a|b"].pitLoss.loss, 20);
});

test("meta (nombres y depósito) y ritmo medio de vueltas limpias", () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "th-")), "h.json");
  const h = createTrackHistory(f);
  h.recordMeta("monza|bmw", { track: "Monza", car: "BMW M8 GTE", tank: 90.04 });
  h.recordMeta("monza|bmw", { track: 5, car: null, tank: -3 }); // basura: no pisa nada
  for (const t of [110, 112, 111]) h.recordLap("monza|bmw", "race", t);
  h.save();
  const e = createTrackHistory(f).get("monza|bmw");
  assert.deepEqual([e.track, e.car, e.tank, e.avgN.race], ["Monza", "BMW M8 GTE", 90, 3]);
  assert.ok(e.avg.race > 110 && e.avg.race < 112);
});
