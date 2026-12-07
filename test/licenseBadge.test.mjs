import { test } from "node:test";
import assert from "node:assert/strict";
import { licenseBadge, readableOn } from "../src/utils/licenseBadge.ts";

test("licenseBadge: usa el color de iRacing y escribe clase + SR", () => {
  assert.deepEqual(licenseBadge("A", 3.456, "#0153db"), { text: "A 3.46", bg: "#0153db", fg: "#ffffff" });
});
test("licenseBadge: sin color usa el de la clase; amarillo lleva texto oscuro", () => {
  assert.equal(licenseBadge("C", 2.1, null).bg, "#f2d024");
  assert.equal(licenseBadge("C", 2.1, null).fg, "#101418");
  assert.equal(licenseBadge("R", 2.5, undefined).bg, "#d9352f");
  assert.equal(licenseBadge("Z", 1, null).bg, "#5b6577");
});
test("licenseBadge: sin Safety Rating no hay cápsula", () => {
  assert.equal(licenseBadge("A", null, "#0153db"), null);
  assert.equal(licenseBadge("A", NaN, null), null);
});
test("readableOn: contraste", () => {
  assert.equal(readableOn("#000000"), "#ffffff");
  assert.equal(readableOn("#ffffff"), "#101418");
  assert.equal(readableOn("zzz"), "#fff");
});
