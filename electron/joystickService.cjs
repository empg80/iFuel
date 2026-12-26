// Lee botones de cualquier dispositivo de juego (volantes, botoneras, mandos) con SDL, sin código por marca.
const { createPttState } = require("./pttBindings.cjs");

function defaultLoadSdl() {
  process.env.SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS = "1"; // eventos aunque iRacing tenga el foco
  return require("@kmamal/sdl");
}

function createJoystickService({ loadSdl = defaultLoadSdl, onButton }) {
  let sdl = null;
  const open = new Map(); // device.id -> { inst, dev, pressedSet }
  const state = createPttState();
  const guidOf = (d) => d.guid || `${d.vendor ?? 0}:${d.product ?? 0}:${d.name ?? ""}`;

  function openDevice(d) {
    if (open.has(d.id)) return;
    let inst;
    try { inst = sdl.joystick.openDevice(d); } catch (err) { console.warn("[iFuel] no se pudo abrir", d.name, err.message); return; }
    const dev = { key: String(d.id), guid: guidOf(d), name: d.name ?? "" };
    const entry = { inst, dev, pressed: new Set() };
    open.set(d.id, entry);
    inst.on("buttonDown", ({ button }) => {
      if (state.press(dev.key, button) === "down") { entry.pressed.add(button); onButton({ type: "down", dev, button }); }
    });
    inst.on("buttonUp", ({ button }) => {
      if (state.release(dev.key, button) === "up") { entry.pressed.delete(button); onButton({ type: "up", dev, button }); }
    });
  }

  function closeDevice(id) {
    const entry = open.get(id);
    if (!entry) return;
    for (const button of [...entry.pressed]) { // no dejar el micro "pulsado" si se desconecta
      state.release(entry.dev.key, button);
      onButton({ type: "up", dev: entry.dev, button });
    }
    open.delete(id);
    try { entry.inst.close(); } catch { /* ya cerrado por SDL */ }
  }

  return {
    start() {
      if (sdl) return { ok: true };
      try { sdl = loadSdl(); } catch (err) { sdl = null; return { ok: false, reason: err.message }; }
      sdl.joystick.on("deviceAdd", (d) => openDevice(d));
      sdl.joystick.on("deviceRemove", (d) => closeDevice(d.id));
      for (const d of sdl.joystick.devices) openDevice(d);
      return { ok: true };
    },
    stop() {
      for (const id of [...open.keys()]) closeDevice(id);
      sdl = null;
    },
    devices() {
      return [...open.values()].map((e) => ({ key: e.dev.key, guid: e.dev.guid, name: e.dev.name, pressed: [...e.pressed].sort((a, b) => a - b) }));
    },
  };
}

module.exports = { createJoystickService };
