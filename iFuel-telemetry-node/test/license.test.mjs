import test from "node:test";
import assert from "node:assert/strict";
import { parseLicense } from "../license.mjs";

test("licencia: clase, SR y color de iRacing", () => {
  assert.deepEqual(parseLicense({ LicString: "A 3.45", LicColor: 0x0153db }), { licClass: "A", safetyRating: 3.45, licColor: "#0153db" });
  assert.deepEqual(parseLicense({ LicString: "R 2.50", LicColor: 0xfc0706 }), { licClass: "R", safetyRating: 2.5, licColor: "#fc0706" });
});
test("licencia: coma decimal, mayúsculas y color con ceros", () => {
  const r = parseLicense({ LicString: "b 4,10", LicColor: 0x00c702 });
  assert.equal(r.licClass, "B"); assert.equal(r.safetyRating, 4.1); assert.equal(r.licColor, "#00c702");
  assert.equal(parseLicense({ LicString: "C 1.00", LicColor: 0x0000ff }).licColor, "#0000ff");
});
test("licencia: datos ausentes o raros no rompen", () => {
  assert.deepEqual(parseLicense(undefined), { licClass: null, safetyRating: null, licColor: null });
  assert.deepEqual(parseLicense({ LicString: "???", LicColor: 0 }), { licClass: null, safetyRating: null, licColor: null });
  assert.equal(parseLicense({ LicString: "A 99.9" }).safetyRating, null);
});
