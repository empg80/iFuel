import { test } from "node:test";
import assert from "node:assert/strict";

const ref = { minKph: 100, apexM: 500, brakeStartM: 400, brakeLenM: 60, peakBrake: 0.9, throttleAfterApexM: 10, exitKph: 140, gear: 3 };
const mk = (lap, loss, over = {}) => ({ lap, loss, ...ref, ...over });
const corner = (id, rows) => ({ id, apexM: id * 500, ref, rows, tips: [], incidents: [], stats: {} });

test("lapAdvice: ordena pérdidas y separa lo que hiciste mejor", async () => {
  const { lapAdvice } = await import("../src/utils/lapAdvice.ts");
  const a = lapAdvice([
    corner(1, [mk(5, 0.05)]), corner(2, [mk(5, 0.3)]), corner(3, [mk(5, -0.06)]), corner(4, [mk(5, 0.01)]), corner(5, [mk(9, 1)]),
  ], 5);
  assert.deepEqual(a.losses.map((x) => x.id), [2, 1]);
  assert.deepEqual(a.gains.map((x) => x.id), [3]);
  assert.ok(Math.abs(a.cornerLossS - (0.05 + 0.3 - 0.06 + 0.01)) < 1e-9);
});

test("lapAdvice: consejos de frenada, velocidad mínima y gas", async () => {
  const { cornerTipsForLap } = await import("../src/utils/lapAdvice.ts");
  const t = cornerTipsForLap(ref, { ...ref, brakeStartM: 380, minKph: 95, throttleAfterApexM: 30 }, 0.2);
  assert.ok(t.some((s) => s.includes("20 m antes")));
  assert.ok(t.some((s) => s.includes("5 km/h")));
  assert.ok(t.some((s) => s.includes("20 m más tarde tras el vértice")));
});

test("lapAdvice: sin diferencias claras no inventa consejos, salvo la nota de trazada si pierdes", async () => {
  const { cornerTipsForLap } = await import("../src/utils/lapAdvice.ts");
  assert.deepEqual(cornerTipsForLap(ref, { ...ref }, 0), []);
  assert.equal(cornerTipsForLap(ref, { ...ref }, 0.1).length, 1);
});
