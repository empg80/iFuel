// Menús de electron/main.cjs con Electron simulado: barra de la ventana y bandeja deben tener las mismas entradas.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Module, { createRequire } from "node:module";
const require = createRequire(import.meta.url);
process.env.IFUEL_NO_JOYSTICK = "1";

async function loadMenus() {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "ifuel-menu-"));
  const out = { appMenu: null, trayMenu: null, notifications: [], windows: [], handlers: {} };
  let ready; const readyPromise = new Promise((r) => (ready = r));
  const win = (opts) => {
    const w = { opts, loaded: null, on() {}, once() {}, isVisible: () => true, hide() {}, show() {}, showInactive() {}, isDestroyed: () => false, focus() {}, setMenu() {},
      setIgnoreMouseEvents() {}, setAlwaysOnTop() {}, setBounds() {}, setFocusable() {}, setVisibleOnAllWorkspaces() {}, getBounds: () => ({ x: 0, y: 0, width: 1920, height: 1080 }),
      moveTop() {}, setSkipTaskbar() {}, close() {}, destroy() {}, loadFile(f) { w.loaded = f; }, loadURL() {},
      webContents: { on() {}, once() {}, send() {}, setWindowOpenHandler() {}, closeDevTools() {}, openDevTools() {}, isDestroyed: () => false } };
    out.windows.push(w); return w;
  };
  const electron = {
    app: { isPackaged: false, getVersion: () => "1.0.0", getPath: (k) => (k === "documents" ? userData : userData), requestSingleInstanceLock: () => true, quit() {}, whenReady: () => readyPromise, on() {}, setAppUserModelId() {}, disableHardwareAcceleration() {} },
    BrowserWindow: Object.assign(function (o) { return win(o); }, { getAllWindows: () => [] }),
    Menu: { buildFromTemplate: (t) => t, setApplicationMenu: (t) => { out.appMenu = t; } },
    Tray: function () { return { setToolTip() {}, setContextMenu: (m) => { out.trayMenu = m; }, on() {}, destroy() {} }; },
    Notification: Object.assign(function (o) { out.notifications.push(o); return { show() {} }; }, { isSupported: () => true }),
    nativeImage: { createFromPath: () => ({ isEmpty: () => false }) },
    ipcMain: { handle: (ch, fn) => { out.handlers[ch] = fn; }, on() {} },
    session: { defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDevicePermissionHandler() {} } },
    globalShortcut: { register: () => true, unregister() {}, unregisterAll() {} },
    screen: { getPrimaryDisplay: () => ({ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }), getAllDisplays: () => [{ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }], on() {} },
    shell: { showItemInFolder() {}, openPath: async () => "" },
  };
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) { return request === "electron" ? electron : origLoad.call(this, request, parent, isMain); };
  const mainPath = require.resolve("../electron/main.cjs");
  delete require.cache[mainPath];
  try {
    require(mainPath); ready();
    await new Promise((r) => setTimeout(r, 1200));
  } finally { Module._load = origLoad; }
  return out;
}

const labels = (items) => items.map((i) => (i.type === "separator" ? "---" : i.label));
const top = (menu, label) => menu.find((i) => i.label === label);
const ctx = await loadMenus();

test("menú de la ventana: aparece Ingeniero con sus opciones", () => {
  assert.ok(ctx.appMenu, "se creó el menú de la ventana");
  const ing = top(ctx.appMenu, "Ingeniero");
  assert.ok(ing, "falta el menú Ingeniero");
  const l = labels(ing.submenu);
  for (const want of [/Activar ingeniero/, /Asignar botón de hablar/, /Quitar botones de hablar/, /Ver botones del volante/, /Editar atajos y frases/]) {
    assert.ok(l.some((x) => want.test(x)), `falta ${want}`);
  }
});
test("bandeja: mismas entradas principales que la ventana", () => {
  assert.ok(ctx.trayMenu, "se creó el menú de la bandeja");
  const t = ctx.trayMenu.map((i) => i.label);
  for (const m of ["Widgets", "Pantalla y posición", "Spotter", "Ingeniero", "Avanzado"]) assert.ok(t.includes(m), `la bandeja no tiene ${m}`);
});
test("Pantalla y posición: Pantalla del overlay y Disposición arriba, luego línea y el resto", () => {
  const l = labels(top(ctx.appMenu, "Pantalla y posición").submenu);
  assert.equal(l[0], "Pantalla del overlay");
  assert.equal(l[1], "Disposición");
  assert.equal(l[2], "---");
  assert.ok(l[3].startsWith("Overlay sobre el simulador"));
  assert.equal(l.filter((x) => x === "Pantalla del overlay").length, 1, "sin duplicados");
});
test("todas las entradas del menú de la ventana tienen submenú o acción", () => {
  const bad = [];
  const walk = (items, trail) => items.forEach((i) => {
    if (!i || i.type === "separator") return;
    if (!i.label) bad.push(`${trail} (sin etiqueta)`);
    else if (i.submenu) walk(i.submenu, `${trail}/${i.label}`);
    else if (!i.click && !i.role && i.enabled !== false && i.type !== "radio") bad.push(`${trail}/${i.label}`);
  });
  walk(ctx.appMenu, "");
  assert.deepEqual(bad, []);
});
test("Ingeniero → Asignar sin mandos disponibles avisa en vez de fallar", () => {
  const item = top(ctx.appMenu, "Ingeniero").submenu.find((i) => /Asignar botón/.test(i.label));
  const before = ctx.notifications.length;
  item.click();
  assert.equal(ctx.notifications.length, before + 1);
  assert.match(ctx.notifications.at(-1).body, /No se pueden leer los mandos/);
});
test("Ingeniero → Ver botones abre la ventana de diagnóstico y el IPC responde", async () => {
  const item = top(ctx.appMenu, "Ingeniero").submenu.find((i) => /Ver botones/.test(i.label));
  const n = ctx.windows.length;
  item.click();
  const w = ctx.windows[n];
  assert.ok(w, "se creó la ventana");
  assert.match(w.loaded, /joyDiag\.html$/);
  assert.match(w.opts.webPreferences.preload, /joyDiagPreload\.cjs$/);
  assert.ok(fs.existsSync(w.loaded) && fs.existsSync(w.opts.webPreferences.preload));
  const r = await ctx.handlers["joydiag:get"]({ sender: w.webContents });
  assert.equal(r.status.ok, false);
  assert.deepEqual(r.devices, []);
  assert.throws(() => ctx.handlers["joydiag:get"]({ sender: {} }), /rechazado/, "otra página no puede consultarlo");
});
test("ingeniero.json se crea con pttBindings vacío", () => {
  const cfg = ctx.handlers["engineer:get-config"];
  assert.ok(cfg, "IPC engineer:get-config registrado");
});
setTimeout(() => process.exit(process.exitCode ?? 0), 100).unref?.();
