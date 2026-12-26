// Lógica pura del botón de hablar del ingeniero (sin hardware ni Electron).
const MAX_BINDINGS = 8;

function normalizeBindings(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const b of raw) {
    if (!b || typeof b !== "object") continue;
    if (typeof b.guid !== "string" || !b.guid || b.guid.length > 100) continue;
    if (!Number.isInteger(b.button) || b.button < 0 || b.button > 255) continue;
    if (out.some((o) => o.guid === b.guid && o.button === b.button)) continue;
    out.push({ guid: b.guid, name: typeof b.name === "string" ? b.name.slice(0, 80) : "", button: b.button });
    if (out.length >= MAX_BINDINGS) break;
  }
  return out;
}

function bindingMatches(bindings, dev, button) {
  return bindings.some((b) => b.guid === dev.guid && b.button === button);
}

// Estado de botones pulsados: evita down duplicados y permite liberar todo al desconectar un mando.
function createPttState() {
  const pressed = new Set();
  const k = (d, b) => `${d}#${b}`;
  return {
    press(dev, button) {
      const key = k(dev, button);
      if (pressed.has(key)) return null;
      pressed.add(key);
      return "down";
    },
    release(dev, button) {
      return pressed.delete(k(dev, button)) ? "up" : null;
    },
    releaseAll(dev) {
      let n = 0;
      for (const key of [...pressed]) if (key.startsWith(`${dev}#`)) { pressed.delete(key); n++; }
      return n;
    },
  };
}

// Sesión de "Asignar": el primer down de cualquier dispositivo gana; timeout o cancel => null.
function createAssignSession(timeoutMs, onDone) {
  let done = false;
  const finish = (v) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    onDone(v);
  };
  const timer = setTimeout(() => finish(null), timeoutMs);
  return {
    onButton(e) {
      if (done || e.type !== "down") return;
      finish({ guid: e.dev.guid, name: e.dev.name ?? "", button: e.button });
    },
    cancel() { finish(null); },
  };
}

module.exports = { normalizeBindings, bindingMatches, createPttState, createAssignSession, MAX_BINDINGS };
