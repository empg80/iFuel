import { test } from "node:test";
import assert from "node:assert/strict";

test("planDelta: gastar más que el plan recorta la autonomía", async () => {
  const { planDelta } = await import("../src/utils/planDelta.ts");
  const d = planDelta(10, 40, 2, 2.2);
  assert.ok(Math.abs(d.burnDelta - 0.2) < 1e-9);
  assert.ok(d.lapsDelta < 0);
  assert.equal(d.reachPlan, 30);
  assert.ok(d.reachReal < d.reachPlan);
});
test("planDelta: tonos según lo que pierdes", async () => {
  const { planDelta } = await import("../src/utils/planDelta.ts");
  assert.equal(planDelta(5, 40, 2, 2).tone, "good");
  assert.equal(planDelta(5, 40, 2, 1.9).tone, "good");
  assert.equal(planDelta(5, 40, 2, 2.05).tone, "warn");
  assert.equal(planDelta(5, 40, 2, 2.4).tone, "bad");
});
test("planDelta: sin datos válidos devuelve null", async () => {
  const { planDelta } = await import("../src/utils/planDelta.ts");
  assert.equal(planDelta(0, 40, 2, 2), null);
  assert.equal(planDelta(5, null, 2, 2), null);
  assert.equal(planDelta(5, 40, 0, 2), null);
  assert.equal(planDelta(5, 40, 2, NaN), null);
});
