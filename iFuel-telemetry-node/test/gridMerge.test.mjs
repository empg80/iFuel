import test from "node:test";
import assert from "node:assert/strict";
import { mergeMissingCars } from "../gridOrder.mjs";

test("añade los que faltan tras el último, por parrilla", () => {
  const ranks = new Map([[5, 0], [6, 1], [7, 2]]);
  const r = mergeMissingCars(new Set([1, 2]), [{ idx: 7, totalProgress: 0.9 }, { idx: 5, totalProgress: 0.8 }, { idx: 1, totalProgress: 1.1 }], 2, ranks);
  assert.deepEqual(r.map((c) => [c.idx, c.pos]), [[5, 3], [7, 4]]);
});
test("sin parrilla ordena por progreso", () => {
  const r = mergeMissingCars(new Set(), [{ idx: 3, totalProgress: 0.5 }, { idx: 4, totalProgress: 0.9 }], 0);
  assert.deepEqual(r.map((c) => c.idx), [4, 3]);
});
