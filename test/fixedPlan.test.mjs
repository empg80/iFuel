import test from "node:test";
import assert from "node:assert/strict";
import { nextFixedStop, checkFixedPlan, stepMultiple } from "../src/utils/fixedPlan.ts";

const plan = { stops: [{ lap: 10, refuelL: 20 }, { lap: 20, refuelL: 15 }], totalLaps: 30, fuelPerLap: 2, tankL: 40, label: "x" };
test("próxima parada y paradas restantes", () => {
  assert.equal(nextFixedStop(plan, 5).stop.lap, 10);
  assert.equal(nextFixedStop(plan, 10).stop.lap, 10);
  assert.equal(nextFixedStop(plan, 11).index, 1);
  assert.equal(nextFixedStop(plan, 21), null);
});
test("aviso de combustible", () => {
  assert.equal(checkFixedPlan(plan, 5, 20, 2, 1).tone, "good"); // llega a 5+10-1=14 ≥ 10
  assert.equal(checkFixedPlan(plan, 5, 11, 2, 1).tone, "warn"); // llega a 9,5: falta 0,5
  assert.equal(checkFixedPlan(plan, 5, 5, 2, 1).tone, "bad"); // llega a 6,5: faltan 3,5
});
test("pasos de 5 en 5", () => {
  assert.equal(stepMultiple(41, 1, 5, 5, 1440), 45);
  assert.equal(stepMultiple(41, -1, 5, 5, 1440), 40);
  assert.equal(stepMultiple(30, 1, 5, 5, 1440), 35);
  assert.equal(stepMultiple(30, -1, 5, 5, 1440), 25);
  assert.equal(stepMultiple(5, -1, 5, 5, 1440), 5);
});
