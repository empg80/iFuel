import { test } from "node:test";
import assert from "node:assert/strict";
import { spanishNumber, buildGrammar, parseUtterance } from "../src/engineer/voiceGrammar.ts";

test("spanishNumber 1–50", () => {
  assert.equal(spanishNumber(1), "uno");
  assert.equal(spanishNumber(6), "seis");
  assert.equal(spanishNumber(16), "dieciséis");
  assert.equal(spanishNumber(21), "veintiuno");
  assert.equal(spanishNumber(30), "treinta");
  assert.equal(spanishNumber(35), "treinta y cinco");
  assert.equal(spanishNumber(50), "cincuenta");
  assert.throws(() => spanishNumber(0));
  assert.throws(() => spanishNumber(51));
});
test("consultas", () => {
  assert.deepEqual(parseUtterance("última vuelta"), { id: "lastLap" });
  assert.deepEqual(parseUtterance("Ultima  Vuelta"), { id: "lastLap" });
  assert.deepEqual(parseUtterance("mejor vuelta"), { id: "bestLap" });
  assert.deepEqual(parseUtterance("cuánta gasolina"), { id: "fuel" });
  assert.deepEqual(parseUtterance("en qué posición voy"), { id: "position" });
  assert.deepEqual(parseUtterance("cuántas vueltas quedan"), { id: "remaining" });
  assert.deepEqual(parseUtterance("ayuda"), { id: "help" });
});
test("boxes con cantidad", () => {
  assert.deepEqual(parseUtterance("añade seis litros"), { id: "fuelPlus", amount: 6 });
  assert.deepEqual(parseUtterance("añade un litro"), { id: "fuelPlus", amount: 1 });
  assert.deepEqual(parseUtterance("quita cinco litros"), { id: "fuelMinus", amount: 5 });
  assert.deepEqual(parseUtterance("diez litros más"), { id: "fuelPlus", amount: 10 });
  assert.deepEqual(parseUtterance("añade treinta y cinco litros"), { id: "fuelPlus", amount: 35 });
  assert.deepEqual(parseUtterance("cuatro neumáticos"), { id: "tyres" });
  assert.deepEqual(parseUtterance("borra la parada"), { id: "clearStop" });
  assert.deepEqual(parseUtterance("combustible para terminar"), { id: "fuelFinish" });
});
test("lo que no es una orden no ejecuta nada", () => {
  for (const t of ["", "   ", "[unk]", "hola", "añade cien litros", "añade litros", "quita cero litros", "añade seis"]) assert.equal(parseUtterance(t), null, t);
});
test("frases propias", () => {
  const extra = { lastLap: ["dime el tiempo"] };
  assert.deepEqual(parseUtterance("dime el tiempo", extra), { id: "lastLap" });
  assert.ok(buildGrammar(extra).includes("dime el tiempo"));
});
test("gramática: con [unk], sin duplicados y razonable", () => {
  const g = buildGrammar();
  assert.ok(g.includes("[unk]"));
  assert.equal(new Set(g).size, g.length);
  assert.ok(g.includes("añade seis litros") && g.includes("última vuelta"), "la gramática conserva los acentos del vocabulario");
  assert.ok(g.includes("añade dieciséis litros") && g.includes("añade veintitrés litros"));
  assert.ok(g.length < 1200);
});

test("consultas nuevas: gaps, neumáticos, ¿necesito parar? e incidentes", () => {
  const ids = [
    ["cuánto me saca el de delante", "gapAhead"], ["a cuánto está el de delante", "gapAhead"],
    ["a cuánto está el de detrás", "gapBehind"], ["distancia al de detrás", "gapBehind"],
    ["cómo van los neumáticos", "tyreStatus"], ["estado de los neumáticos", "tyreStatus"],
    ["necesito parar", "needStop"], ["tengo que parar", "needStop"],
    ["cuántos incidentes llevo", "incidents"], ["incidentes", "incidents"],
  ];
  for (const [text, id] of ids) assert.deepEqual(parseUtterance(text), { id }, text);
  assert.equal(parseUtterance("cuánto me saca el de delante ruido"), null);
  assert.ok(buildGrammar().includes("cómo van los neumáticos"), "la gramática usa la ortografía con acentos");
});

test("«neumáticos» y «añade neumáticos» (lo que dijo Kike en la prueba) son la orden de neumáticos", async () => {
  const { parseUtterance } = await import("../src/engineer/voiceGrammar.ts");
  for (const t of ["neumáticos", "añade neumáticos", "pon neumáticos"]) assert.equal(parseUtterance(t)?.id, "tyres", t);
});

test("fase 3: consultas y órdenes de boxes por voz", async () => {
  const { parseUtterance } = await import("../src/engineer/voiceGrammar.ts");
  assert.equal(parseUtterance("cuándo entro a boxes")?.id, "pitWhen");
  assert.equal(parseUtterance("quién va detrás")?.id, "whoBehind");
  assert.deepEqual(parseUtterance("pon veinte litros"), { id: "fuelSetN", amount: 20 });
  assert.deepEqual(parseUtterance("hasta cuarenta y cinco litros"), { id: "fuelTo", amount: 45 });
  assert.deepEqual(parseUtterance("pon diez litros más"), { id: "fuelPlus", amount: 10 }, "«más» sigue siendo sumar");
  assert.equal(parseUtterance("neumáticos traseros")?.id, "tyresRear");
  assert.equal(parseUtterance("reparación rápida")?.id, "fastRepair");
});

test("tolerancia a artículos y alias vistos en carrera real (beta.21)", async () => {
  const { parseUtterance, buildGrammar } = await import("../src/engineer/voiceGrammar.ts");
  assert.equal(parseUtterance("llena depósito")?.id, "fuelFullTank");
  assert.equal(parseUtterance("borra parada")?.id, "clearStop");
  assert.equal(parseUtterance("añade neumáticos")?.id, "tyres");
  assert.equal(parseUtterance("añade cuatro neumáticos")?.id, "tyres");
  assert.equal(parseUtterance("cambia neumáticos")?.id, "tyres");
  assert.equal(parseUtterance("blablá"), null);
  // palabras que el modelo no conoce no deben estar en la gramática
  assert.ok(!buildGrammar().some((p) => /\breposta(je)?\b/.test(p)));
});
