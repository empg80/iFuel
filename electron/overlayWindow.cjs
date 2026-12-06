// electron/overlayWindow.cjs
//
// Decisiones de ventana para el modo overlay (transparente, siempre encima, click-through).
// Son funciones sin estado y sin depender del ciclo de vida de Electron para poder probarlas
// con simuladores (ver test/overlayWindow.test.mjs).

/**
 * ¿La ventana principal debe ser un overlay sobre el simulador?
 * Solo con el layout "free": PitBoard y Replay/Broadcast son pantallas completas pensadas
 * para una ventana normal (segundo monitor, tablet u OBS), no para ir encima del juego.
 */
function shouldUseOverlay(state, { forceWindowed = false } = {}) {
  if (forceWindowed) return false;
  return state.overlayMode !== false && (state.layoutMode ?? "free") === "free";
}

/** Pantalla elegida por el usuario; si ya no existe (monitor desconectado), la principal. */
function pickDisplay(screen, displayId, savedBounds = null) {
  const displays = screen.getAllDisplays();
  const byId = displays.find((d) => d.id === displayId);
  if (byId) return byId;
  // Windows puede renumerar los monitores entre sesiones: se busca el que ocupa la misma posición y tamaño
  if (savedBounds) {
    const same = displays.find((d) => ["x", "y", "width", "height"].every((k) => d.bounds[k] === savedBounds[k]));
    if (same) return same;
  }
  return screen.getPrimaryDisplay();
}

/** Rectángulo que contiene todos los monitores (triple pantalla: el overlay se extiende por todos). */
function unionBounds(displays) {
  const xs0 = displays.map((d) => d.bounds.x), ys0 = displays.map((d) => d.bounds.y);
  const xs1 = displays.map((d) => d.bounds.x + d.bounds.width), ys1 = displays.map((d) => d.bounds.y + d.bounds.height);
  const x = Math.min(...xs0), y = Math.min(...ys0);
  return { x, y, width: Math.max(...xs1) - x, height: Math.max(...ys1) - y };
}

/** Bounds de la ventana del overlay: todos los monitores si el usuario lo pidió (y hay más de uno), si no el elegido. */
function overlayBounds(screen, state) {
  const displays = screen.getAllDisplays();
  if (state.overlayAllDisplays && displays.length > 1) return unionBounds(displays);
  const d = pickDisplay(screen, state.overlayDisplayId, state.overlayDisplayBounds);
  return { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height };
}

/**
 * Monitores reales dentro de la ventana del overlay, en coordenadas de la ventana (origen = esquina de `overlayBounds`).
 * En triple pantalla con monitores de distinta altura/posición la ventana (un rectángulo) contiene zonas muertas
 * que no pertenecen a ningún monitor: los widgets solo deben vivir dentro de estos rectángulos.
 * `primary` marca el monitor elegido por el usuario (donde caen los widgets sin posición válida).
 */
function screenRects(screen, state) {
  const win = overlayBounds(screen, state);
  const displays = screen.getAllDisplays();
  const all = state.overlayAllDisplays && displays.length > 1;
  const chosen = pickDisplay(screen, state.overlayDisplayId, state.overlayDisplayBounds);
  const list = all ? displays : [chosen];
  return list.map((d) => ({
    x: d.bounds.x - win.x, y: d.bounds.y - win.y, width: d.bounds.width, height: d.bounds.height,
    primary: d.id === chosen.id,
  }));
}

/**
 * Posición/tamaño guardados de la ventana normal (pitboard en el monitor secundario).
 * Devuelve los bounds si siguen cayendo en algún monitor conectado; si no (monitor desconectado), null.
 */
function pickWindowBounds(saved, displays) {
  if (!saved || ![saved.x, saved.y, saved.width, saved.height].every(Number.isFinite)) return null;
  if (saved.width < 300 || saved.height < 200) return null;
  const visible = displays.some((d) => {
    const b = d.workArea ?? d.bounds;
    const w = Math.min(saved.x + saved.width, b.x + b.width) - Math.max(saved.x, b.x);
    const h = Math.min(saved.y + saved.height, b.y + b.height) - Math.max(saved.y, b.y);
    return w >= 200 && h >= 100; // al menos una parte razonable dentro del monitor
  });
  return visible ? { x: saved.x, y: saved.y, width: saved.width, height: saved.height } : null;
}

/**
 * Posición inicial de la ventana normal cuando aún no hay una guardada: en un monitor distinto del
 * overlay (el del juego) si existe, centrada y sin pasar de 1280x800. Con un solo monitor, null (tamaño por defecto).
 */
function defaultWindowBounds(displays, overlayDisplayId, size = { width: 1280, height: 800 }) {
  const other = displays.find((d) => d.id !== overlayDisplayId);
  if (!other) return null;
  const b = other.workArea ?? other.bounds;
  const width = Math.min(size.width, b.width);
  const height = Math.min(size.height, b.height);
  return { x: Math.round(b.x + (b.width - width) / 2), y: Math.round(b.y + (b.height - height) / 2), width, height };
}

/** Opciones del BrowserWindow principal, en modo overlay o en modo ventana normal. */
function buildMainWindowOptions({ overlay, bounds, isDev, preloadPath, iconPath, windowBounds = null }) {
  const webPreferences = {
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
    devTools: isDev, // DevTools sólo en desarrollo
    backgroundThrottling: false, // que el overlay no se congele cuando el juego tiene el foco
    autoplayPolicy: "no-user-gesture-required", // el spotter suena sin que nadie haya hecho clic
    preload: preloadPath,
  };

  if (!overlay) {
    return {
      ...(windowBounds ?? { width: 800, height: 600 }),
      frame: true,
      transparent: false,
      backgroundColor: "#202020",
      alwaysOnTop: false,
      resizable: true,
      icon: iconPath,
      webPreferences,
    };
  }

  return {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false, // nunca roba el foco al simulador (WS_EX_NOACTIVATE en Windows)
    skipTaskbar: true, // se controla desde el icono de la bandeja y los atajos
    show: false, // se muestra con showInactive() para no activar la ventana
    icon: iconPath,
    webPreferences,
  };
}

/**
 * Aplica el comportamiento de overlay a una ventana ya creada:
 * - bloqueada  -> click-through: todos los clics atraviesan hasta el juego;
 * - desbloqueada -> modo edición: la ventana captura el ratón para arrastrar los widgets.
 * Es idempotente: se puede llamar cada vez que cambia el estado.
 */
function applyOverlayBehavior(win, { locked, bounds }) {
  if (!win || win.isDestroyed()) return;

  if (bounds) {
    const current = win.getBounds();
    if (
      current.x !== bounds.x ||
      current.y !== bounds.y ||
      current.width !== bounds.width ||
      current.height !== bounds.height
    ) {
      win.setBounds(bounds);
    }
  }

  win.setAlwaysOnTop(true, "screen-saver"); // nivel más alto: por encima de ventanas a pantalla completa
  win.setFocusable(false);
  // forward: true sigue enviando mousemove a la página aunque los clics se ignoren
  win.setIgnoreMouseEvents(!!locked, { forward: true });
}

/** Reafirma "siempre encima": el juego u otra ventana pueden haberla tapado. */
function keepOnTop(win) {
  if (!win || win.isDestroyed() || !win.isVisible()) return;
  win.setAlwaysOnTop(true, "screen-saver");
  win.moveTop();
}

module.exports = {
  shouldUseOverlay,
  pickDisplay,
  unionBounds,
  screenRects,
  overlayBounds,
  pickWindowBounds,
  defaultWindowBounds,
  buildMainWindowOptions,
  applyOverlayBehavior,
  keepOnTop,
};
