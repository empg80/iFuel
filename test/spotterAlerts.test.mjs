import { test } from "node:test";
import assert from "node:assert/strict";
import { alertsFor, initialAlertMemory } from "../src/spotter/alerts.ts";

test("clase rápida: avisa una vez por coche y repite pasados 40 s", () => {
  let m = initialAlertMemory();
  const ft = { carNum: "7", classId: 4029, catchInSeconds: 20 };
  let r = alertsFor(m, { fastTraffic: ft, classNames: { 4029: "LMP2" }, nowMs: 1000 });
  assert.deepEqual(r.say, ["Bandera azul, coche de categoría más rápida por detrás, número 7"]);
  r = alertsFor(r.mem, { fastTraffic: ft, nowMs: 5000 });
  assert.deepEqual(r.say, []);
  r = alertsFor(r.mem, { fastTraffic: ft, nowMs: 50000 });
  assert.equal(r.say.length, 1);
});
test("bandera azul: misma clase dice el número; sin coche solo bandera azul", () => {
  let r = alertsFor(initialAlertMemory(), { fastTraffic: { carNum: "12", classId: 1, catchInSeconds: 9, sameClass: true }, nowMs: 0 });
  assert.deepEqual(r.say, ["Bandera azul, coche número 12 por detrás"]);
  r = alertsFor(initialAlertMemory(), { fastTraffic: { carNum: null, classId: null, catchInSeconds: 0, blueFlag: true }, nowMs: 0 });
  assert.deepEqual(r.say, ["Bandera azul"]);
});
test("amarilla/debris con distancia redondeada, una sola vez", () => {
  let r = alertsFor(initialAlertMemory(), { yellow: { active: true, type: "debris", distanceMeters: 327, carNum: null }, nowMs: 0 });
  assert.deepEqual(r.say, ["Debris a 350 metros"]);
  r = alertsFor(r.mem, { yellow: { active: true, type: "debris", distanceMeters: 250, carNum: null }, nowMs: 100 });
  assert.deepEqual(r.say, []);
  r = alertsFor(r.mem, { yellow: null, nowMs: 200 });
  r = alertsFor(r.mem, { yellow: { active: true, type: "incident", distanceMeters: 80, carNum: 13 }, nowMs: 300 });
  assert.deepEqual(r.say, ["Coche parado a 80 metros"]);
});
test("combustible crítico, ventana abierta y box esta vuelta (solo en el flanco)", () => {
  let r = alertsFor(initialAlertMemory(), { fuelStatus: "critical", windowStatus: "window", nowMs: 0 });
  assert.deepEqual(r.say, ["Combustible crítico"]);
  r = alertsFor(r.mem, { fuelStatus: "critical", windowStatus: "window", nowMs: 2500 });
  assert.deepEqual(r.say, ["Ventana de parada abierta"]);
  r = alertsFor(r.mem, { windowStatus: "window", pitLocked: true, pitSuggestedLap: 9, pitNextLap: 9, nowMs: 2600 });
  assert.deepEqual(r.say, ["Entra a boxes esta vuelta"]);
  r = alertsFor(r.mem, { windowStatus: "window", pitLocked: true, pitSuggestedLap: 9, pitNextLap: 9, nowMs: 2700 });
  assert.deepEqual(r.say, []);
});
test("ventana: si el estado oscila no se repite el aviso; tras 15 s cerrada vuelve a avisar", () => {
  let r = alertsFor(initialAlertMemory(), { windowStatus: "window", nowMs: 0 });
  r = alertsFor(r.mem, { windowStatus: "window", nowMs: 2100 });
  assert.deepEqual(r.say, ["Ventana de parada abierta"]);
  let said = 0;
  for (let t = 2350; t < 12000; t += 250) {
    r = alertsFor(r.mem, { windowStatus: Math.floor(t / 250) % 2 ? "no-stop" : "window", nowMs: t });
    said += r.say.length;
  }
  assert.equal(said, 0);
  for (let t = 12000; t <= 28000; t += 1000) r = alertsFor(r.mem, { windowStatus: "no-stop", nowMs: t });
  r = alertsFor(r.mem, { windowStatus: "window", nowMs: 28500 });
  r = alertsFor(r.mem, { windowStatus: "window", nowMs: 31000 });
  assert.deepEqual(r.say, ["Ventana de parada abierta"]);
});
test("última vuelta y bandera a cuadros avisan una vez; se pueden silenciar", () => {
  let r = alertsFor(initialAlertMemory(), { lastLap: true, nowMs: 0 });
  assert.deepEqual(r.say, ["Última vuelta"]);
  r = alertsFor(r.mem, { lastLap: true, checkered: true, nowMs: 1 });
  assert.deepEqual(r.say, ["Bandera a cuadros"]);
  r = alertsFor(initialAlertMemory(), { lastLap: true, muted: ["lastLap"], nowMs: 0 });
  assert.deepEqual(r.say, []);
});

test("lluvia: riesgo, empieza, deja de llover; se puede silenciar", () => {
  let r = alertsFor(initialAlertMemory(), { weatherState: "risk", nowMs: 0 });
  assert.deepEqual(r.say, ["Riesgo de lluvia"]);
  r = alertsFor(r.mem, { weatherState: "raining", nowMs: 1 });
  assert.deepEqual(r.say, ["Empieza a llover"]);
  r = alertsFor(r.mem, { weatherState: "drying", nowMs: 2 });
  assert.deepEqual(r.say, ["Deja de llover"]);
  r = alertsFor(initialAlertMemory(), { weatherState: "raining", muted: ["rain"], nowMs: 3 });
  assert.deepEqual(r.say, []);
});

test("rejoin: habla una vez por estado, con espera al cambiar, y 'No entres' es urgente", () => {
  let r = alertsFor(initialAlertMemory(), { rejoin: { state: "wait", carNum: "27" }, nowMs: 0 });
  assert.deepEqual(r.say, []); // aún no ha aguantado el mínimo
  r = alertsFor(r.mem, { rejoin: { state: "wait", carNum: "27" }, nowMs: 400 });
  assert.deepEqual(r.say, ["Espera, viene el 27"]);
  assert.equal(r.cue, null);
  r = alertsFor(r.mem, { rejoin: { state: "wait", carNum: "27" }, nowMs: 900 });
  assert.deepEqual(r.say, []); // no repite
  r = alertsFor(r.mem, { rejoin: { state: "go", carNum: null }, nowMs: 1000 });
  r = alertsFor(r.mem, { rejoin: { state: "go", carNum: null }, nowMs: 1500 });
  assert.deepEqual(r.say, []); // cambio: espera 1 s para no oscilar
  r = alertsFor(r.mem, { rejoin: { state: "go", carNum: null }, nowMs: 2100 });
  assert.deepEqual(r.say, ["Entra ya"]);
  assert.equal(r.cue, "go");
  r = alertsFor(r.mem, { rejoin: { state: "bad", carNum: "8" }, nowMs: 2200 });
  r = alertsFor(r.mem, { rejoin: { state: "bad", carNum: "8" }, nowMs: 3300 });
  assert.deepEqual(r.say, ["No entres"]);
  assert.equal(r.urgent, "No entres");
  assert.equal(r.cue, "bad");
});

test("rejoin: sin número dice solo Espera; al volver a pista se reinicia y 'linger' no se anuncia", () => {
  let r = alertsFor(initialAlertMemory(), { rejoin: { state: "wait", carNum: null }, nowMs: 0 });
  r = alertsFor(r.mem, { rejoin: { state: "wait", carNum: null }, nowMs: 400 });
  assert.deepEqual(r.say, ["Espera"]);
  r = alertsFor(r.mem, { rejoin: { state: "go", carNum: null, linger: true }, nowMs: 5000 });
  assert.deepEqual(r.say, []);
  r = alertsFor(r.mem, { rejoin: null, nowMs: 6000 });
  assert.equal(r.mem.rejoinSpoken, null);
  r = alertsFor(r.mem, { rejoin: { state: "wait", carNum: "3" }, nowMs: 7000 });
  r = alertsFor(r.mem, { rejoin: { state: "wait", carNum: "3" }, nowMs: 7400 });
  assert.deepEqual(r.say, ["Espera, viene el 3"]);
});

test("rejoin silenciado: no habla ni suena el tono", () => {
  let r = alertsFor(initialAlertMemory(), { rejoin: { state: "go", carNum: null }, muted: ["rejoin"], nowMs: 0 });
  r = alertsFor(r.mem, { rejoin: { state: "go", carNum: null }, muted: ["rejoin"], nowMs: 500 });
  assert.deepEqual(r.say, []);
  assert.equal(r.cue, null);
});
