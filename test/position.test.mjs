import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_tsLoad.mjs";

// localStorage y window simulados antes de cargar el módulo
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
};
Object.defineProperty(globalThis.localStorage, "length", { get: () => store.size });
globalThis.window = { innerWidth: 3440, innerHeight: 1440 };
const m = await loadTs("../src/utils/position.ts");
// la migración inicial borra posiciones; se fija la versión antes de guardar nada
store.set("ifuel-pos-version", "2");

test("posición recortada por una ventana pequeña no se sobrescribe al guardar", () => {
  store.set("ifuel-pos-fuel", JSON.stringify({ x: 3000, y: 1200 }));
  globalThis.window.innerWidth = 800; globalThis.window.innerHeight = 600;
  const shown = m.loadWidgetPosition("ifuel-pos-fuel", { x: 40, y: 40 });
  assert.deepEqual(shown, { x: 720, y: 560 }); // recortada solo para mostrarla
  m.persistPosition("ifuel-pos-fuel", shown); // el efecto de guardado de la carga inicial
  assert.deepEqual(JSON.parse(store.get("ifuel-pos-fuel")), { x: 3000, y: 1200 }); // intacta
});

test("al arrastrar el widget sí se guarda la nueva posición", () => {
  m.persistPosition("ifuel-pos-fuel", { x: 100, y: 100 });
  assert.deepEqual(JSON.parse(store.get("ifuel-pos-fuel")), { x: 100, y: 100 });
});

test("posición dentro de la ventana: se guarda con normalidad", () => {
  store.set("ifuel-pos-relative", JSON.stringify({ x: 50, y: 60 }));
  const shown = m.loadWidgetPosition("ifuel-pos-relative", { x: 0, y: 0 });
  m.persistPosition("ifuel-pos-relative", shown);
  assert.deepEqual(JSON.parse(store.get("ifuel-pos-relative")), { x: 50, y: 60 });
});

test("triple pantalla con monitor pequeño arriba: los widgets nunca quedan en la zona muerta", () => {
  // ventana 2576x1127: monitor pequeño arriba (x 1008-1650, y 0-400) y monitor principal debajo (0-2576, 400-1127)
  const screens = [
    { x: 1008, y: 0, width: 642, height: 400, primary: false },
    { x: 0, y: 400, width: 2576, height: 727, primary: true },
  ];
  const vp = { width: 2576, height: 1127 };
  const dead = m.clampPosition({ x: 100, y: 100 }, vp, screens); // zona muerta arriba a la izquierda
  assert.ok(screens.some((r) => dead.x >= r.x && dead.x <= r.x + r.width - 80 && dead.y >= r.y && dead.y <= r.y + r.height - 40), "cae dentro de un monitor");
  assert.deepEqual(m.clampPosition({ x: 1100, y: 50 }, vp, screens), { x: 1100, y: 50 }, "dentro del monitor pequeño no se toca");
  assert.deepEqual(m.clampPosition({ x: 300, y: 600 }, vp, screens), { x: 300, y: 600 }, "dentro del principal no se toca");
});

test("sin posición válida (restablecer) el widget cae en el monitor elegido, no en la zona muerta", () => {
  globalThis.window.ifuelOverlay = { getScreens: () => [
    { x: 1008, y: 0, width: 642, height: 400, primary: false },
    { x: 0, y: 400, width: 2576, height: 727, primary: true },
  ] };
  globalThis.window.innerWidth = 2576; globalThis.window.innerHeight = 1127;
  store.delete("ifuel-pos-x");
  const p = m.loadWidgetPosition("ifuel-pos-x", { x: 40, y: 40 });
  assert.ok(p.y >= 400, "en el monitor principal (debajo)");
  delete globalThis.window.ifuelOverlay;
});
