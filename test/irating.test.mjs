import { test } from "node:test";
import assert from "node:assert/strict";
import { sof, sofByClass, projectIRatingDeltas } from "../src/utils/irating.ts";

const mk = (rs, classId = 1) => rs.map((iRating, i) => ({ position: i + 1, carNumber: String(i + 1), classId, iRating }));

test("SOF: campo homogéneo = ese iRating; pesa más a los fuertes que la media", () => {
  assert.equal(Math.round(sof([2000, 2000, 2000])), 2000);
  const s = sof([1000, 3000]);
  assert.ok(s < 2000 && s > 1000, `SOF ${s} por debajo de la media aritmética`);
  assert.equal(sof([]), null);
});

test("SOF por clase ignora coches sin iRating", () => {
  const rows = [...mk([2000, 2000], 1), { position: 3, carNumber: "9", classId: 2, iRating: 1500 }, { position: 4, carNumber: "10", classId: 2, iRating: null }];
  const m = sofByClass(rows);
  assert.equal(m.get(1), 2000);
  assert.equal(m.get(2), 1500);
});

test("variación: suma cero por clase, el ganador de un campo igual gana y el último pierde lo mismo", () => {
  const d = projectIRatingDeltas(mk(Array(20).fill(2000)));
  const total = [...d.values()].reduce((s, x) => s + x, 0);
  assert.ok(Math.abs(total) <= 20, `suma ${total} (solo redondeos)`);
  assert.ok(d.get("1") > 80 && d.get("1") < 110);
  assert.equal(d.get("1"), -d.get("20"));
  assert.equal(d.get("10") > 0, true);
  assert.equal(d.get("11") < 0, true);
});

test("variación: ganar siendo el favorito da menos que ganar siendo el débil", () => {
  const fav = projectIRatingDeltas(mk([3000, 2000, 2000, 2000]));
  const weak = projectIRatingDeltas(mk([1000, 2000, 2000, 2000]));
  assert.ok(fav.get("1") < weak.get("1"));
  assert.ok(fav.get("1") > 0);
});

test("variación: cada clase por separado; sin iRating o clase de un solo coche no hay dato", () => {
  const rows = [...mk([2000, 2000], 1), { position: 3, carNumber: "7", classId: 2, iRating: 1800 }, { position: 4, carNumber: "8", classId: 3, iRating: null }];
  const d = projectIRatingDeltas(rows);
  assert.equal(d.has("7"), false);
  assert.equal(d.has("8"), false);
  assert.equal(d.get("1"), -d.get("2"));
});
