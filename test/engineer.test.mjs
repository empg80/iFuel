import { test } from "node:test";
import assert from "node:assert/strict";
import { runEngineerCommand, speakLapTime, DEFAULT_ENGINEER_PHRASES as P } from "../src/engineer/engineer.ts";

const st = { fuel: 30, fuelCapacity: 60, fuelAvg: 2.5, estLaps: 12, estRefuel: 17.2, lapTime: 85.437, myBestLapTime: 84.9, relativeMyPosition: 5,
  sessionLapsRemainEx: 20, sessionTimeRemain: 3600, pitService: { fuelAdd: 6, tyres: "none", windshield: false, fastRepair: false } };
const o = { fuelStep: 1, fuelBigStep: 5 };
const run = (id, s = st, extra = {}) => runEngineerCommand(id, s, P, { ...o, ...extra });

test("tiempos de vuelta hablados", () => {
  assert.equal(speakLapTime(85.437), "1 minuto 25 con 4");
  assert.equal(speakLapTime(125.96), "2 minutos 6 con 0");
  assert.equal(speakLapTime(59.98), "1 minuto 0 con 0");
  assert.equal(speakLapTime(45.3), "45 con 3");
});

test("respuestas de datos", () => {
  assert.equal(run("lastLap").say, "Última vuelta, 1 minuto 25 con 4");
  assert.equal(run("bestLap").say, "Tu mejor vuelta, 1 minuto 24 con 9");
  assert.equal(run("fuel").say, "Quedan 30 litros, gasolina para 12 vueltas");
  assert.equal(run("remaining").say, "Quedan 20 vueltas");
  assert.equal(run("remaining", { ...st, sessionLapsRemainEx: 32767 }).say, "Quedan 1 hora");
  assert.equal(run("position").say, "Vas en posición 5");
});

test("sin datos dice que aún no lo tiene y no manda órdenes", () => {
  for (const id of ["lastLap", "bestLap", "fuel", "remaining", "position", "fuelPlus", "fuelFinish"]) {
    const r = runEngineerCommand(id, null, P, o);
    assert.equal(r.say, "Aún no tengo ese dato");
    assert.equal(r.order, undefined);
  }
  assert.equal(run("lastLap", { ...st, lapTime: null }).say, "Aún no tengo ese dato");
});

test("+1 L suma al repostaje programado y confirma con el total", () => {
  const r = run("fuelPlus");
  assert.deepEqual(r.order, { kind: "fuel", liters: 7 });
  assert.equal(r.say, "7 litros, total 37");
  assert.equal(run("fuelBigPlus").order.liters, 11);
  assert.equal(run("fuelMinus").order.liters, 5);
});

test("pulsaciones rápidas usan lo ya enviado, no el estado atrasado", () => {
  assert.equal(run("fuelPlus", st, { plannedFuel: 9 }).order.liters, 10);
});

test("tope del depósito y mínimo cero", () => {
  const casiLleno = { ...st, fuel: 55, pitService: { ...st.pitService, fuelAdd: 4 } };
  assert.equal(run("fuelBigPlus", casiLleno).order.liters, 5); // cabe 5 (60-55)
  const lleno = { ...st, fuel: 55, pitService: { ...st.pitService, fuelAdd: 5 } };
  const r = run("fuelPlus", lleno);
  assert.equal(r.say, "Depósito lleno, 5 litros");
  assert.equal(r.order.liters, 5);
  const cero = run("fuelBigMinus", { ...st, pitService: { ...st.pitService, fuelAdd: 3 } });
  assert.deepEqual(cero.order, { kind: "fuel", liters: 0 });
  assert.equal(cero.say, "Sin repostaje");
});

test("combustible para terminar redondea hacia arriba y respeta el depósito", () => {
  const r = run("fuelFinish");
  assert.deepEqual(r.order, { kind: "fuel", liters: 18 });
  assert.equal(r.say, "Para terminar, 18 litros, total 48");
  assert.equal(run("fuelFinish", { ...st, estRefuel: 90 }).order.liters, 30);
  assert.equal(run("fuelFinish", { ...st, estRefuel: null }).say, "Aún no tengo ese dato");
});

test("neumáticos alterna; borrar parada", () => {
  assert.deepEqual(run("tyres").order, { kind: "tyres", on: true });
  assert.deepEqual(run("tyres", { ...st, pitService: { ...st.pitService, tyres: "all" } }).order, { kind: "tyres", on: false });
  assert.deepEqual(run("clearStop").order, { kind: "clear" });
});

test("las frases son editables", () => {
  const r = runEngineerCommand("position", st, { ...P, position: "P{posicion}" }, o);
  assert.equal(r.say, "P5");
});

test("decimales hablados con 'coma'", () => {
  assert.equal(run("fuel", { ...st, fuel: 30.4, estLaps: 12.46 }).say, "Quedan 30 coma 4 litros, gasolina para 12 coma 5 vueltas");
});

const tyres = (w, t, lapsAgo) => ({ wear: { lf: w, rf: w, lr: w, rr: w }, temp: { lf: t, rf: t, lr: t, rr: t }, coldPressure: {}, measuredLap: 3, lapsAgo });
const rich = {
  ...st,
  relativeAhead: { gapSeconds: 1.24, carNum: 7 }, relativeBehind: { gapSeconds: -3.06, carNum: 9 },
  carData: { tyres: tyres([0.8, 0.7, 0.9].map((x) => x * 100), [71.4, 80.2, 75], 4) },
  standings: [{ position: 1, incidents: null }, { position: 5, incidents: 6 }],
};
test("consultas nuevas: gaps (el signo da igual), neumáticos, incidentes", () => {
  assert.equal(run("gapAhead", rich).say, "Delante, a 1 coma 2 segundos");
  assert.equal(run("gapBehind", rich).say, "Detrás, a 3 coma 1 segundos");
  assert.equal(run("gapAhead", { ...rich, relativeAhead: null }).say, "No tengo ningún coche delante");
  assert.equal(run("gapBehind", { ...rich, relativeBehind: { gapSeconds: null } }).say, "No tengo ningún coche detrás");
  assert.equal(run("incidents", rich).say, "Llevas 6 incidentes");
  assert.equal(run("incidents", { ...rich, standings: [{ incidents: 1 }] }).say, "Llevas un incidente");
  assert.equal(run("incidents", { ...rich, standings: [{ incidents: 0 }] }).say, "Sin incidentes");
  assert.equal(run("incidents", { ...rich, standings: [{ incidents: null }] }).say, P.noData);
});
test("neumáticos: peor desgaste, temperatura máxima y de cuándo es el dato", () => {
  assert.equal(run("tyreStatus", rich).say, "Neumáticos: el más gastado conserva un 70 por ciento y la temperatura máxima es 80 grados, medido hace 4 vueltas");
  const t0 = { ...rich, carData: { tyres: tyres([95, 95, 95], [60, 60, 60], 0) } };
  assert.match(run("tyreStatus", t0).say, /medido en la última parada$/);
  const t1 = { ...rich, carData: { tyres: tyres([95, 90, 95], [60, 60, 60], 1) } };
  assert.match(run("tyreStatus", t1).say, /medido hace 1 vuelta$/);
  const noTemp = { ...rich, carData: { tyres: tyres([50, 60, 70], [null, null, null], null) } };
  assert.equal(run("tyreStatus", noTemp).say, "Neumáticos: el más gastado conserva un 50 por ciento");
  assert.equal(run("tyreStatus", { ...rich, carData: { tyres: null } }).say, P.noData);
  assert.equal(run("tyreStatus", { ...rich, carData: null }).say, P.noData);
  assert.equal(run("tyreStatus", { ...rich, carData: { tyres: tyres([null, null, null], [null, null, null], null) } }).say, P.noData);
});
test("¿necesito parar?: gasolina para el final", () => {
  assert.equal(run("needStop", { ...st, estRefuel: 0 }).say, "No necesitas parar, llegas al final con la gasolina que tienes");
  assert.equal(run("needStop", { ...st, estRefuel: -3 }).say, "No necesitas parar, llegas al final con la gasolina que tienes");
  assert.equal(run("needStop", { ...st, estRefuel: 17.2 }).say, "Sí, te faltan 18 litros para llegar al final");
  assert.equal(run("needStop", { ...st, estRefuel: 85 }).say, "Sí, y con una sola parada no basta: te faltan 85 litros");
  assert.equal(run("needStop", { ...st, estRefuel: null }).say, P.noData);
});
test("las consultas nuevas no mandan órdenes a boxes", () => {
  for (const id of ["gapAhead", "gapBehind", "tyreStatus", "needStop", "incidents"]) assert.equal(run(id, rich).order, undefined, id);
});

// ---- Fase 3: consultas y órdenes de boxes ----
const st3 = { ...st, lap: 10, fuelPlan: { status: "window", windowStartLap: 14, windowEndLap: 18 }, relativeMyPosition: 3,
  relativeAhead: { gapSeconds: 1.2, carNum: 12, driverName: "Ana Ruiz" }, relativeBehind: null,
  standings: [{ position: 1, bestLapSeconds: 84.2 }, { position: 3, incidents: 2, gapToLeaderSeconds: 7.46 }] };

test("cuándo entro a boxes: antes de la ventana, dentro, sin parada y crítico", () => {
  assert.equal(run("pitWhen", st3).say, "La ventana de parada abre en la vuelta 14");
  assert.equal(run("pitWhen", { ...st3, lap: 15 }).say, "Puedes parar ya, la ventana cierra en la vuelta 18");
  assert.equal(run("pitWhen", { ...st3, fuelPlan: { status: "no-stop" } }).say, P.needStopNo);
  assert.equal(run("pitWhen", { ...st3, fuelPlan: { status: "critical" } }).say, P.pitCritical);
  assert.equal(run("pitWhen", { ...st3, fuelPlan: null }).say, P.noData);
});
test("tiempo restante, líder, hueco al líder y rivales", () => {
  assert.equal(run("timeLeft", st3).say, "Quedan 1 hora");
  assert.equal(run("timeLeft", { ...st3, sessionTimeRemain: 32767 * 100 }).say, P.noTime);
  assert.equal(run("leaderBest", st3).say, "El líder ha hecho 1 minuto 24 con 2");
  assert.equal(run("gapLeader", st3).say, "A 7 coma 5 segundos del líder");
  assert.equal(run("gapLeader", { ...st3, relativeMyPosition: 1 }).say, "Vas líder");
  assert.equal(run("whoAhead", st3).say, "Delante va el número 12, Ana Ruiz");
  assert.equal(run("whoBehind", st3).say, P.noCarBehind);
});
test("pon N litros (repostaje), hasta N litros (total) y llenar", () => {
  assert.deepEqual(run("fuelSetN", st3, { fuelStep: 20 }).order, { kind: "fuel", liters: 20 });
  assert.deepEqual(run("fuelSetN", st3, { fuelStep: 50 }).order, { kind: "fuel", liters: 30 }, "no pasa del hueco del depósito (60 - 30)");
  assert.deepEqual(run("fuelTo", st3, { fuelStep: 45 }).order, { kind: "fuel", liters: 15 });
  assert.equal(run("fuelTo", st3, { fuelStep: 25 }).say, P.fuelNone, "ya tienes más");
  const full = run("fuelFullTank", st3);
  assert.deepEqual(full.order, { kind: "fuel", liters: 30 });
  assert.equal(full.say, "Depósito lleno, 30 litros");
});
test("neumáticos por lado, parabrisas y reparación rápida (alternan)", () => {
  assert.deepEqual(run("tyresFront", st3).order, { kind: "tyreSet", tyres: ["LF", "RF"] });
  assert.deepEqual(run("tyresRear", st3).order, { kind: "tyreSet", tyres: ["LR", "RR"] });
  assert.deepEqual(run("tyresLeft", st3).order, { kind: "tyreSet", tyres: ["LF", "LR"] });
  assert.deepEqual(run("tyresRight", st3).order, { kind: "tyreSet", tyres: ["RF", "RR"] });
  assert.deepEqual(run("windshield", st3).order, { kind: "windshield", on: true });
  assert.deepEqual(run("windshield", { ...st3, pitService: { ...st3.pitService, windshield: true } }).order, { kind: "windshield", on: false });
  assert.deepEqual(run("fastRepair", st3).order, { kind: "fastRepair", on: true });
});
