import { test } from "node:test";
import assert from "node:assert/strict";
import { computeRejoin, createRejoinTracker } from "../rejoin.mjs";

const L = 5000; // pista de 5 km
// Coche a `m` metros por detrás de mi punto (myPct = 0.5) a `v` m/s
const behind = (idx, num, m, v, extra = {}) => ({ idx, carNum: num, pct: 0.5 - m / L, speed: v, surface: 3, ...extra });
const base = { mySurface: 0, myOnPitRoad: false, myPct: 0.5, trackLengthM: L, myIdx: 0 };

test("solo se activa fuera de pista y fuera de boxes", () => {
  assert.equal(computeRejoin({ ...base, mySurface: 3, cars: [] }), null);
  assert.equal(computeRejoin({ ...base, myOnPitRoad: true, cars: [] }), null);
  assert.equal(computeRejoin({ ...base, cars: [] }).state, "go");
});

test("sin tráfico: entra ya con el hueco completo", () => {
  const r = computeRejoin({ ...base, cars: [behind(1, "27", 2000, 50)] }); // llega en 40 s
  assert.equal(r.state, "go");
  assert.equal(r.freeSec, 12);
  assert.deepEqual(r.danger, []);
});

test("coche encima (llega en 1,8 s): no entres", () => {
  const r = computeRejoin({ ...base, cars: [behind(1, "27", 90, 50)] });
  assert.equal(r.state, "bad");
  assert.equal(r.carNum, "27");
  assert.equal(r.etaSec, 1.8);
});

test("coche a 4 s: espera hasta que pase y luego hay hueco", () => {
  const r = computeRejoin({ ...base, cars: [behind(1, "27", 200, 50)] }); // eta 4 s, peligro 2..5
  assert.equal(r.state, "wait");
  assert.equal(r.carNum, "27");
  // Hueco previo de 2 s (< 3 s): no sirve; el seguro empieza a los 5 s
  assert.equal(r.waitSec, 5);
  assert.equal(r.freeSec, 7);
});

test("hueco previo de 3 s o más: entra ya", () => {
  const r = computeRejoin({ ...base, cars: [behind(1, "27", 300, 50)] }); // eta 6 s, peligro desde 4 s
  assert.equal(r.state, "go");
  assert.equal(r.freeSec, 4);
});

test("rival más rápido tiene margen mayor porque la ETA usa SU velocidad", () => {
  const lento = computeRejoin({ ...base, cars: [behind(1, "5", 300, 30)] }); // eta 10 s
  const rapido = computeRejoin({ ...base, cars: [behind(1, "5", 300, 75)] }); // eta 4 s
  assert.equal(lento.state, "go");
  assert.notEqual(rapido.state, "go");
});

test("dos coches seguidos fusionan la zona de peligro", () => {
  const r = computeRejoin({ ...base, cars: [behind(1, "27", 150, 50), behind(2, "8", 250, 50)] }); // eta 3 y 5
  assert.equal(r.danger.length, 1);
  assert.equal(r.state, "wait");
});

test("coche que me pasa justo ahora y velocidad desconocida", () => {
  const pasando = computeRejoin({ ...base, cars: [{ idx: 1, carNum: "9", pct: 0.5 + 20 / L, speed: 50, surface: 3 }] }); // 0,4 s por delante
  assert.notEqual(pasando.state, "go");
  const sinVel = computeRejoin({ ...base, cars: [behind(1, "3", 80, null)], fallbackSpeedMs: 45 }); // 2 s con la velocidad de reserva
  assert.equal(sinVel.state, "bad");
});

test("ignora coches en boxes, fuera de pista o sin datos, y a mí mismo", () => {
  const r = computeRejoin({ ...base, cars: [behind(1, "1", 50, 50, { onPit: 1 }), behind(2, "2", 50, 50, { surface: 0 }), behind(0, "me", 50, 50), behind(3, "3", 50, 50, { pct: -1 })] });
  assert.equal(r.state, "go");
});

test("cruce de meta: el rival está por detrás aunque su pct sea mayor", () => {
  const r = computeRejoin({ ...base, myPct: 0.01, cars: [{ idx: 1, carNum: "4", pct: 0.995, speed: 50, surface: 3 }] }); // 50 m detrás
  assert.equal(r.state, "bad");
});

test("tracker: no aparece hasta 700 ms fuera de pista y se mantiene un instante al volver", () => {
  const tr = createRejoinTracker({ holdMs: 700, lingerMs: 600 });
  const v = { state: "wait", carNum: "27", waitSec: 3, freeSec: 5, danger: [] };
  assert.equal(tr(v, 0), null);
  assert.equal(tr(v, 500), null);
  assert.equal(tr(v, 800).state, "wait");
  assert.equal(tr(null, 1000).linger, true);
  assert.equal(tr(null, 1500), null);
});
