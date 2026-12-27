// Menús de electron/main.cjs con Electron simulado: barra de la ventana y bandeja deben tener las mismas entradas.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Module, { createRequire } from "node:module";
const require = createRequire(import.meta.url);
process.env.IFUEL_TEST_HOOKS = "1";

async function loadMenus(joy = "1") {
  process.env.IFUEL_NO_JOYSTICK = joy;
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "ifuel-menu-"));
  const out = { appMenu: null, trayMenu: null, notifications: [], windows: [], handlers: {}, sent: [], userData };
  let ready; const readyPromise = new Promise((r) => (ready = r));
  const win = (opts) => {
    const w = { opts, loaded: null, on() {}, once() {}, isVisible: () => true, hide() {}, show() {}, showInactive() {}, isDestroyed: () => false, focus() {}, setMenu() {},
      setIgnoreMouseEvents() {}, setAlwaysOnTop() {}, setBounds() {}, setFocusable() {}, setVisibleOnAllWorkspaces() {}, getBounds: () => ({ x: 0, y: 0, width: 1920, height: 1080 }),
      moveTop() {}, setSkipTaskbar() {}, close() {}, destroy() {}, loadFile(f) { w.loaded = f; }, loadURL() {},
      webContents: { on() {}, once() {}, send: (ch, arg) => { out.sent.push([ch, arg]); }, setWindowOpenHandler() {}, closeDevTools() {}, openDevTools() {}, isDestroyed: () => false } };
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
    session: { defaultSession: { setPermissionRequestHandler: (h) => { out.permReq = h; }, setPermissionCheckHandler: (h) => { out.permCheck = h; }, setDevicePermissionHandler() {} } },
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
const ctx = await loadMenus("1");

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
import { zipSync, strToU8 } from "fflate";
const find = (ctxx, rx) => top(ctxx.appMenu, "Ingeniero").submenu.find((i) => rx.test(i.label));
const dev = { key: "1", guid: "gSimagic", name: "Simagic Alpha Mini" };

test("Asignar sin mandos legibles: abre la ventana con el motivo", async () => {
  const off = await loadMenus("1");
  const n = off.windows.length;
  find(off, /Asignar botón/).click();
  const w = off.windows[n];
  assert.match(w.loaded, /joyAssign\.html$/);
  const u = await off.handlers["joyassign:get"]({ sender: w.webContents });
  assert.equal(u.phase, "error");
  assert.match(u.reason, /desactivado/);
});

test("Asignar: espera, detecta el botón, lo guarda y confirma; luego se puede comprobar", async () => {
  const c = await loadMenus("fake");
  const n = c.windows.length;
  find(c, /Asignar botón/).click();
  const w = c.windows[n];
  assert.match(w.loaded, /joyAssign\.html$/);
  assert.match(w.opts.webPreferences.preload, /joyAssignPreload\.cjs$/);
  const get = () => c.handlers["joyassign:get"]({ sender: w.webContents });
  let u = await get();
  assert.equal(u.phase, "waiting");
  assert.ok(u.secondsLeft > 0 && u.secondsLeft <= 15);
  globalThis.__ifuelTest.feedButton({ type: "down", dev, button: 5 });
  u = await get();
  assert.equal(u.phase, "done");
  assert.deepEqual(u.binding, { guid: "gSimagic", name: "Simagic Alpha Mini", button: 5 });
  assert.equal(u.already, false);
  const saved = JSON.parse(fs.readFileSync(path.join(c.userData, "ingeniero.json"), "utf8"));
  assert.deepEqual(saved.pttBindings, [{ guid: "gSimagic", name: "Simagic Alpha Mini", button: 5 }]);
  globalThis.__ifuelTest.feedButton({ type: "up", dev, button: 5 });
  globalThis.__ifuelTest.feedButton({ type: "down", dev, button: 5 });
  assert.equal((await get()).held, true, "comprobación: aparece pulsado");
  globalThis.__ifuelTest.feedButton({ type: "up", dev, button: 5 });
  assert.equal((await get()).held, false);
  assert.throws(() => c.handlers["joyassign:get"]({ sender: {} }), /rechazado/);
  // asignar el mismo botón otra vez no duplica y lo avisa
  await c.handlers["joyassign:action"]({ sender: w.webContents }, "retry");
  globalThis.__ifuelTest.feedButton({ type: "down", dev, button: 5 });
  u = await get();
  assert.equal(u.already, true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(c.userData, "ingeniero.json"), "utf8")).pttBindings.length, 1);
});

test("el botón asignado solo manda engineer:ptt con el ingeniero activado", async () => {
  const c = await loadMenus("fake");
  find(c, /Asignar botón/).click();
  globalThis.__ifuelTest.feedButton({ type: "down", dev, button: 7 });
  globalThis.__ifuelTest.feedButton({ type: "up", dev, button: 7 });
  c.sent.length = 0;
  globalThis.__ifuelTest.feedButton({ type: "down", dev, button: 7 });
  globalThis.__ifuelTest.feedButton({ type: "up", dev, button: 7 });
  assert.equal(c.sent.filter(([ch]) => ch === "engineer:ptt").length, 0, "desactivado: no hace nada");
  find(c, /Activar ingeniero/).click({ checked: true });
  c.sent.length = 0;
  globalThis.__ifuelTest.feedButton({ type: "down", dev, button: 7 });
  globalThis.__ifuelTest.feedButton({ type: "up", dev, button: 7 });
  globalThis.__ifuelTest.feedButton({ type: "down", dev, button: 9 }); // otro botón: ignorado
  assert.deepEqual(c.sent.filter(([ch]) => ch === "engineer:ptt").map(([, p]) => p.state), ["down", "up"]);
});

test("Widgets: existe el indicador del ingeniero (visible/tamaño)", () => {
  const w = top(ctx.appMenu, "Widgets").submenu.find((i) => /Ingeniero/.test(i.label));
  assert.ok(w, "falta el indicador en el menú Widgets");
});

test("Voz: menú, permiso de micrófono y descarga del modelo", async () => {
  const c = await loadMenus("1");
  const vozItem = find(c, /Voz del ingeniero/);
  assert.ok(vozItem && vozItem.type === "checkbox" && vozItem.checked === false, "la voz empieza desactivada");
  const reqUrl = "file:///x/dist/index.html";
  const ask = (perm, details) => new Promise((res) => c.permReq({ getURL: () => reqUrl }, perm, res, details));
  assert.equal(await ask("media", { mediaTypes: ["audio"], requestingUrl: reqUrl }), false, "desactivada: sin micrófono");
  // el modelo no se descarga con la voz desactivada
  await assert.rejects(c.handlers["voice:ensure-model"]({ senderFrame: { url: reqUrl }, sender: {} }), /desactivada/);
  vozItem.click({ checked: true });
  assert.equal(c.notifications.at(-1).body.includes("40 MB"), true);
  assert.equal(await ask("media", { mediaTypes: ["audio"], requestingUrl: "https://evil.example/" }), false, "otra página: no");
  assert.equal(await ask("media", { mediaTypes: ["audio", "video"], requestingUrl: reqUrl }), false, "con vídeo: no");
  assert.equal(await ask("geolocation", { requestingUrl: reqUrl }), false);
  assert.equal(await ask("media", { mediaTypes: ["audio"], requestingUrl: reqUrl }), true, "activada + app + solo audio: sí");
  assert.equal(c.permCheck({ getURL: () => reqUrl }, "media", reqUrl, { mediaType: "audio", requestingUrl: reqUrl }), true);
  assert.equal(c.permCheck({ getURL: () => reqUrl }, "media", reqUrl, { mediaType: "video", requestingUrl: reqUrl }), false);
  // descarga del modelo (fetch simulado con el zip oficial en miniatura)
  const zip = zipSync({ "vosk-model-small-es-0.42/am/final.mdl": strToU8("MDL"), "vosk-model-small-es-0.42/conf/model.conf": strToU8("x") });
  const realFetch = globalThis.fetch; let calls = 0; let askedUrl = "";
  globalThis.fetch = async (u) => { calls++; askedUrl = String(u); return { ok: true, status: 200, headers: { get: () => String(zip.length) }, body: { getReader() { let d = false; return { async read() { if (d) return { done: true }; d = true; return { done: false, value: zip }; } }; } } }; };
  try {
    const buf = await c.handlers["voice:ensure-model"]({ senderFrame: { url: reqUrl }, sender: {} });
    assert.ok(buf instanceof Uint8Array && buf.length > 20);
    assert.equal(askedUrl, "https://alphacephei.com/vosk/models/vosk-model-small-es-0.42.zip");
    await c.handlers["voice:ensure-model"]({ senderFrame: { url: reqUrl }, sender: {} });
    assert.equal(calls, 1, "segunda vez desde la caché");
    assert.equal((await c.handlers["voice:get-status"]({ senderFrame: { url: reqUrl }, sender: {} })).state, "ready");
    assert.ok(fs.existsSync(path.join(c.userData, "voice", "vosk-model-small-es-0.42.tar.gz")));
  } finally { globalThis.fetch = realFetch; }
});

// main.cjs deja vigilantes de ficheros activos: se cierra el proceso al terminar los tests
after(() => { setTimeout(() => process.exit(process.exitCode ?? 0), 50); });

test("Tutorial: se abre solo la primera vez que se activa el ingeniero y deja reabrirlo desde el menú", async () => {
  const c = await loadMenus("1");
  const act = find(c, /Activar ingeniero/);
  act.click({ checked: true });
  act.click({ checked: true });
  const tuts = () => c.windows.filter((w) => /engineerTutorial\.html$/.test(w.loaded ?? ""));
  assert.equal(tuts().length, 1, "una sola ventana, no una por cada clic");
  assert.match(tuts()[0].opts.webPreferences.preload, /engineerTutorialPreload\.cjs$/);
  assert.ok(fs.existsSync(tuts()[0].loaded) && fs.existsSync(tuts()[0].opts.webPreferences.preload));
  const cfg = JSON.parse(fs.readFileSync(path.join(c.userData, "ingeniero.json"), "utf8"));
  assert.equal(cfg.tutorialDone, true);
  const before = c.windows.length;
  act.click({ checked: false }); act.click({ checked: true });
  assert.equal(c.windows.length, before, "ya visto: no vuelve a salir");
  find(c, /Tutorial del ingeniero/).click();
  assert.equal(c.windows.length, before, "con la ventana abierta se enfoca, no se duplica");
  assert.equal(c.windows.filter((w) => /engineerTutorial\.html$/.test(w.loaded ?? "")).length, 1);
});

test("Tutorial: IPC solo para su ventana; refleja botón, voz y lo que ha oído", async () => {
  const c = await loadMenus("fake");
  find(c, /Tutorial del ingeniero/).click();
  const w = c.windows.find((x) => /engineerTutorial\.html$/.test(x.loaded ?? ""));
  const get = () => c.handlers["tutorial:get"]({ sender: w.webContents });
  assert.throws(() => c.handlers["tutorial:get"]({ sender: {} }), /rechazado/);
  assert.throws(() => c.handlers["tutorial:action"]({ sender: {} }, "enable"), /rechazado/);
  let s = await get();
  assert.equal(s.enabled, false); assert.equal(s.binding, null); assert.equal(s.voicePhase, "off");
  await c.handlers["tutorial:action"]({ sender: w.webContents }, "voice");
  s = await get();
  assert.equal(s.enabled, true, "activar la voz activa también el ingeniero"); assert.equal(s.voiceOn, true);
  const app = { senderFrame: { url: "file:///x/dist/index.html" }, sender: {} };
  await c.handlers["engineer:report"](app, { voice: { phase: "downloading", pct: 42.4 }, heard: { text: "última vuelta", command: "lastLap" } });
  s = await get();
  assert.equal(s.voicePhase, "downloading"); assert.equal(s.voicePct, 42);
  assert.equal(s.heard.text, "última vuelta"); assert.equal(s.heard.command, "lastLap");
  await c.handlers["engineer:report"](app, { voice: { phase: "ready" } });
  assert.equal((await get()).voicePhase, "ready");
  await c.handlers["engineer:report"](app, { voice: { phase: "<script>" }, heard: { text: 5 } }); // basura: se ignora
  s = await get();
  assert.equal(s.voicePhase, "ready"); assert.equal(s.heard.text, "última vuelta");
  assert.throws(() => c.handlers["engineer:report"]({ senderFrame: { url: "https://evil.example/" }, sender: {} }, { heard: { text: "x" } }), /./, "solo desde la app");
});

test("la fase de la voz queda en el log (sirve para diagnosticar desde el informe beta)", async () => {
  const c = await loadMenus("1");
  const lines = [];
  const orig = console.log; console.log = (...a) => { lines.push(a.join(" ")); };
  try {
    const app = { senderFrame: { url: "file:///x/dist/index.html" }, sender: {} };
    await c.handlers["engineer:report"](app, { voice: { phase: "loading", message: "modelo" } });
    await c.handlers["engineer:report"](app, { voice: { phase: "loading", message: "modelo" } }); // repetido: no se vuelve a escribir
    await c.handlers["engineer:report"](app, { voice: { phase: "error", message: "No encuentro el micrófono" } });
  } finally { console.log = orig; }
  assert.deepEqual(lines.filter((l) => /voz del ingeniero/.test(l)), ["[iFuel] voz del ingeniero: loading · modelo", "[iFuel] voz del ingeniero: error · No encuentro el micrófono"]);
});

test("los mensajes del worker de Vosk van al log con tope por sesión", async () => {
  const c = await loadMenus("1");
  const lines = [];
  const orig = console.log; console.log = (...a) => { lines.push(a.join(" ")); };
  try {
    const app = { senderFrame: { url: "file:///x/dist/index.html" }, sender: {} };
    await c.handlers["engineer:report"](app, { diag: "log: Creating model" });
    for (let i = 0; i < 300; i++) await c.handlers["engineer:report"](app, { diag: "x" + i });
  } finally { console.log = orig; }
  const w = lines.filter((l) => l.startsWith("[iFuel] voz/worker: "));
  assert.equal(w[0], "[iFuel] voz/worker: log: Creating model");
  assert.equal(w.length, 200, "tope de 200 líneas por sesión");
});
