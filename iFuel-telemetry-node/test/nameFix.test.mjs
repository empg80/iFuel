import test from "node:test";
import assert from "node:assert/strict";
import { fixName, fixSessionNames } from "../nameFix.mjs";

test("repara apellidos y nombres frecuentes", () => {
  assert.equal(fixName("Iv�n Jim�nez2"), "Iván Jiménez2");
  assert.equal(fixName("Kai T�rm�nen"), "Kai Törmänen");
  assert.equal(fixName("Jos� Garc�a"), "José García");
});
test("mayúsculas y texto sin problema", () => {
  assert.equal(fixName("JIM�NEZ"), "JIMÉNEZ");
  assert.equal(fixName("Pedro Pérez"), "Pedro Pérez");
  assert.equal(fixName(null), null);
});
test("lo desconocido queda con ?", () => {
  assert.equal(fixName("Xy�z"), "Xy?z");
});
test("fixSessionNames toca solo los pilotos", () => {
  const s = { DriverInfo: { Drivers: [{ UserName: "Iv�n", CarNumber: "9" }] }, Other: "a�" };
  fixSessionNames(s);
  assert.equal(s.DriverInfo.Drivers[0].UserName, "Iván");
  assert.equal(s.Other, "a�");
});

test("repara el nombre del circuito en WeekendInfo", async () => {
  const { fixSessionNames } = await import("../nameFix.mjs");
  const s = { WeekendInfo: { TrackDisplayName: "Aut�dromo Jos� Carlos Pace" } };
  fixSessionNames(s);
  assert.equal(s.WeekendInfo.TrackDisplayName, "Autódromo José Carlos Pace");
});
