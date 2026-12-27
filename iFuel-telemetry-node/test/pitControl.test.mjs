import { test } from "node:test";
import assert from "node:assert/strict";
import { sendPitCommand, pitServiceFrom, PIT, PIT_FLAGS } from "../pitControl.mjs";

const fakeSdk = () => {
  const calls = [];
  return { calls, triggerPitChange: (...a) => calls.push(["change", ...a]), triggerPitClearCommand: (...a) => calls.push(["clear", ...a]), triggerPitCommand: (...a) => calls.push(["cmd", ...a]) };
};

test("combustible: manda la cantidad de litros; 0 desmarca el repostaje", () => {
  const sdk = fakeSdk();
  assert.deepEqual(sendPitCommand(sdk, { kind: "fuel", liters: 6 }), { ok: true });
  assert.deepEqual(sendPitCommand(sdk, { kind: "fuel", liters: 0 }), { ok: true });
  assert.deepEqual(sdk.calls, [["change", PIT.Fuel, 6], ["clear", PIT.ClearFuel]]);
});

test("rechaza litros negativos, no numéricos o absurdos y órdenes desconocidas", () => {
  const sdk = fakeSdk();
  for (const liters of [-1, NaN, Infinity, "5", 9999, null]) assert.equal(sendPitCommand(sdk, { kind: "fuel", liters }).ok, false);
  assert.equal(sendPitCommand(sdk, { kind: "boom" }).ok, false);
  assert.equal(sendPitCommand(sdk, null).ok, false);
  assert.equal(sendPitCommand(null, { kind: "clear" }).ok, false);
  assert.deepEqual(sdk.calls, []);
});

test("neumáticos: los cuatro con la presión actual, o borrar", () => {
  const sdk = fakeSdk();
  sendPitCommand(sdk, { kind: "tyres", on: true });
  sendPitCommand(sdk, { kind: "tyres", on: false });
  assert.deepEqual(sdk.calls, [["change", PIT.LF, 0], ["change", PIT.RF, 0], ["change", PIT.LR, 0], ["change", PIT.RR, 0], ["clear", PIT.ClearTires]]);
});

test("parabrisas y borrar todo", () => {
  const sdk = fakeSdk();
  sendPitCommand(sdk, { kind: "windshield", on: true });
  sendPitCommand(sdk, { kind: "windshield", on: false });
  sendPitCommand(sdk, { kind: "clear" });
  assert.deepEqual(sdk.calls, [["cmd", PIT.WS], ["clear", PIT.ClearWS], ["clear", PIT.Clear]]);
});

test("un fallo del SDK no revienta: devuelve ok=false", () => {
  const sdk = { triggerPitChange() { throw new Error("no estás en el coche"); } };
  assert.equal(sendPitCommand(sdk, { kind: "fuel", liters: 5 }).ok, false);
});

test("pitServiceFrom interpreta PitSvFlags y PitSvFuel", () => {
  const all = PIT_FLAGS.LF | PIT_FLAGS.RF | PIT_FLAGS.LR | PIT_FLAGS.RR;
  assert.deepEqual(pitServiceFrom(12.34, PIT_FLAGS.Fuel | all | PIT_FLAGS.Windshield), { fuelAdd: 12.3, tyres: "all", windshield: true, fastRepair: false });
  assert.deepEqual(pitServiceFrom(12, PIT_FLAGS.LF), { fuelAdd: 0, tyres: "some", windshield: false, fastRepair: false });
  assert.deepEqual(pitServiceFrom(null, undefined), { fuelAdd: 0, tyres: "none", windshield: false, fastRepair: false });
});

test("neumáticos por lado: borra y marca solo esos; reparación rápida", () => {
  const sdk = fakeSdk();
  assert.deepEqual(sendPitCommand(sdk, { kind: "tyreSet", tyres: ["LF", "RF"] }), { ok: true });
  assert.deepEqual(sdk.calls, [["clear", PIT.ClearTires], ["change", PIT.LF, 0], ["change", PIT.RF, 0]]);
  for (const tyres of [[], ["XX"], "LF", null]) assert.equal(sendPitCommand(sdk, { kind: "tyreSet", tyres }).ok, false);
  const s2 = fakeSdk();
  sendPitCommand(s2, { kind: "fastRepair", on: true });
  sendPitCommand(s2, { kind: "fastRepair", on: false });
  assert.deepEqual(s2.calls, [["cmd", PIT.FR], ["clear", PIT.ClearFR]]);
});
