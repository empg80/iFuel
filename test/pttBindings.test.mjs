import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { normalizeBindings, bindingMatches, createPttState, createAssignSession } = require("../electron/pttBindings.cjs");

test("normalizeBindings descarta lo inválido y duplicados, máx 8", () => {
  assert.deepEqual(normalizeBindings("x"), []);
  assert.deepEqual(normalizeBindings(null), []);
  const ok = { guid: "g1", name: "Simagic", button: 3 };
  assert.deepEqual(normalizeBindings([ok, ok, { guid: "", button: 1 }, { guid: "g", button: -1 }, { guid: "g", button: 1.5 }, 7, null]), [ok]);
  const many = Array.from({ length: 12 }, (_, i) => ({ guid: "g" + i, name: "n", button: i }));
  assert.equal(normalizeBindings(many).length, 8);
});
test("normalizeBindings rellena name si falta", () => {
  assert.deepEqual(normalizeBindings([{ guid: "g", button: 0 }]), [{ guid: "g", name: "", button: 0 }]);
});
test("bindingMatches por guid y botón", () => {
  const b = [{ guid: "g1", name: "", button: 3 }];
  assert.equal(bindingMatches(b, { guid: "g1" }, 3), true);
  assert.equal(bindingMatches(b, { guid: "g1" }, 4), false);
  assert.equal(bindingMatches(b, { guid: "g2" }, 3), false);
});
test("createPttState: sin down duplicado, up solo si estaba pulsado, releaseAll", () => {
  const s = createPttState();
  assert.equal(s.press("a", 1), "down");
  assert.equal(s.press("a", 1), null);
  assert.equal(s.release("a", 1), "up");
  assert.equal(s.release("a", 1), null);
  s.press("a", 1); s.press("a", 2); s.press("b", 1);
  assert.equal(s.releaseAll("a"), 2);
  assert.equal(s.release("b", 1), "up");
});
test("createAssignSession: primer down resuelve, ignora up y segundos down", () => {
  const got = [];
  const s = createAssignSession(10000, (b) => got.push(b));
  s.onButton({ type: "up", dev: { guid: "g", name: "W" }, button: 2 });
  s.onButton({ type: "down", dev: { guid: "g", name: "W" }, button: 5 });
  s.onButton({ type: "down", dev: { guid: "g", name: "W" }, button: 6 });
  assert.deepEqual(got, [{ guid: "g", name: "W", button: 5 }]);
});
test("createAssignSession: timeout y cancel resuelven null una sola vez", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const got = [];
  const s = createAssignSession(10000, (b) => got.push(b));
  mock.timers.tick(10000);
  s.cancel();
  assert.deepEqual(got, [null]);
  const got2 = [];
  const s2 = createAssignSession(10000, (b) => got2.push(b));
  s2.cancel();
  mock.timers.tick(10000);
  assert.deepEqual(got2, [null]);
  mock.timers.reset();
});
