// electron/main.cjs
const {
  app,
  BrowserWindow,
  Menu,
  ipcMain,
  Tray,
  Notification,
  globalShortcut,
  screen,
  shell,
  nativeImage,
  clipboard,
  dialog,
  session,
} = require("electron");
const fs = require("fs");
const { Worker } = require("worker_threads");
const path = require("path");
const util = require("util");
const { pathToFileURL } = require("url");
const overlayWindow = require("./overlayWindow.cjs");
const { normalizeBindings, bindingMatches, createAssignSession } = require("./pttBindings.cjs");
const { createJoystickService } = require("./joystickService.cjs");
const { createVoiceModelManager } = require("./voiceModel.cjs");
const { micPermissionAllowed } = require("./voicePermission.cjs");
const betaReport = require("./betaReport.cjs");

// Salida de emergencia: `iFuel.exe --windowed` (o IFUEL_WINDOWED=1) arranca como ventana normal
const forceWindowed =
  process.argv.includes("--windowed") || process.env.IFUEL_WINDOWED === "1";

let mainWindow = null;
let telemetryModule = null;
let telemetryServerRunning = false;
let telemetryHandle = null; // { stop, startRecording, ... } devuelto por startTelemetryServer
let tray = null;
let windowIsOverlay = false; // la ventana principal se creó como overlay
let recordingFile = null; // grabación de diagnóstico en curso
let topmostTimer = null;
let quitting = false;

// NUEVO: a nivel global, no dentro de createWindow
let replayWindow = null;

const isDev = !app.isPackaged; // dev vs producción [web:17]
// Solo en desarrollo se admite cargar la UI desde el servidor de Vite; en la app instalada se ignora la variable de entorno
const DEV_START_URL = isDev ? process.env.ELECTRON_START_URL : undefined;

// Versión beta (0.x.y-beta.N): graba la sesión sola y genera un informe .zip al cerrar
const isBetaBuild = betaReport.isBeta(app.getVersion());
const runStartedAt = Date.now();

// Log en archivo (userData/logs/ifuel.log): la app instalada no tiene consola visible
function setupFileLogging() {
  try {
    const logPath = path.join(app.getPath("userData"), "logs", "ifuel.log");
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    try {
      if (fs.statSync(logPath).size > 2 * 1024 * 1024) fs.renameSync(logPath, logPath + ".old");
    } catch {
      /* no existe todavía */
    }
    for (const level of ["log", "info", "warn", "error"]) {
      const original = console[level].bind(console);
      console[level] = (...args) => {
        original(...args);
        try {
          const text = args
            .map((a) => (a instanceof Error ? a.stack || a.message : typeof a === "string" ? a : util.inspect(a)))
            .join(" ");
          fs.appendFileSync(logPath, `${new Date().toISOString()} [${level}] ${text}\n`);
        } catch {
          /* el log nunca debe romper la app */
        }
      };
    }
    process.on("uncaughtException", (err) => console.error("uncaughtException:", err));
    process.on("unhandledRejection", (err) => console.error("unhandledRejection:", err));
    console.log(
      `[iFuel] Inicio v${app.getVersion()} (${app.isPackaged ? "instalada" : "desarrollo"}), ` +
        `Electron ${process.versions.electron}, ${process.platform} ${process.arch}, ` +
        `modo ventana forzado: ${forceWindowed}`,
    );
  } catch {
    /* sin log */
  }
}
setupFileLogging();

// Origen permitido para cargar/navegar y para aceptar IPC: la propia app (dist/ por file://, o Vite en desarrollo)
const APP_DIST_URL = require("url").pathToFileURL(path.join(__dirname, "..", "dist")).href;
// Se compara decodificado y en minúsculas: Windows puede variar la letra de unidad y los %20 entre APIs
const normUrl = (u) => {
  try {
    return decodeURIComponent(u).replace(/\\/g, "/").toLowerCase();
  } catch {
    return String(u).toLowerCase();
  }
};
const APP_DIST_NORM = normUrl(APP_DIST_URL);
function isAppUrl(url) {
  if (typeof url !== "string") return false;
  if (DEV_START_URL) return url.startsWith(DEV_START_URL);
  const n = normUrl(url);
  if (n === APP_DIST_NORM || n.startsWith(APP_DIST_NORM + "/")) return true;
  // Respaldo por si Windows formatea la ruta de otra forma: la única página file:// posible es dist/index.html
  return /^file:\/\/.*\/dist\/index\.html(#.*)?$/.test(n);
}

// Endurece un BrowserWindow: sin ventanas nuevas, sin webviews y sin navegar fuera de la propia app
function hardenWebContents(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  const block = (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  };
  win.webContents.on("will-navigate", block);
  win.webContents.on("will-redirect", block);
  win.webContents.on("will-attach-webview", (event) => event.preventDefault());
  // Si el renderizador se cae (memoria, GPU), el overlay se quedaría en blanco en plena carrera: se recarga (máx. 3 veces por minuto)
  let reloads = [];
  win.webContents.on("render-process-gone", (_event, details) => {
    console.error("[iFuel] Proceso de render caído:", details?.reason, details?.exitCode);
    if (details?.reason === "clean-exit" || details?.reason === "killed") return;
    const now = Date.now();
    reloads = reloads.filter((t) => now - t < 60_000);
    if (reloads.length >= 3) return;
    reloads.push(now);
    setTimeout(() => { try { if (!win.isDestroyed()) win.webContents.reload(); } catch { /* ventana cerrada */ } }, 500);
  });
}

// Solo las páginas de la propia app pueden llamar al IPC (defensa en profundidad: la navegación ya está limitada)
function isTrustedSender(event) {
  try {
    const url = event.senderFrame?.url ?? event.sender.getURL();
    const ok = isAppUrl(url);
    if (!ok) console.warn("[iFuel] IPC rechazado desde:", url);
    return ok;
  } catch {
    return false;
  }
}
function handleTrusted(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event)) throw new Error("IPC rechazado: origen no permitido");
    return fn(event, ...args);
  });
}
function onTrusted(channel, fn) {
  ipcMain.on(channel, (event, ...args) => {
    if (isTrustedSender(event)) fn(event, ...args);
  });
}

function createReplayWindow() {
  if (replayWindow) return;

  replayWindow = new BrowserWindow({
    width: 1920,
    height: 1080,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    alwaysOnTop: false,
    resizable: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      devTools: isDev,
      backgroundThrottling: false,
      autoplayPolicy: "no-user-gesture-required",
      preload: path.join(__dirname, "preload.cjs"),
    },
  });

  hardenWebContents(replayWindow);

  const startUrl = DEV_START_URL;

  if (startUrl) {
    replayWindow.loadURL(startUrl + "#/replay");
  } else {
    replayWindow.loadFile(
      path.join(__dirname, "../dist/index.html"),
      { hash: "replay" }
    );
  }

  const win = replayWindow;
  win.webContents.on("did-finish-load", () => {
    if (!win.isDestroyed()) win.webContents.send("overlay-state-changed", fullOverlayState());
  });
  win.on("closed", () => {
    if (replayWindow === win) replayWindow = null;
  });
}

function setReplayVisible(visible) {
  overlayState.replayVisible = visible;
  saveOverlayState();

  if (visible) {
    if (!replayWindow) {
      createReplayWindow();
    } else {
      replayWindow.show();
    }
  } else if (replayWindow) {
    replayWindow.close();
  }

  sendOverlayState();
}



const overlayStatePath = path.join(app.getPath("userData"), "overlay-state.json");

const DEFAULT_OVERLAY_STATE = {
  fuelVisible: true,
  standingBattleVisible: true,
  yellowVisible: true,
  pitClearAirVisible: true,
  rejoinVisible: true,
  engineerBadgeVisible: true,
  engineerWaveVisible: true,
  engineerVoice: false,
  engineerAlerts: [], // avisos automáticos del ingeniero activados (ids de src/engineer/proactive.ts); ninguno por defecto
  standingsVisible: true,
  standingsIrDelta: true, // muestra la variación de iRating estimada en la clasificación (solo en carrera)
  driverVisible: true,
  weatherVisible: true,
  carVisible: false,
  dashVisible: false, // dashboard de volante (layout libre)
  hideOutOfCar: true, // overlay: los widgets solo se ven con el coche en pista (no en garaje, replay ni menús)
  showAllWidgets: true, // al desbloquear, mostrar también los widgets que solo salen por evento (para colocarlos)
  widgetsLocked: true,
  fuelSettingsVisible: false,
  replayVisible: false, // ventana de broadcast apagada por defecto
  replayDesign: "tv", // tv | ribbon | pylon
  replayPalette: "cyan", // cyan | f1 | green | orange | mono | custom
  replayGapMode: "leader", // leader | interval
  replayGuides: false, // contorno de los huecos de logo y trazado (para colocar la imagen en OBS)
  replayPhaseS: 10, // segundos por fase (General / categorías)

  fuelScale: 1,
  relativeScale: 1,
  pitClearScale: 1,
  rejoinScale: 1,
  engineerBadgeScale: 1,
  engineerWaveScale: 1,
  yellowScale: 1,
  standingsScale: 1,
  driverScale: 1,
  weatherScale: 1,
  carScale: 1,
  dashScale: 1,
  layoutMode: "free",

  fuelDetail: "compact", // "compact" (datos clave) | "full" (todos los datos) en el widget de combustible
  overlayMode: true, // ventana transparente, siempre encima y click-through (solo layout "free")
  spotterEnabled: true, // spotter de audio (lateral + avisos)
  engineerEnabled: false, // ingeniero: atajos de teclado globales (apagado hasta que el usuario lo active)
  spotterTones: true,
  spotterVoice: true,
  spotterAlerts: true,
  spotterVolume: 0.8,
  spotterVoiceName: "claude", // claude | dave (voces naturales pregrabadas) | system (voz de Windows)
  spotterMuted: [], // avisos de voz silenciados uno a uno
  spotterTestNonce: 0,
  overlayDisplayId: null, // monitor donde se dibuja el overlay (null = principal)
  overlayAllDisplays: false, // true = el overlay ocupa todos los monitores (triple pantalla)
  quickPanelVisible: true, // botón flotante para mostrar/ocultar widgets sin ir a la bandeja
  overlayDisplayBounds: null, // {x,y,width,height} de ese monitor: Windows puede cambiar el id entre sesiones, se reconoce por posición
};

function validateOverlayState(candidate) {
  if (typeof candidate !== "object" || candidate === null) return false;

  const boolKeys = [
    "fuelVisible",
    "standingBattleVisible",
    "yellowVisible",
    "pitClearAirVisible",
    "rejoinVisible",
    "engineerBadgeVisible",
    "engineerWaveVisible",
    "engineerVoice",
    "engineerEnabled",
    "standingsVisible",
    "standingsIrDelta",
    "driverVisible",
    "weatherVisible",
    "carVisible",
    "dashVisible",
    "showAllWidgets",
    "hideOutOfCar",
    "overlayAllDisplays",
    "quickPanelVisible",
    "widgetsLocked",
    "fuelSettingsVisible",
    "replayVisible",
    "overlayMode",
  ];
  const numberKeys = [
    "fuelScale",
    "relativeScale",
    "pitClearScale",
    "rejoinScale",
    "engineerBadgeScale",
    "engineerWaveScale",
    "yellowScale",
    "standingsScale",
    "driverScale",
    "weatherScale",
    "carScale",
    "dashScale",
  ];

  for (const key of boolKeys) {
    if (typeof candidate[key] !== "boolean") return false;
  }
  for (const key of numberKeys) {
    const v = candidate[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0.5 || v > 3) {
      return false;
    }
  }

  for (const key of ["spotterEnabled", "spotterTones", "spotterVoice", "spotterAlerts"]) {
    if (typeof candidate[key] !== "boolean") return false;
  }
  if (candidate.engineerAlerts !== undefined && (!Array.isArray(candidate.engineerAlerts) || !candidate.engineerAlerts.every((x) => typeof x === "string"))) return false;
  if (!Array.isArray(candidate.spotterMuted) || !candidate.spotterMuted.every((x) => typeof x === "string")) return false;
  if (!["claude", "dave", "system"].includes(candidate.spotterVoiceName)) return false;
  if (typeof candidate.spotterVolume !== "number" || !(candidate.spotterVolume >= 0.1 && candidate.spotterVolume <= 1)) {
    return false;
  }

  if (
    candidate.fuelDetail != null &&
    !["compact", "full"].includes(candidate.fuelDetail)
  ) {
    return false;
  }

  if (candidate.replayDesign != null && !["tv", "ribbon", "pylon"].includes(candidate.replayDesign)) return false;
  if (candidate.replayPalette != null && !["cyan", "f1", "green", "orange", "mono", "custom"].includes(candidate.replayPalette)) return false;
  if (candidate.replayGapMode != null && !["leader", "interval"].includes(candidate.replayGapMode)) return false;
  if (candidate.replayGuides != null && typeof candidate.replayGuides !== "boolean") return false;
  if (candidate.replayPhaseS != null && ![5, 10, 15, 20].includes(candidate.replayPhaseS)) return false;

  if (candidate.overlayDisplayBounds != null) {
    const b = candidate.overlayDisplayBounds;
    if (typeof b !== "object" || !["x", "y", "width", "height"].every((k) => Number.isFinite(b[k]))) return false;
  }
  if (
    candidate.overlayDisplayId != null &&
    !Number.isInteger(candidate.overlayDisplayId)
  ) {
    return false;
  }

  if (
    candidate.layoutMode &&
    !["free", "pitboard", "replay"].includes(candidate.layoutMode)
  ) {
    return false;
  }

  return true;
}


function loadOverlayState() {
  try {
    const raw = fs.readFileSync(overlayStatePath, { encoding: "utf8" });
    const parsed = JSON.parse(raw);
    // Se completa con los valores por defecto: un JSON guardado por una versión
    // anterior (sin claves nuevas) ya no resetea todos los ajustes.
    const merged = { ...DEFAULT_OVERLAY_STATE, ...parsed };
    // Claves obsoletas (p. ej. pbDriverVisible de betas anteriores): se descartan al cargar
    for (const k of Object.keys(merged)) if (!(k in DEFAULT_OVERLAY_STATE)) delete merged[k];
    if (!validateOverlayState(merged)) throw new Error("Invalid overlay state");
    return merged;
  } catch {
    return null;
  }
}

function saveOverlayState() {
  try {
    if (!validateOverlayState(overlayState)) {
      console.error("Refusing to save invalid overlayState");
      return;
    }
    fs.writeFileSync(
      overlayStatePath,
      JSON.stringify(overlayState, null, 2),
      { encoding: "utf8" },
    );
  } catch (err) {
    console.error("Error saving overlayState:", err);
  }
}


// ---- Frases del spotter: spotter-frases.json en la carpeta de datos del usuario (editable) ----
const SPOTTER_PHRASES_DEFAULT = {
  left: "Izquierda",
  right: "Derecha",
  both: "Tres en línea",
  twoLeft: "Dos a la izquierda",
  twoRight: "Dos a la derecha",
  clear: "Libre",
  fastClass: "{clase} por detrás, número {numero}",
  fastClassNoName: "Bandera azul, coche número {numero} por detrás",
  debris: "Debris",
  incident: "Coche parado",
  yellow: "Amarilla",
  distance: " a {metros} metros",
  fuelCritical: "Combustible crítico",
  windowOpen: "Ventana de parada abierta",
  boxNow: "Entra a boxes esta vuelta",
  lastLap: "Última vuelta",
  checkered: "Bandera a cuadros",
  rainStart: "Empieza a llover",
  rainStop: "Deja de llover",
  rainRisk: "Riesgo de lluvia",
  rejoinStop: "No entres",
  rejoinWait: "Espera, viene el {numero}",
  rejoinWaitNoNum: "Espera",
  rejoinGo: "Entra ya",
  test: "Spotter activo. Izquierda. Derecha. Libre.",
};
const spotterPhrasesPath = path.join(app.getPath("userData"), "spotter-frases.json");

function readSpotterPhrases() {
  try {
    if (!fs.existsSync(spotterPhrasesPath)) {
      fs.writeFileSync(spotterPhrasesPath, JSON.stringify(SPOTTER_PHRASES_DEFAULT, null, 2), "utf8");
    }
    const phrases = JSON.parse(fs.readFileSync(spotterPhrasesPath, "utf8"));
    // Migración (beta.69): el texto antiguo decía "Clase rápida" aunque solo hubiera una clase. Solo se cambia si sigue siendo el de fábrica.
    const OLD_NO_NAME = ["Clase rápida por detrás, número {numero}"];
    if (OLD_NO_NAME.includes(phrases.fastClassNoName)) {
      phrases.fastClassNoName = SPOTTER_PHRASES_DEFAULT.fastClassNoName;
      fs.writeFileSync(spotterPhrasesPath, JSON.stringify(phrases, null, 2), "utf8");
    }
    return phrases;
  } catch (err) {
    console.warn("[iFuel] spotter-frases.json no se pudo leer (se usan las frases por defecto):", err.message);
    return {};
  }
}
function pushSpotterPhrases() {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("spotter:phrases", readSpotterPhrases());
}
handleTrusted("spotter:get-phrases", () => readSpotterPhrases());

// ---- Ingeniero de pista: ingeniero.json (atajos, pasos de combustible y frases) en la carpeta de datos del usuario ----
const DEFAULT_VOICE_MODEL_URL = "https://alphacephei.com/vosk/models/vosk-model-small-es-0.42.zip";
const VOICE_PHRASE_IDS = ["lastLap", "bestLap", "fuel", "remaining", "position", "fuelPlus", "fuelMinus", "fuelBigPlus", "fuelBigMinus", "fuelFinish", "tyres", "clearStop", "gapAhead", "gapBehind", "tyreStatus", "needStop", "incidents", "pitWhen", "timeLeft", "leaderBest", "gapLeader", "whoAhead", "whoBehind", "fuelSetN", "fuelTo", "fuelFullTank", "tyresFront", "tyresRear", "tyresLeft", "tyresRight", "windshield", "fastRepair", "help"];
const ENGINEER_DEFAULT = {
  // Un atajo global por orden. Mapea cada botón del volante a una de estas teclas (p. ej. con SimHub) o cámbialas aquí.
  shortcuts: {
    lastLap: "CommandOrControl+Alt+F1",
    bestLap: "CommandOrControl+Alt+F2",
    fuel: "CommandOrControl+Alt+F3",
    remaining: "CommandOrControl+Alt+F4",
    position: "CommandOrControl+Alt+F5",
    fuelPlus: "CommandOrControl+Alt+F6",
    fuelMinus: "CommandOrControl+Alt+F7",
    fuelBigPlus: "CommandOrControl+Alt+F8",
    fuelBigMinus: "CommandOrControl+Alt+F9",
    fuelFinish: "CommandOrControl+Alt+F10",
    tyres: "CommandOrControl+Alt+F11",
    clearStop: "CommandOrControl+Alt+F12",
  },
  // Botones de "pulsar para hablar" (se rellenan desde el menú Ingeniero → Asignar botón de hablar)
  pttBindings: [],
  // Voz (Vosk, sin conexión): micrófono por nombre ("" = el predeterminado), modelo oficial y frases propias por orden
  micName: "",
  modelUrl: DEFAULT_VOICE_MODEL_URL,
  voicePhrases: {},
  fuelStep: 1,
  fuelBigStep: 5,
  phrases: {
    lastLap: "Última vuelta, {tiempo}",
    bestLap: "Tu mejor vuelta, {tiempo}",
    fuel: "Quedan {litros} litros, gasolina para {vueltas} vueltas",
    remainingLaps: "Quedan {vueltas} vueltas",
    remainingTime: "Quedan {tiempo}",
    position: "Vas en posición {posicion}",
    fuelSet: "{litros} litros, total {total}",
    fuelNone: "Sin repostaje",
    fuelFull: "Depósito lleno, {litros} litros",
    fuelFinish: "Para terminar, {litros} litros, total {total}",
    tyresOn: "Cuatro neumáticos",
    tyresOff: "Sin cambio de neumáticos",
    clearStop: "Parada borrada",
    noData: "Aún no tengo ese dato",
    unknown: "No te he entendido",
    voiceLoading: "Aún estoy cargando la voz",
    help: "Puedes pedirme la última vuelta, la mejor vuelta, la gasolina, la posición, añadir o quitar litros, cuatro neumáticos o borrar la parada",
    failed: "No he podido cambiar la parada",
  },
};
const engineerConfigPath = path.join(app.getPath("userData"), "ingeniero.json");

function readEngineerConfig() {
  let user = {};
  try {
    if (!fs.existsSync(engineerConfigPath)) {
      fs.writeFileSync(engineerConfigPath, JSON.stringify(ENGINEER_DEFAULT, null, 2), "utf8");
    } else {
      user = JSON.parse(fs.readFileSync(engineerConfigPath, "utf8")) ?? {};
    }
  } catch (err) {
    console.warn("[iFuel] ingeniero.json no se pudo leer (se usan los valores por defecto):", err.message);
  }
  const step = (v, d) => (typeof v === "number" && Number.isFinite(v) && v >= 1 && v <= 50 ? Math.round(v) : d);
  const shortcuts = { ...ENGINEER_DEFAULT.shortcuts };
  for (const [id, acc] of Object.entries(user.shortcuts ?? {})) {
    if (id in shortcuts && (acc === "" || (typeof acc === "string" && acc.length < 60))) shortcuts[id] = acc; // "" = sin atajo
  }
  const phrases = { ...ENGINEER_DEFAULT.phrases };
  for (const [k, v] of Object.entries(user.phrases ?? {})) if (k in phrases && typeof v === "string" && v.length < 200) phrases[k] = v;
  const voicePhrases = {};
  for (const [id, list] of Object.entries(user.voicePhrases ?? {})) {
    if (!VOICE_PHRASE_IDS.includes(id) || !Array.isArray(list)) continue;
    const ok = list.filter((x) => typeof x === "string" && x.trim() && x.length < 80).slice(0, 20);
    if (ok.length) voicePhrases[id] = ok;
  }
  const micName = typeof user.micName === "string" && user.micName.length < 120 ? user.micName : "";
  const modelUrl = typeof user.modelUrl === "string" && /^https:\/\/[^\s]{4,300}\.zip$/i.test(user.modelUrl) ? user.modelUrl : DEFAULT_VOICE_MODEL_URL;
  return { shortcuts, phrases, pttBindings: normalizeBindings(user.pttBindings), fuelStep: step(user.fuelStep, 1), fuelBigStep: step(user.fuelBigStep, 5), micName, modelUrl, voicePhrases };
}

let engineerRegistered = [];
function registerEngineerShortcuts() {
  for (const acc of engineerRegistered) globalShortcut.unregister(acc);
  engineerRegistered = [];
  if (!overlayState.engineerEnabled) return;
  const taken = new Set(["CommandOrControl+Shift+L", "CommandOrControl+Shift+H"]);
  const failed = [];
  for (const [id, acc] of Object.entries(readEngineerConfig().shortcuts)) {
    if (!acc) continue;
    if (taken.has(acc)) { failed.push(`${id} (repetido)`); continue; }
    try {
      const ok = globalShortcut.register(acc, () => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("engineer:command", id);
      });
      if (ok) { engineerRegistered.push(acc); taken.add(acc); } else failed.push(`${id} (${acc})`);
    } catch {
      failed.push(`${id} (atajo no válido)`);
    }
  }
  if (failed.length) notify("iFuel: ingeniero", `No se pudieron registrar: ${failed.join(", ")}. Revisa ingeniero.json (¿los usa otra aplicación?)`);
}
function pushEngineerConfig() {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("engineer:config", readEngineerConfig());
}
handleTrusted("engineer:get-config", () => readEngineerConfig());
// ---- Botón de hablar (pulsar para hablar): lectura genérica de cualquier volante/botonera con SDL ----
let pttAssign = null;
let joystickStatus = { ok: false, reason: "sin iniciar" };
function writePttBindings(bindings) {
  let user = {};
  try { user = JSON.parse(fs.readFileSync(engineerConfigPath, "utf8")) ?? {}; } catch { user = { ...ENGINEER_DEFAULT }; }
  user.pttBindings = bindings;
  fs.writeFileSync(engineerConfigPath, JSON.stringify(user, null, 2), "utf8");
  pushEngineerConfig();
}
// ---- Tutorial de primer uso: se abre la primera vez que se activa el ingeniero (marca en ingeniero.json) ----
function tutorialSeen() {
  try { return JSON.parse(fs.readFileSync(engineerConfigPath, "utf8"))?.tutorialDone === true; } catch { return false; }
}
function markTutorialSeen() {
  let user = {};
  try { user = JSON.parse(fs.readFileSync(engineerConfigPath, "utf8")) ?? {}; } catch { user = { ...ENGINEER_DEFAULT }; }
  user.tutorialDone = true;
  try { fs.writeFileSync(engineerConfigPath, JSON.stringify(user, null, 2), "utf8"); } catch (err) { console.warn("[iFuel] no se pudo guardar tutorialDone:", err.message); }
}
// Lo que el renderer cuenta al tutorial (estado de la voz y la última frase entendida). Solo desde la app.
let engineerLive = { voicePhase: "off", voicePct: null, voiceMessage: "", heard: null, held: false, mics: [], micActive: "", micLevel: 0, micLevelAt: 0 };
let voiceDiagCount = 0;
const VOICE_PHASES = ["off", "downloading", "loading", "ready", "error"];
handleTrusted("engineer:report", (_e, p) => {
  if (typeof p !== "object" || p === null) return;
  if (typeof p.diag === "string" && (p.diag.startsWith("pulsación:") || voiceDiagCount < 200)) { // mensajes internos del worker de Vosk; tope por sesión para no llenar el log
    if (!p.diag.startsWith("pulsación:")) voiceDiagCount++;
    console.log(`[iFuel] voz/worker: ${p.diag.slice(0, 300)}`);
  }
  if (p.voice && VOICE_PHASES.includes(p.voice.phase)) {
    // queda en el log del informe beta: los errores del renderer no se recogen en ningún otro sitio
    if (engineerLive.voicePhase !== p.voice.phase || (typeof p.voice.message === "string" && p.voice.message !== engineerLive.voiceMessage)) {
      console.log(`[iFuel] voz del ingeniero: ${p.voice.phase}${typeof p.voice.message === "string" && p.voice.message ? ` · ${p.voice.message.slice(0, 160)}` : ""}`);
    }
    engineerLive.voicePhase = p.voice.phase;
    engineerLive.voicePct = typeof p.voice.pct === "number" ? Math.max(0, Math.min(100, Math.round(p.voice.pct))) : null;
    engineerLive.voiceMessage = typeof p.voice.message === "string" ? p.voice.message.slice(0, 160) : "";
  }
  if (p.mics && Array.isArray(p.mics.list)) {
    const list = p.mics.list.filter((x) => typeof x === "string" && x && x.length < 120).slice(0, 20);
    const active = typeof p.mics.active === "string" ? p.mics.active.slice(0, 120) : "";
    if (JSON.stringify(list) !== JSON.stringify(engineerLive.mics) || active !== engineerLive.micActive) {
      engineerLive.mics = list; engineerLive.micActive = active;
      console.log(`[iFuel] micrófonos: ${list.join(" | ")} · en uso: ${active || "?"}`);
      refreshMenu();
    }
  }
  if (typeof p.micLevel === "number" && Number.isFinite(p.micLevel)) {
    engineerLive.micLevel = Math.max(0, Math.min(1, p.micLevel)); engineerLive.micLevelAt = Date.now();
  }
  if (p.heard && typeof p.heard.text === "string") {
    console.log(`[iFuel] voz oído: "${p.heard.text.slice(0, 120)}" → ${typeof p.heard.command === "string" ? p.heard.command.slice(0, 30) : "sin orden"}`);
    engineerLive.heard = { text: p.heard.text.slice(0, 120), command: typeof p.heard.command === "string" ? p.heard.command.slice(0, 30) : null, at: Date.now() };
  }
});
let tutorialWindow = null;
function openEngineerTutorial() {
  markTutorialSeen();
  if (tutorialWindow && !tutorialWindow.isDestroyed()) { tutorialWindow.focus(); return; }
  tutorialWindow = new BrowserWindow({
    width: 560, height: 700, title: "iFuel · Tutorial del ingeniero", autoHideMenuBar: true, backgroundColor: "#0b0f14",
    webPreferences: { preload: path.join(__dirname, "engineerTutorialPreload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  tutorialWindow.setMenu(null);
  hardenWebContents(tutorialWindow);
  tutorialWindow.on("closed", () => { tutorialWindow = null; });
  tutorialWindow.loadFile(path.join(__dirname, "engineerTutorial.html"));
}
function maybeShowEngineerTutorial() {
  if (!tutorialSeen()) openEngineerTutorial();
}
function setEngineerEnabled(on) {
  overlayState.engineerEnabled = on;
  saveOverlayState();
  sendOverlayState();
  registerEngineerShortcuts();
  if (on) startPtt();
  refreshMenu();
}
function setEngineerVoice(on) {
  overlayState.engineerVoice = on;
  saveOverlayState();
  sendOverlayState();
  refreshMenu();
}
// Los ticks del menú Ingeniero se pintan al construirlo: si el cambio viene del tutorial hay que reconstruirlo
function refreshMenu() {
  try { if (app.isReady()) createMenu(); } catch (err) { console.warn("[iFuel] no se pudo refrescar el menú:", err.message); }
}
function tutorialState() {
  const cfg = readEngineerConfig();
  return {
    enabled: !!overlayState.engineerEnabled,
    voiceOn: !!overlayState.engineerVoice,
    binding: cfg.pttBindings[0] ? { name: cfg.pttBindings[0].name, button: cfg.pttBindings[0].button, count: cfg.pttBindings.length } : null,
    joystickOk: joystickStatus.ok !== false,
    voicePhase: overlayState.engineerVoice ? engineerLive.voicePhase : "off",
    voicePct: engineerLive.voicePct,
    voiceMessage: engineerLive.voiceMessage,
    download: voiceStatus,
    held: engineerLive.held,
    heard: engineerLive.heard,
    mics: engineerLive.mics,
    micActive: engineerLive.micActive,
    micName: cfg.micName,
    micLevel: Date.now() - engineerLive.micLevelAt < 800 ? engineerLive.micLevel : 0,
  };
}
ipcMain.handle("tutorial:get", (event) => {
  if (!tutorialWindow || tutorialWindow.isDestroyed() || event.sender !== tutorialWindow.webContents) throw new Error("IPC rechazado: origen no permitido");
  return tutorialState();
});
// Micrófono del ingeniero: se guarda en ingeniero.json (micName) y el renderer reinicia la voz con el nuevo. "" = predeterminado de Windows.
function setMicName(name) {
  if (typeof name !== "string" || name.length >= 120) return false;
  if (name && !engineerLive.mics.includes(name)) return false;
  let user = {};
  try { user = JSON.parse(fs.readFileSync(engineerConfigPath, "utf8")) ?? {}; } catch { /* se crea de nuevo */ }
  user.micName = name;
  try { fs.writeFileSync(engineerConfigPath, JSON.stringify(user, null, 2), "utf8"); } catch (err) { console.warn("[iFuel] no se pudo guardar micName:", err.message); return false; }
  console.log(`[iFuel] micrófono del ingeniero: ${name || "predeterminado"}`);
  pushEngineerConfig();
  refreshMenu();
  return true;
}
ipcMain.handle("tutorial:set-mic", (event, name) => {
  if (!tutorialWindow || tutorialWindow.isDestroyed() || event.sender !== tutorialWindow.webContents) throw new Error("IPC rechazado: origen no permitido");
  return setMicName(name);
});
ipcMain.handle("tutorial:action", (event, action) => {
  if (!tutorialWindow || tutorialWindow.isDestroyed() || event.sender !== tutorialWindow.webContents) throw new Error("IPC rechazado: origen no permitido");
  if (action === "enable") setEngineerEnabled(true);
  else if (action === "assign") assignPttButton();
  else if (action === "voice") { if (!overlayState.engineerEnabled) setEngineerEnabled(true); setEngineerVoice(true); }
  else if (action === "diag") openJoyDiag();
  else if (action === "close") tutorialWindow.close();
});
// ---- Voz: el proceso principal prepara el modelo (descarga una vez); el renderer carga Vosk ----
let voiceStatus = { state: "idle" };
let voiceModel = null;
function sendVoiceStatus(st) {
  voiceStatus = st;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("voice:status", st);
}
function getVoiceModel() {
  const cfg = readEngineerConfig();
  if (!voiceModel || voiceModel.url !== cfg.modelUrl) {
    voiceModel = { url: cfg.modelUrl, mgr: createVoiceModelManager({ dir: path.join(app.getPath("userData"), "voice"), url: cfg.modelUrl, onStatus: sendVoiceStatus }) };
  }
  return voiceModel.mgr;
}
handleTrusted("voice:get-status", () => voiceStatus);
handleTrusted("voice:ensure-model", async () => {
  if (!overlayState.engineerVoice) throw new Error("La voz del ingeniero está desactivada");
  const mgr = getVoiceModel();
  await mgr.ensure();
  return new Uint8Array(mgr.read());
});

// Estado de la ventana de asignación: waiting | done | timeout | error
let assignUi = null;
let assignWindow = null;
const ASSIGN_MS = 15000;
function onJoystickButton(e) {
  if (pttAssign) { pttAssign.onButton(e); return; }
  // tras asignar, la ventana deja comprobar el botón: se marca "pulsado" mientras se mantiene
  if (assignUi?.phase === "done" && bindingMatches([assignUi.binding], e.dev, e.button)) assignUi.held = e.type === "down";
  if (!overlayState.engineerEnabled) return;
  if (!bindingMatches(readEngineerConfig().pttBindings, e.dev, e.button)) return;
  engineerLive.held = e.type === "down";
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("engineer:ptt", { state: e.type });
}
if (process.env.IFUEL_TEST_HOOKS) globalThis.__ifuelTest = { feedButton: onJoystickButton }; // solo tests
const joystick = createJoystickService({ onButton: onJoystickButton });
let pttStarted = false;
function startPtt() {
  if (pttStarted) return; // SDL solo se carga si se usa el ingeniero (módulo nativo: no se toca si nadie lo activa)
  pttStarted = true;
  // tests: SDL real mantiene vivo el proceso ("fake" = mandos disponibles sin SDL, se alimentan con __ifuelTest.feedButton)
  if (process.env.IFUEL_NO_JOYSTICK) { joystickStatus = process.env.IFUEL_NO_JOYSTICK === "fake" ? { ok: true } : { ok: false, reason: "desactivado" }; return; }
  joystickStatus = joystick.start();
  if (!joystickStatus.ok) console.warn("[iFuel] mandos no disponibles:", joystickStatus.reason);
}
function openAssignWindow() {
  if (assignWindow && !assignWindow.isDestroyed()) { assignWindow.focus(); return; }
  assignWindow = new BrowserWindow({
    width: 440, height: 400, title: "iFuel · Asignar botón de hablar", autoHideMenuBar: true, backgroundColor: "#0b0f14", alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, "joyAssignPreload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  assignWindow.setMenu(null);
  hardenWebContents(assignWindow);
  assignWindow.on("closed", () => { assignWindow = null; if (pttAssign) pttAssign.cancel(); });
  assignWindow.loadFile(path.join(__dirname, "joyAssign.html"));
}
function assignPttButton() {
  startPtt();
  if (pttAssign) pttAssign.cancel();
  openAssignWindow();
  if (!joystickStatus.ok) { assignUi = { phase: "error", reason: joystickStatus.reason }; return; }
  assignUi = { phase: "waiting", deadline: Date.now() + ASSIGN_MS };
  pttAssign = createAssignSession(ASSIGN_MS, (b) => {
    pttAssign = null;
    if (!b) { assignUi = { phase: "timeout" }; return; }
    const before = readEngineerConfig().pttBindings;
    writePttBindings(normalizeBindings([...before, b]));
    assignUi = { phase: "done", binding: b, held: false, already: before.some((x) => x.guid === b.guid && x.button === b.button) };
  });
}
handleTrusted_assign();
function handleTrusted_assign() {
  const fromAssignWindow = (event) => {
    if (!assignWindow || assignWindow.isDestroyed() || event.sender !== assignWindow.webContents) throw new Error("IPC rechazado: origen no permitido");
  };
  ipcMain.handle("joyassign:get", (event) => {
    fromAssignWindow(event);
    const u = assignUi ?? { phase: "error", reason: "sin iniciar" };
    return { ...u, secondsLeft: u.phase === "waiting" ? Math.max(0, Math.ceil((u.deadline - Date.now()) / 1000)) : 0 };
  });
  ipcMain.handle("joyassign:action", (event, action) => {
    fromAssignWindow(event);
    if (action === "retry") assignPttButton();
    else if (action === "close" && !assignWindow.isDestroyed()) assignWindow.close();
    else if (action === "diag") openJoyDiag();
  });
}
let joyDiagWindow = null;
function openJoyDiag() {
  startPtt();
  if (joyDiagWindow && !joyDiagWindow.isDestroyed()) { joyDiagWindow.focus(); return; }
  joyDiagWindow = new BrowserWindow({
    width: 420, height: 540, title: "iFuel · Botones del volante", autoHideMenuBar: true, backgroundColor: "#0b0f14",
    webPreferences: { preload: path.join(__dirname, "joyDiagPreload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  joyDiagWindow.setMenu(null);
  hardenWebContents(joyDiagWindow);
  joyDiagWindow.loadFile(path.join(__dirname, "joyDiag.html"));
}
// La ventana de diagnóstico es otra página file:// (no es la de la app): se comprueba que el emisor es esa ventana
ipcMain.handle("joydiag:get", (event) => {
  if (!joyDiagWindow || joyDiagWindow.isDestroyed() || event.sender !== joyDiagWindow.webContents) throw new Error("IPC rechazado: origen no permitido");
  return { status: joystickStatus, devices: joystick.devices() };
});

// Las órdenes de boxes solo entran por IPC desde la propia app (el WebSocket también lo usan páginas OBS)
// Historial por circuito y coche (lo escribe el servidor de telemetría en userData): el planificador lo usa sin iRacing
handleTrusted("history:list", () => {
  try { return JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "trackHistory.json"), "utf8")) ?? {}; } catch { return {}; }
});
handleTrusted("engineer:pit-command", (_e, cmd) => telemetryHandle?.pitCommand?.(cmd) ?? { ok: false, reason: "sin-servidor" });

let overlayState = loadOverlayState() || { ...DEFAULT_OVERLAY_STATE };

async function startTelemetryServerInElectron() {
  if (telemetryServerRunning) return;
  try {
    const baseDir = isDev
      ? path.join(__dirname, "..")                  // proyecto local
      : path.join(__dirname, "..", "..");           // resources/ en la app instalada

    const serverPath = path.join(
      baseDir,
      "iFuel-telemetry-node",
      "telemetry-server.mjs",
    );

    const serverUrl = pathToFileURL(serverPath).href;
    telemetryModule = await import(serverUrl);

    if (typeof telemetryModule.startTelemetryServer === "function") {
      telemetryHandle = await telemetryModule.startTelemetryServer({
        host: "127.0.0.1",
        port: 7071,
        dataDir: app.getPath("userData"), // donde se guarda classColorMap.json
        dev: isDev, // en producción no se admite el origen de Vite
        staticDir: path.join(__dirname, "../dist"), // N3: widgets como fuente de navegador de OBS
      });
      telemetryServerRunning = true;
      console.log("[iFuel] Telemetry server arrancado en 127.0.0.1:7071");
    } else {
      console.error(
        "startTelemetryServer no encontrado en telemetry-server.mjs",
      );
    }
  } catch (err) {
    console.error(
      "Error arrancando telemetry-server dentro de Electron:",
      err,
    );
    telemetryServerRunning = false;
  }
}

async function stopTelemetryServerInElectron() {
  const handle = telemetryHandle;
  telemetryHandle = null;
  telemetryServerRunning = false;
  recordingFile = null;
  if (handle && typeof handle.stop === "function") {
    try {
      await handle.stop();
    } catch (err) {
      console.error("Error parando telemetry-server:", err);
    }
  }
}

// Monitores reales de la ventana del overlay (síncrono: los widgets se colocan al cargar la página).
let lastScreensSig = null;
function screensSig() { return JSON.stringify(overlayWindow.screenRects(screen, overlayState)); }
ipcMain.on("overlay:get-screens", (event) => {
  if (!isTrustedSender(event)) { event.returnValue = []; return; }
  lastScreensSig = screensSig();
  event.returnValue = overlayWindow.screenRects(screen, overlayState);
});
/** Si cambió la disposición de monitores del overlay, recarga la página para recolocar los widgets dentro de ellos. */
function reloadIfScreensChanged() {
  if (!mainWindow || mainWindow.isDestroyed() || !windowIsOverlay) return;
  const sig = screensSig();
  if (lastScreensSig !== null && sig !== lastScreensSig) { lastScreensSig = sig; mainWindow.webContents.reload(); }
}

// (opcional/futuro) IPC seguro para leer/actualizar estado desde el renderer
// Overlay bloqueado = click-through; el renderer avisa cuando el ratón está sobre un botón para dejarlo pulsar.
onTrusted("overlay:mouse-capture", (event, capture) => {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return;
  if (!windowIsOverlay || !overlayState.widgetsLocked) return;
  mainWindow.setIgnoreMouseEvents(!capture, { forward: true });
});

// --- Análisis de vueltas desde .ibt (telemetría a disco de iRacing)
const ibtAllowed = new Set(); // rutas elegidas con el diálogo; las de la carpeta de iRacing se validan por carpeta
const ibtDir = () => path.join(app.getPath("documents"), "iRacing", "telemetry");
const isIbtAllowed = (p) => {
  if (typeof p !== "string" || !/\.ibt$/i.test(p)) return false;
  const resolved = path.resolve(p);
  return ibtAllowed.has(resolved) || path.dirname(resolved) === path.resolve(ibtDir());
};

handleTrusted("ibt:list", () => {
  const dir = ibtDir();
  try {
    const files = fs.readdirSync(dir)
      .filter((n) => /\.ibt$/i.test(n))
      .map((n) => {
        const full = path.join(dir, n);
        const st = fs.statSync(full);
        return { path: full, name: n, size: st.size, mtimeMs: st.mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, 40);
    return { dir, exists: true, files };
  } catch {
    return { dir, exists: false, files: [] };
  }
});

handleTrusted("ibt:pick", async (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    title: "Abrir telemetría .ibt",
    defaultPath: fs.existsSync(ibtDir()) ? ibtDir() : app.getPath("documents"),
    filters: [{ name: "Telemetría iRacing", extensions: ["ibt"] }],
    properties: ["openFile"],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  const p = path.resolve(res.filePaths[0]);
  ibtAllowed.add(p);
  return { path: p, name: path.basename(p) };
});

// Hilo aparte con límites: un .ibt dañado o enorme no puede colgar ni agotar la memoria de la app
function runIbtWorker(data) {
  const baseDir = isDev ? path.join(__dirname, "..") : path.join(__dirname, "..", "..");
  const workerPath = path.join(baseDir, "iFuel-telemetry-node", "ibt", "ibtWorker.mjs");
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    try {
      const w = new Worker(workerPath, { workerData: data, resourceLimits: { maxOldGenerationSizeMb: 1536 } });
      const timer = setTimeout(() => {
        finish({ ok: false, error: "El análisis tardó demasiado y se canceló" });
        w.terminate();
      }, 10 * 60 * 1000);
      w.once("exit", () => clearTimeout(timer));
      w.once("message", (m) => finish(m));
      w.once("error", (e) => finish({ ok: false, error: String(e?.message ?? e) }));
      w.once("exit", (code) => finish({ ok: false, error: `El análisis terminó sin resultado (código ${code})` }));
    } catch (e) {
      finish({ ok: false, error: String(e?.message ?? e) });
    }
  });
}

handleTrusted("ibt:analyze", (event, filePath, otherPath) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return { ok: false, error: "Origen no válido" };
  if (!isIbtAllowed(filePath)) return { ok: false, error: "Archivo no permitido" };
  if (otherPath != null && !isIbtAllowed(otherPath)) return { ok: false, error: "Archivo de comparación no permitido" };
  return runIbtWorker({ path: path.resolve(filePath), otherPath: otherPath != null ? path.resolve(otherPath) : null });
});

// Planificador de equipo: elegir varios .ibt (de los pilotos del equipo) y sacar de cada uno su ficha de ritmo y consumo
handleTrusted("ibt:pick-many", async (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return [];
  const res = await dialog.showOpenDialog(mainWindow, {
    title: "Telemetría .ibt de los pilotos",
    defaultPath: fs.existsSync(ibtDir()) ? ibtDir() : app.getPath("documents"),
    filters: [{ name: "Telemetría iRacing", extensions: ["ibt"] }],
    properties: ["openFile", "multiSelections"],
  });
  if (res.canceled) return [];
  return res.filePaths.slice(0, 12).map((f) => { const p = path.resolve(f); ibtAllowed.add(p); return { path: p, name: path.basename(p) }; });
});

handleTrusted("ibt:profile", (event, filePath) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return { ok: false, error: "Origen no válido" };
  if (!isIbtAllowed(filePath)) return { ok: false, error: "Archivo no permitido" };
  return runIbtWorker({ mode: "profile", path: path.resolve(filePath) });
});

// ---- Paleta propia del replay: replay-colores.json en la carpeta de datos (editable) ----
const replayColorsPath = path.join(app.getPath("userData"), "replay-colores.json");
let replayColorsWatched = false;
const REPLAY_COLORS_DEFAULT = { fondo: "#0b0f19", acento: "#ec4899", acento2: "#38bdf8" };
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
function readReplayColors() {
  try {
    if (!fs.existsSync(replayColorsPath)) {
      fs.writeFileSync(replayColorsPath, JSON.stringify(REPLAY_COLORS_DEFAULT, null, 2), "utf8");
      return { ...REPLAY_COLORS_DEFAULT };
    }
    const parsed = JSON.parse(fs.readFileSync(replayColorsPath, "utf8"));
    const out = { ...REPLAY_COLORS_DEFAULT };
    for (const k of Object.keys(out)) if (typeof parsed?.[k] === "string" && HEX_RE.test(parsed[k])) out[k] = parsed[k];
    return out;
  } catch {
    return { ...REPLAY_COLORS_DEFAULT };
  }
}
function fullOverlayState() {
  return { ...overlayState, overlayActive: windowIsOverlay, displayCount: screen.getAllDisplays().length, replayCustom: readReplayColors() };
}

handleTrusted("overlay:get-state", () => {
  return fullOverlayState();
});

handleTrusted("overlay:update-partial", (_event, partial) => {
  if (typeof partial !== "object" || partial === null) {
    throw new Error("Invalid overlay update");
  }

const allowedKeys = new Set([
  "engineerAlerts",
  "fuelVisible",
  "standingBattleVisible",
  "yellowVisible",
  "pitClearAirVisible",
  "rejoinVisible",
  "engineerBadgeVisible",
  "engineerWaveVisible",
  "engineerVoice",
  "engineerEnabled",
  "standingsVisible",
  "standingsIrDelta",
  "driverVisible",
  "weatherVisible",
  "carVisible",
  "dashVisible",
  "showAllWidgets",
  "hideOutOfCar",
  "overlayAllDisplays",
  "quickPanelVisible",
  "widgetsLocked",
  "fuelSettingsVisible",
  "fuelScale",
  "relativeScale",
  "pitClearScale",
  "rejoinScale",
  "engineerBadgeScale",
  "engineerWaveScale",
  "yellowScale",
  "standingsScale",
  "driverScale",
  "weatherScale",
  "carScale",
  "dashScale",
  "layoutMode",
  "replayVisible",
  "replayDesign",
  "replayPalette",
  "replayGapMode",
  "replayGuides",
  "replayPhaseS",
  "overlayMode",
  "overlayDisplayId",
  "fuelDetail",
  "spotterEnabled",
  "spotterTones",
  "spotterVoice",
  "spotterAlerts",
  "spotterVolume",
  "spotterMuted",
  "spotterVoiceName",
]);



  // Se valida una copia: antes se modificaba el estado y, si la validación fallaba,
  // el valor inválido se quedaba en memoria.
  const next = { ...overlayState };
  for (const key of Object.keys(partial)) {
    if (!allowedKeys.has(key)) continue;
    next[key] = partial[key];
  }

  if (!validateOverlayState(next)) {
    throw new Error("Invalid overlay state after update");
  }
  overlayState = next;

  saveOverlayState();
  sendOverlayState();
  if (partial.engineerEnabled === true) maybeShowEngineerTutorial();
  return overlayState;
});

// Ajusta la ventana al estado actual (overlay <-> ventana normal, monitor, click-through)
// Devuelve true si tuvo que recrear la ventana.
function syncWindowMode() {
  if (!mainWindow) return false;
  const wantOverlay = overlayWindow.shouldUseOverlay(overlayState, { forceWindowed });
  if (wantOverlay !== windowIsOverlay) {
    recreateMainWindow();
    return true;
  }
  if (windowIsOverlay) {
    overlayWindow.applyOverlayBehavior(mainWindow, {
      locked: overlayState.widgetsLocked,
      bounds: overlayWindow.overlayBounds(screen, overlayState),
    });
  } else {
    applyWindowGeometryForLayout();
  }
  return false;
}

function sendOverlayState() {
  if (replayWindow && !replayWindow.isDestroyed()) {
    replayWindow.webContents.send("overlay-state-changed", fullOverlayState());
  }
  if (!mainWindow) return;
  if (syncWindowMode()) return; // la ventana nueva envía el estado al terminar de cargar
  mainWindow.webContents.send("overlay-state-changed", fullOverlayState());
  reloadIfScreensChanged(); // p. ej. al activar "triple pantalla" desde el panel iF
  refreshTray();
}

const SCALE_OPTIONS = [0.75, 1, 1.25, 1.5];

// Submenú de tamaño (75–150 %) para una de las claves *Scale del estado del overlay
function scaleMenu(label, key) {
  return {
    label,
    submenu: SCALE_OPTIONS.map((value) => ({
      label: `${Math.round(value * 100)}%`,
      type: "radio",
      checked: overlayState[key] === value,
      click: () => {
        overlayState[key] = value;
        saveOverlayState();
        sendOverlayState();
      },
    })),
  };
}

function buildLegacyMenuTemplate() {
  const primaryDisplay = screen.getPrimaryDisplay();
  return [
    {
      label: "Disposición",
      submenu: [
        {
          label: "Libre",
          type: "radio",
          checked: overlayState.layoutMode === "free",
          click: () => {
            overlayState.layoutMode = "free";
            setReplayVisible(false); // guarda, oculta la ventana de replay y envía el estado
          },
        },
        {
          label: "PitBoard",
          type: "radio",
          checked: overlayState.layoutMode === "pitboard",
          click: () => {
            overlayState.layoutMode = "pitboard";
            overlayState.widgetsLocked = true;
            setReplayVisible(false);
          },
        },
        {
          label: "Replay / Retransmisión",
          type: "radio",
          checked: overlayState.layoutMode === "replay",
          click: () => {
            overlayState.layoutMode = "replay";
            setReplayVisible(true);       // abre/enseña la ventana
          },
        },
      ],
    },
    {
      label: "Overlay",
      submenu: [
        {
          label: "Show Fuel",
          type: "checkbox",
          checked: overlayState.fuelVisible,
          click: (item) => {
            overlayState.fuelVisible = item.checked;
            saveOverlayState();
            sendOverlayState();
          },
        },
        {
          label: "Show Relative / Standing",
          type: "checkbox",
          checked: overlayState.standingBattleVisible,
          click: (item) => {
            overlayState.standingBattleVisible = item.checked;
            saveOverlayState();
            sendOverlayState();
          },
        },
        {
          label: "Show Standings",
          type: "checkbox",
          checked: overlayState.standingsVisible,
          click: (item) => {
            overlayState.standingsVisible = item.checked;
            saveOverlayState();
            sendOverlayState();
          },
        },
        {
          label: "Show Driver (pos / incidents / laps)",
          type: "checkbox",
          checked: overlayState.driverVisible,
          click: (item) => {
            overlayState.driverVisible = item.checked;
            saveOverlayState();
            sendOverlayState();
          },
        },
        {
          label: "Show Weather",
          type: "checkbox",
          checked: overlayState.weatherVisible,
          click: (item) => {
            overlayState.weatherVisible = item.checked;
            saveOverlayState();
            sendOverlayState();
          },
        },
        {
          label: "Show Tyres / car settings",
          type: "checkbox",
          checked: overlayState.carVisible,
          click: (item) => {
            overlayState.carVisible = item.checked;
            saveOverlayState();
            sendOverlayState();
          },
        },
        {
          label: "Show Steering-wheel dashboard",
          type: "checkbox",
          checked: overlayState.dashVisible,
          click: (item) => {
            overlayState.dashVisible = item.checked;
            saveOverlayState();
            sendOverlayState();
          },
        },
        {
          label: "Show Yellow Flag",
          type: "checkbox",
          checked: overlayState.yellowVisible,
          click: (item) => {
            overlayState.yellowVisible = item.checked;
            saveOverlayState();
            sendOverlayState();
          },
        },
        {
          label: "Show Pit Clear Air (beta)",
          type: "checkbox",
          checked: overlayState.pitClearAirVisible,
          click: (item) => {
            overlayState.pitClearAirVisible = item.checked;
            saveOverlayState();
            sendOverlayState();
          },
        },
        { type: "separator" },
        {
          label: "Overlay sobre el simulador (transparente, siempre visible)",
          type: "checkbox",
          checked: overlayState.overlayMode,
          click: () => toggleOverlayMode(),
        },
        {
          label: "Pantalla del overlay",
          submenu: screen.getAllDisplays().map((d, i) => ({
            label: `Pantalla ${i + 1} (${d.bounds.width}x${d.bounds.height})${d.id === primaryDisplay.id ? " - principal" : ""}`,
            type: "radio",
            checked: (overlayState.overlayDisplayId ?? primaryDisplay.id) === d.id,
            click: () => {
              overlayState.overlayDisplayId = d.id;
              overlayState.overlayDisplayBounds = { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height };
              saveOverlayState();
              sendOverlayState();
              reloadIfScreensChanged();
            },
          })).concat(screen.getAllDisplays().length > 1 ? [
            { type: "separator" },
            {
              label: "Usar todas las pantallas a la vez (triple pantalla)",
              type: "checkbox",
              checked: !!overlayState.overlayAllDisplays,
              click: (item) => { overlayState.overlayAllDisplays = item.checked; saveOverlayState(); sendOverlayState(); reloadIfScreensChanged(); },
            },
          ] : []),
        },
        {
          label: "Restablecer posiciones de los widgets",
          click: () => {
            // Borra las posiciones guardadas y recarga: los widgets vuelven a su sitio por defecto
            if (!mainWindow) return;
            mainWindow.webContents
              .executeJavaScript(
                "Object.keys(localStorage).filter(k => k.startsWith('ifuel-pos-') && k !== 'ifuel-pos-version').forEach(k => localStorage.removeItem(k)); location.reload();",
              )
              .catch((err) => console.warn("[iFuel] No se pudieron reiniciar las posiciones:", err));
          },
        },
        {
          label: "Bloquear widgets (clics atraviesan)  Ctrl+Shift+L",
          type: "checkbox",
          checked: overlayState.widgetsLocked,
          click: (item) => {
            if (overlayState.layoutMode === "pitboard") {
              overlayState.widgetsLocked = true;
              item.checked = true;
            } else {
              overlayState.widgetsLocked = item.checked;
            }
            saveOverlayState();
            sendOverlayState();
          },
        },

        { type: "separator" },

        // Escala Relative / Standing
        scaleMenu("Standing / Relative size", "relativeScale"),

        // Escala Fuel
        scaleMenu("Fuel size", "fuelScale"),
        {
          label: "Fuel detail",
          submenu: [
            ["compact", "Compact (key data)"],
            ["full", "Full (all data)"],
          ].map(([mode, label]) => ({
            label,
            type: "radio",
            checked: overlayState.fuelDetail === mode,
            click: () => {
              overlayState.fuelDetail = mode;
              saveOverlayState();
              sendOverlayState();
            },
          })),
        },

        // Escala Yellow
        scaleMenu("Yellow size", "yellowScale"),

        // Escala Standings
        scaleMenu("Standings size", "standingsScale"),

        // Escala Pit Clear
        scaleMenu("Pit Clear size", "pitClearScale"),
        scaleMenu("Driver size", "driverScale"),
        scaleMenu("Weather size", "weatherScale"),
        scaleMenu("Tyres / car size", "carScale"),
        scaleMenu("Dashboard size", "dashScale"),

        { type: "separator" },
        {
          label: "Reload widgets",
          role: "reload",
        },
      ],
    },
    {
      label: "Fuel",
      submenu: [
        {
          label: "Show settings panel",
          type: "checkbox",
          checked: overlayState.fuelSettingsVisible,
          click: (item) => {
            overlayState.fuelSettingsVisible = item.checked;
            saveOverlayState();
            sendOverlayState();
          },
        },
      ],
    },
    {
      label: "OBS: copiar URL de widget",
      submenu: [
        ["fuel", "Combustible"], ["relative", "Relative"], ["standings", "Clasificación"], ["pitclear", "Pit clear air"],
        ["yellow", "Amarilla / escombros"], ["driver", "Piloto"], ["weather", "Meteo"], ["car", "Coche"],
        ["traffic", "Tráfico"], ["pithelper", "Calle de boxes"], ["rejoin", "Rejoin (fuera de pista)"], ["dash", "Dashboard de volante (640x300)"],
      ].map(([id, label]) => ({
        label,
        click: () => {
          clipboard.writeText(`http://127.0.0.1:7071/#/obs/${id}`);
          new Notification({ title: "iFuel", body: `URL copiada: /#/obs/${id}. En OBS: Fuentes > + > Navegador > pega la URL y fija el tamaño.` }).show();
        },
      })),
    },
    {
      label: "Ingeniero",
      submenu: [
        {
          label: "Activar ingeniero (atajos y botón de hablar)",
          type: "checkbox",
          checked: !!overlayState.engineerEnabled,
          click: (item) => {
            setEngineerEnabled(item.checked);
            if (item.checked) maybeShowEngineerTutorial();
          },
        },
        {
          label: "Voz del ingeniero (micrófono, mantén el botón y habla)",
          type: "checkbox",
          checked: !!overlayState.engineerVoice,
          click: (item) => {
            setEngineerVoice(item.checked);
            if (item.checked) notify("iFuel: ingeniero", "Voz activada. La primera vez se descarga el modelo de voz en español (unos 40 MB).");
          },
        },
        {
          label: "Avisos automáticos del ingeniero",
          submenu: [
            ["fuelLaps", "Gasolina para pocas vueltas (4 y 2)"],
            ["incidents", "Incidentes (cuando suben)"],
            ["milestones", "Hitos de carrera (mitad, 10 y 5 vueltas, 10 y 5 minutos)"],
            ["position", "Cambios de posición"],
          ].map(([id, label]) => ({
            label,
            type: "checkbox",
            checked: (overlayState.engineerAlerts ?? []).includes(id),
            click: (item) => {
              const set = new Set(overlayState.engineerAlerts ?? []);
              if (item.checked) set.add(id); else set.delete(id);
              overlayState.engineerAlerts = [...set];
              saveOverlayState();
              sendOverlayState();
            },
          })),
        },
        {
          label: "Micrófono del ingeniero",
          submenu: engineerLive.mics.length
            ? [
                { label: "Predeterminado de Windows", type: "radio", checked: !readEngineerConfig().micName, click: () => setMicName("") },
                ...engineerLive.mics.map((m) => ({ label: m, type: "radio", checked: readEngineerConfig().micName === m, click: () => setMicName(m) })),
              ]
            : [{ label: "(activa la voz para ver tus micrófonos)", enabled: false }],
        },
        {
          label: "Tutorial del ingeniero…",
          click: () => openEngineerTutorial(),
        },
        {
          label: "Asignar botón de hablar (pulsa un botón del volante)",
          click: () => assignPttButton(),
        },
        {
          label: "Quitar botones de hablar asignados",
          click: () => { writePttBindings([]); notify("iFuel: ingeniero", "Botones de hablar eliminados."); },
        },
        {
          label: "Ver botones del volante",
          click: () => openJoyDiag(),
        },
        {
          label: "Editar atajos y frases (abre ingeniero.json)",
          click: () => {
            readEngineerConfig(); // crea el archivo si no existe
            shell.openPath(engineerConfigPath);
          },
        },
      ],
    },
    {
      label: "Spotter",
      submenu: [
        ...[
          ["spotterEnabled", "Activar spotter de audio"],
          ["spotterTones", "Tonos laterales (pitido estéreo)"],
          ["spotterVoice", "Voz lateral (Izquierda / Derecha / Libre)"],
          ["spotterAlerts", "Avisos de voz (clase rápida, amarilla/escombros, combustible, box)"],
        ].map(([key, label]) => ({
          label,
          type: "checkbox",
          checked: overlayState[key],
          click: (item) => {
            overlayState[key] = item.checked;
            saveOverlayState();
            sendOverlayState();
          },
        })),
        {
          label: "Avisos de voz a decir",
          submenu: [
            ["clear", "Libre (lateral despejado)"],
            ["fastClass", "Clase rápida detrás"],
            ["yellow", "Amarilla / escombros / coche parado"],
            ["fuel", "Combustible crítico"],
            ["window", "Ventana de parada abierta"],
            ["box", "Box esta vuelta"],
            ["lastLap", "Última vuelta"],
            ["checkered", "Bandera a cuadros"],
            ["rain", "Lluvia (empieza / para / riesgo)"],
            ["rejoin", "Rejoin (fuera de pista: no entres / espera / entra)"],
          ].map(([id, label]) => ({
            label,
            type: "checkbox",
            checked: !overlayState.spotterMuted.includes(id),
            click: (item) => {
              const set = new Set(overlayState.spotterMuted);
              if (item.checked) set.delete(id); else set.add(id);
              overlayState.spotterMuted = [...set];
              saveOverlayState();
              sendOverlayState();
            },
          })),
        },
        {
          label: "Editar frases (abre spotter-frases.json)",
          click: () => {
            readSpotterPhrases(); // crea el archivo si no existe
            shell.openPath(spotterPhrasesPath);
          },
        },
        {
          label: "Voz",
          submenu: [
            ["claude", "Claude (natural, latinoamericana)"],
            ["dave", "Dave (natural, España)"],
            ["system", "Voz del sistema de Windows"],
          ].map(([id, label]) => ({
            label,
            type: "radio",
            checked: overlayState.spotterVoiceName === id,
            click: () => {
              overlayState.spotterVoiceName = id;
              saveOverlayState();
              sendOverlayState();
            },
          })),
        },
        { type: "separator" },
        {
          label: "Volumen",
          submenu: [0.3, 0.5, 0.8, 1].map((v) => ({
            label: `${Math.round(v * 100)}%`,
            type: "radio",
            checked: Math.abs(overlayState.spotterVolume - v) < 0.01,
            click: () => {
              overlayState.spotterVolume = v;
              saveOverlayState();
              sendOverlayState();
            },
          })),
        },
        {
          label: "Probar sonido",
          click: () => {
            overlayState.spotterTestNonce = (overlayState.spotterTestNonce || 0) + 1;
            sendOverlayState();
          },
        },
      ],
    },
    {
      label: "Server",
      submenu: [
        {
          label: "Reiniciar servidor de telemetría",
          click: async () => {
            await stopTelemetryServerInElectron();
            await startTelemetryServerInElectron();
          },
        },
      ],
    },
    {
      label: "Diagnostics",
      submenu: [
        recordingFile
          ? { label: "Detener grabación de la sesión", click: () => stopRecording() }
          : { label: "Iniciar grabación de la sesión", click: () => startRecording() },
        { label: "Guardar snapshot del SDK", click: () => saveSnapshot() },
        { type: "separator" },
        {
          label: "Abrir carpeta de datos (logs, grabaciones)",
          click: () => shell.openPath(app.getPath("userData")),
        },
      ],
    },
    ...(isBetaBuild
      ? [
          {
            label: "Prueba BETA",
            submenu: [
              { label: "Abrir guía de la prueba", click: () => openTestGuide() },
              { label: "Generar informe ahora (zip)", click: () => generateBetaReport({ reveal: true }) },
              { label: "Abrir carpeta de informes", click: () => shell.openPath(betaReportsDir()) },
              { label: "Borrar informes…", click: () => deleteReportsDialog() },
            ],
          },
        ]
      : [
          {
            label: "Informes de sesión",
            submenu: [
              {
                label: "Generar informes de sesión (se aplica al reiniciar)",
                type: "checkbox",
                checked: reportSettings.enabled,
                click: (item) => { reportSettings.enabled = !!item.checked; saveReportSettings(); },
              },
              { label: "Generar informe ahora (zip)", enabled: reportsActive, click: () => generateBetaReport({ reveal: true }) },
              { label: "Abrir carpeta de informes", click: () => { fs.mkdirSync(betaReportsDir(), { recursive: true }); shell.openPath(betaReportsDir()); } },
              { label: "Borrar informes…", click: () => deleteReportsDialog() },
            ],
          },
        ]),
  ];
}

// Menú principal reorganizado: lo de uso frecuente primero (widgets), luego pantalla, spotter, OBS y avanzado.
// ── Actualizaciones (nivel 1: solo avisa y abre la página del release; no descarga ni instala nada) ──
const updateCheck = require("./updateCheck.cjs");
const updateSettingsPath = path.join(app.getPath("userData"), "update-settings.json");
const updateSettings = { auto: true, betas: true, lastNotified: "" };
let availableUpdate = null;
// Actualización automática (solo versión instalada con el instalador): descarga y se instala al cerrar
const selfUpdate = require("./selfUpdate.cjs");
const installedBuild = app.isPackaged && selfUpdate.isInstalledBuild({ productName: "iFuel" });
let selfUpdater = null;
let selfState = { phase: "idle" };
let manualPending = false;
let updateTimer = null;
let updateFirstTimer = null;

try {
  const raw = JSON.parse(fs.readFileSync(updateSettingsPath, "utf8"));
  if (typeof raw.auto === "boolean") updateSettings.auto = raw.auto;
  if (typeof raw.betas === "boolean") updateSettings.betas = raw.betas;
  if (typeof raw.lastNotified === "string") updateSettings.lastNotified = raw.lastNotified.slice(0, 64);
} catch { /* primera vez o archivo ilegible: valores por defecto */ }

function saveUpdateSettings() {
  try { fs.writeFileSync(updateSettingsPath, JSON.stringify(updateSettings, null, 2)); } catch { /* best-effort */ }
}

function openUpdatePage() {
  // la URL se reconstruye desde el tag validado, nunca viene tal cual de la respuesta
  if (availableUpdate) shell.openExternal(updateCheck.releaseUrl(availableUpdate.tag)).catch(() => {});
}

function onSelfUpdateState(st) {
  selfState = st;
  if (st.phase === "available") availableUpdate = { tag: `v${st.version}`, version: st.version, prerelease: false, notes: "" };
  if (st.phase === "ready") availableUpdate = { tag: `v${st.version}`, version: st.version, prerelease: false, notes: "", ready: true };
  createMenu();
  refreshTray();
  const manual = manualPending;
  if (st.phase === "none") {
    if (manual) dialog.showMessageBox({ type: "info", title: "iFuel", buttons: ["Cerrar"], message: "Tienes la última versión.", detail: `Versión instalada: v${app.getVersion()}` }).catch(() => {});
    manualPending = false;
  } else if (st.phase === "available") {
    if (manual) dialog.showMessageBox({ type: "info", title: "iFuel", buttons: ["Cerrar"], message: `Hay una versión nueva: v${st.version}`, detail: "Se está descargando en segundo plano. Cuando termine te avisaré; se instala al cerrar iFuel." }).catch(() => {});
  } else if (st.phase === "ready") {
    manualPending = false;
    if (manual) {
      dialog.showMessageBox({
        type: "info", title: "iFuel", buttons: ["Reiniciar e instalar ahora", "Instalar al cerrar iFuel"], defaultId: 1, cancelId: 1,
        message: `La versión v${st.version} está lista`,
        detail: "No lo hagas en mitad de una carrera: si eliges instalar al cerrar, se actualizará solo la próxima vez que cierres iFuel.",
      }).then((r) => { if (r.response === 0) selfUpdater?.installNow(); }).catch(() => {});
    } else if (Notification.isSupported()) {
      const n = new Notification({ title: "iFuel: actualización lista", body: `La v${st.version} se instalará al cerrar iFuel. Haz clic para reiniciar e instalar ahora.` });
      n.on("click", () => selfUpdater?.installNow());
      n.show();
    }
  } else if (st.phase === "error") {
    // Si la descarga automática falla, se recurre al aviso con enlace (nivel 1)
    const wasManual = manualPending;
    manualPending = false;
    runLinkUpdateCheck({ manual: wasManual });
  }
}

async function runUpdateCheck({ manual }) {
  if (installedBuild) {
    if (!selfUpdater) {
      try {
        selfUpdater = selfUpdate.createSelfUpdater({ autoUpdater: require("electron-updater").autoUpdater, onState: onSelfUpdateState, logger: (m) => console.log(m) });
      } catch (err) {
        console.log(`[iFuel] electron-updater no disponible: ${err?.message ?? err}`);
        return runLinkUpdateCheck({ manual });
      }
    }
    manualPending = manual;
    return selfUpdater.check({ betas: updateSettings.betas });
  }
  return runLinkUpdateCheck({ manual });
}

async function runLinkUpdateCheck({ manual }) {
  const res = await updateCheck.checkForUpdate({ currentVersion: app.getVersion(), includePrereleases: updateSettings.betas });
  availableUpdate = res.ok ? res.update : availableUpdate;
  createMenu();
  refreshTray();
  if (res.ok && res.update) {
    const u = res.update;
    if (manual) {
      const r = await dialog.showMessageBox({
        type: "info", title: "iFuel", buttons: ["Abrir página de descarga", "Cerrar"], defaultId: 0, cancelId: 1,
        message: `Hay una versión nueva: v${u.version}${u.prerelease ? " (beta)" : ""}`,
        detail: `Tienes la v${app.getVersion()}.\n\n${u.notes.slice(0, 600)}\n\nSe abrirá la página de descarga en tu navegador; la instalación es manual.`,
      });
      if (r.response === 0) openUpdatePage();
    } else if (updateSettings.lastNotified !== u.tag && Notification.isSupported()) {
      updateSettings.lastNotified = u.tag;
      saveUpdateSettings();
      const n = new Notification({ title: "iFuel: actualización disponible", body: `Versión v${u.version}. Haz clic para abrir la descarga.` });
      n.on("click", () => openUpdatePage());
      n.show();
    }
  } else if (manual) {
    await dialog.showMessageBox({
      type: res.ok ? "info" : "warning", title: "iFuel", buttons: ["Cerrar"],
      message: res.ok ? "Tienes la última versión." : "No se pudo comprobar las actualizaciones.",
      detail: res.ok ? `Versión instalada: v${app.getVersion()}` : String(res.error),
    });
  }
}

function scheduleUpdateChecks() {
  clearTimeout(updateFirstTimer);
  clearInterval(updateTimer);
  if (!updateSettings.auto || isDev) return;
  updateFirstTimer = setTimeout(() => runUpdateCheck({ manual: false }), 10_000);
  updateTimer = setInterval(() => runUpdateCheck({ manual: false }), 6 * 60 * 60 * 1000);
}

function buildMenuTemplate() {
  const old = buildLegacyMenuTemplate();
  const find = (label) => old.find((i) => i.label === label);
  const save = () => { saveOverlayState(); sendOverlayState(); };
  const show = (label, key) => ({
    label: "Mostrar", type: "checkbox", checked: overlayState[key],
    click: (item) => { overlayState[key] = item.checked; save(); },
  });
  const size = (key) => [
    { type: "separator" },
    { label: "Tamaño", enabled: false },
    ...SCALE_OPTIONS.map((v) => ({
      label: `${Math.round(v * 100)}%`, type: "radio", checked: overlayState[key] === v,
      click: () => { overlayState[key] = v; save(); },
    })),
  ];
  const widget = (label, visKey, scaleKey, extra = []) => ({
    label, submenu: [show(label, visKey), ...extra, ...(scaleKey ? size(scaleKey) : [])],
  });
  const fuelExtra = [
    { type: "separator" },
    { label: "Detalle", enabled: false },
    ...[["compact", "Compacto (datos clave)"], ["full", "Completo (todos los datos)"]].map(([mode, label]) => ({
      label, type: "radio", checked: overlayState.fuelDetail === mode,
      click: () => { overlayState.fuelDetail = mode; save(); },
    })),
    { type: "separator" },
    {
      label: "Panel de ajustes de combustible", type: "checkbox", checked: overlayState.fuelSettingsVisible,
      click: (item) => { overlayState.fuelSettingsVisible = item.checked; save(); },
    },
  ];
  const legacyOverlay = find("Overlay").submenu;
  const pick = (label) => legacyOverlay.find((i) => i.label === label);
  return [
    {
      label: "Widgets",
      submenu: [
        widget("Combustible", "fuelVisible", "fuelScale", fuelExtra),
        widget("Dashboard de volante", "dashVisible", "dashScale"),
        widget("Relative / Standing", "standingBattleVisible", "relativeScale"),
        widget("Clasificación (standings)", "standingsVisible", "standingsScale", [
          { type: "separator" },
          {
            label: "Mostrar ganancia/pérdida de iRating estimada (carrera)", type: "checkbox", checked: overlayState.standingsIrDelta !== false,
            click: (item) => { overlayState.standingsIrDelta = item.checked; save(); },
          },
        ]),
        widget("Piloto (posición / incidentes / vueltas)", "driverVisible", "driverScale"),
        widget("Meteo", "weatherVisible", "weatherScale"),
        widget("Neumáticos / coche", "carVisible", "carScale"),
        widget("Bandera amarilla", "yellowVisible", "yellowScale"),
        widget("Pit Clear Air (beta)", "pitClearAirVisible", "pitClearScale"),
        widget("Rejoin (fuera de pista)", "rejoinVisible", "rejoinScale"),
        widget("Ingeniero (indicador de activo)", "engineerBadgeVisible", "engineerBadgeScale"),
        widget("Ingeniero (onda de audio)", "engineerWaveVisible", "engineerWaveScale"),
      ],
    },
    {
      label: "Pantalla y posición",
      submenu: [
        pick("Pantalla del overlay"),
        find("Disposición"),
        { type: "separator" },
        pick("Overlay sobre el simulador (transparente, siempre visible)"),
        pick("Bloquear widgets (clics atraviesan)  Ctrl+Shift+L"),
        {
          label: "Botón flotante para mostrar/ocultar widgets",
          type: "checkbox", checked: overlayState.quickPanelVisible !== false,
          click: (item) => { overlayState.quickPanelVisible = item.checked; save(); },
        },
        {
          label: "Ocultar widgets fuera del coche (garaje, replay, menús)",
          type: "checkbox", checked: overlayState.hideOutOfCar !== false,
          click: (item) => { overlayState.hideOutOfCar = item.checked; save(); },
        },
        {
          label: "Al desbloquear, mostrar también widgets de evento (pit helper, tráfico)",
          type: "checkbox", checked: overlayState.showAllWidgets,
          click: (item) => { overlayState.showAllWidgets = item.checked; save(); },
        },
        pick("Restablecer posiciones de los widgets"),
      ],
    },
    {
      label: "Replay / retransmisión",
      submenu: [
        { label: "Diseño", enabled: false },
        ...[["tv", "TV moderno (torre lateral)"], ["ribbon", "Cinta inferior"], ["pylon", "Pilón estrecho"]].map(([v, label]) => ({
          label, type: "radio", checked: overlayState.replayDesign === v,
          click: () => { overlayState.replayDesign = v; save(); },
        })),
        { type: "separator" },
        { label: "Paleta de colores", enabled: false },
        ...[["cyan", "Cian y violeta"], ["f1", "Rojo F1"], ["green", "Verde"], ["orange", "Naranja"], ["mono", "Monocromo"], ["custom", "Color propio"]].map(([v, label]) => ({
          label, type: "radio", checked: overlayState.replayPalette === v,
          click: () => { overlayState.replayPalette = v; save(); },
        })),
        {
          label: "Editar color propio (abre replay-colores.json)",
          click: () => {
            readReplayColors(); // crea el archivo si no existe
            shell.openPath(replayColorsPath);
            if (!replayColorsWatched) {
              replayColorsWatched = true;
              fs.watchFile(replayColorsPath, { interval: 1500 }, () => sendOverlayState());
            }
          },
        },
        { type: "separator" },
        { label: "Huecos en la torre", enabled: false },
        ...[["leader", "Hueco al líder"], ["interval", "Intervalo con el de delante"]].map(([v, label]) => ({
          label, type: "radio", checked: overlayState.replayGapMode === v,
          click: () => { overlayState.replayGapMode = v; save(); },
        })),
        { type: "separator" },
        { label: "Cambio de fase (General / categorías)", enabled: false },
        ...[5, 10, 15, 20].map((n) => ({
          label: `${n} s`, type: "radio", checked: overlayState.replayPhaseS === n,
          click: () => { overlayState.replayPhaseS = n; save(); },
        })),
        { type: "separator" },
        {
          label: "Mostrar contorno de los huecos (logo y trazado)", type: "checkbox", checked: overlayState.replayGuides,
          click: (item) => { overlayState.replayGuides = item.checked; save(); },
        },
      ],
    },
    find("Spotter"),
    find("Ingeniero"),
    find("OBS: copiar URL de widget"),
    {
      label: "Avanzado",
      submenu: [
        { label: "Servidor de telemetría", submenu: find("Server").submenu },
        { label: "Diagnóstico", submenu: find("Diagnostics").submenu },
        { type: "separator" },
        { label: "Buscar actualizaciones…", click: () => runUpdateCheck({ manual: true }) },
        {
          label: "Comprobar actualizaciones automáticamente", type: "checkbox", checked: updateSettings.auto,
          click: (item) => { updateSettings.auto = item.checked; saveUpdateSettings(); scheduleUpdateChecks(); },
        },
        {
          label: "Incluir versiones beta", type: "checkbox", checked: updateSettings.betas,
          click: (item) => { updateSettings.betas = item.checked; saveUpdateSettings(); runUpdateCheck({ manual: false }); },
        },
        { type: "separator" },
        { label: "Recargar widgets", role: "reload" },
      ],
    },
    ...(availableUpdate ? [{
      label: availableUpdate.ready ? `⬆ v${availableUpdate.version} lista` : selfState.phase === "downloading" ? `⬆ Descargando v${availableUpdate.version} (${selfState.percent ?? 0} %)` : `⬆ Actualización disponible: v${availableUpdate.version}`,
      submenu: availableUpdate.ready
        ? [{ label: "Reiniciar e instalar ahora", click: () => selfUpdater?.installNow() }, { label: "Se instalará al cerrar iFuel", enabled: false }]
        : installedBuild ? [{ label: "Descargando en segundo plano…", enabled: false }] : [{ label: "Abrir página de descarga", click: () => openUpdatePage() }],
    }] : []),
    ...(find("Prueba BETA") ? [find("Prueba BETA")] : []),
  ];
}

function createMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenuTemplate()));
}

function recreateMainWindow() {
  const old = mainWindow;
  mainWindow = null; // así el 'closed' de la ventana vieja no cuenta como "última ventana cerrada"
  readSpotterPhrases(); // crea spotter-frases.json con los valores por defecto la primera vez
  // un solo vigilante aunque se recree la ventana (antes se acumulaba uno por cambio de layout)
  fs.unwatchFile(spotterPhrasesPath);
  fs.watchFile(spotterPhrasesPath, { interval: 1500 }, () => pushSpotterPhrases());
  fs.unwatchFile(engineerConfigPath);
  fs.watchFile(engineerConfigPath, { interval: 1500 }, () => { registerEngineerShortcuts(); pushEngineerConfig(); });
  createWindow();
  if (old && !old.isDestroyed()) old.destroy();
}

function toggleLock() {
  if (overlayState.layoutMode === "pitboard") return;
  overlayState.widgetsLocked = !overlayState.widgetsLocked;
  saveOverlayState();
  sendOverlayState();
}

function toggleOverlayMode() {
  overlayState.overlayMode = !overlayState.overlayMode;
  saveOverlayState();
  sendOverlayState();
}

// En overlay no se usa hide()/show(): en Windows una ventana transparente que se oculta y se vuelve a mostrar puede quedar
// sin pintar (había que cambiar de layout para recuperarla). Se oculta con opacidad 0 y sin capturar el ratón.
let overlayHidden = false;
function toggleVisible() {
  if (!mainWindow) return;
  if (windowIsOverlay) {
    overlayHidden = !overlayHidden;
    if (overlayHidden) {
      mainWindow.setOpacity(0);
      mainWindow.setIgnoreMouseEvents(true);
    } else {
      mainWindow.setOpacity(1);
      overlayWindow.applyOverlayBehavior(mainWindow, { locked: overlayState.widgetsLocked, bounds: overlayWindow.overlayBounds(screen, overlayState) });
      if (!mainWindow.isVisible()) mainWindow.showInactive();
      mainWindow.webContents.invalidate();
    }
    return;
  }
  if (mainWindow.isVisible()) mainWindow.hide();
  else mainWindow.show();
}

// --- Bandeja del sistema: en modo overlay no hay barra de título ni menú, y en click-through
// no se puede pulsar nada; la bandeja y los atajos son la forma de controlar la app.
function trayIconPath() {
  return isDev
    ? path.join(__dirname, "..", "build", "icon.ico")
    : path.join(process.resourcesPath, "icon.ico");
}

function buildTrayTemplate() {
  return [
    {
      label: "Bloquear widgets (clics atraviesan)  Ctrl+Shift+L",
      type: "checkbox",
      checked: overlayState.widgetsLocked,
      click: () => toggleLock(),
    },
    { label: "Mostrar / ocultar overlay  Ctrl+Shift+H", click: () => toggleVisible() },
    {
      label: "Overlay sobre el simulador",
      type: "checkbox",
      checked: overlayState.overlayMode,
      click: () => toggleOverlayMode(),
    },
    { type: "separator" },
    ...buildMenuTemplate().map((item) => ({ label: item.label, submenu: item.submenu })),
    { type: "separator" },
    { label: "Salir de iFuel", click: () => app.quit() },
  ];
}

function refreshTray() {
  if (!tray) return;
  try {
    tray.setContextMenu(Menu.buildFromTemplate(buildTrayTemplate()));
  } catch (err) {
    console.error("No se pudo actualizar el menú de la bandeja:", err);
  }
}

function createTray() {
  if (tray) return;
  try {
    const image = nativeImage.createFromPath(trayIconPath());
    if (image.isEmpty()) console.warn("[iFuel] Icono de bandeja no encontrado:", trayIconPath());
    tray = new Tray(image);
    tray.setToolTip("iFuel");
    tray.on("double-click", () => toggleVisible());
    refreshTray();
  } catch (err) {
    console.error("No se pudo crear el icono de la bandeja:", err);
  }
}

function registerShortcuts() {
  const bindings = [
    ["CommandOrControl+Shift+L", toggleLock],
    ["CommandOrControl+Shift+H", toggleVisible],
  ];
  for (const [accelerator, handler] of bindings) {
    if (!globalShortcut.register(accelerator, handler)) {
      console.warn(`[iFuel] No se pudo registrar el atajo ${accelerator} (¿lo usa otra aplicación?)`);
    }
  }
}

// --- Diagnóstico: grabación de la sesión y volcado de datos crudos del SDK
const diagnosticsDir = () => path.join(app.getPath("userData"), "diagnostics");

function notify(title, body) {
  console.log(`[iFuel] ${title}: ${body}`);
  try {
    if (Notification.isSupported()) new Notification({ title, body }).show();
  } catch {
    /* sin notificaciones */
  }
}

function startRecording({ quiet = false } = {}) {
  if (!telemetryHandle) return notify("iFuel", "El servidor de telemetría no está en marcha");
  try {
    recordingFile = telemetryHandle.startRecording(diagnosticsDir());
    if (quiet) console.log(`[iFuel] grabando sesión: ${path.basename(recordingFile)}`);
    else notify("iFuel: grabando sesión", path.basename(recordingFile));
  } catch (err) {
    console.error("No se pudo iniciar la grabación:", err);
  }
  createMenu();
  refreshTray();
}

async function stopRecording() {
  try {
    const file = telemetryHandle ? await telemetryHandle.stopRecording() : null;
    if (file) notify("iFuel: grabación guardada", file);
  } catch (err) {
    console.error("No se pudo cerrar la grabación:", err);
  }
  recordingFile = null;
  createMenu();
  refreshTray();
}

function saveSnapshot() {
  if (!telemetryHandle) return notify("iFuel", "El servidor de telemetría no está en marcha");
  try {
    notify("iFuel: volcado del SDK guardado", telemetryHandle.saveSnapshot(diagnosticsDir()));
  } catch (err) {
    console.error("No se pudo guardar el volcado del SDK:", err);
  }
}

// --- Beta: grabación automática, volcados periódicos del SDK e informe .zip al cerrar
const betaReportsDir = () => path.join(app.getPath("documents"), isBetaBuild ? "iFuel-beta" : "iFuel-informes");
// Informes de sesión: en las betas siempre; en la estable según el ajuste (activado por defecto, se aplica al arrancar)
const reportSettingsPath = path.join(app.getPath("userData"), "report-settings.json");
const reportSettings = { enabled: true };
try {
  const raw = JSON.parse(fs.readFileSync(reportSettingsPath, "utf8"));
  if (typeof raw.enabled === "boolean") reportSettings.enabled = raw.enabled;
} catch { /* primera vez: activado */ }
const reportsActive = isBetaBuild || reportSettings.enabled;
const saveReportSettings = () => {
  try { fs.writeFileSync(reportSettingsPath, JSON.stringify(reportSettings, null, 2)); } catch { /* best-effort */ }
};
let betaTimer = null;
let betaSnapshotsTaken = 0;
let betaConnectedAt = null;
let betaLastSnapshotAt = 0;
let betaAutosaveTimer = null;
const betaAutosaveMs = Number(process.env.IFUEL_BETA_AUTOSAVE_MS) || 3 * 60_000;
const BETA_AUTOSAVE_NAME = "ifuel-beta-AUTOSAVE.zip";

function startBetaSession() {
  if (!reportsActive || !telemetryHandle) return;
  startRecording({ quiet: !isBetaBuild });
  console.log(`[iFuel] Informes de sesión en: ${betaReportsDir()}`);
  if (isBetaBuild) {
    notify(
      `iFuel BETA ${app.getVersion()}: grabando la prueba`,
      `Al cerrar (bandeja → Quit iFuel) se genera el informe en ${betaReportsDir()}`,
    );
  }
  // Copia de seguridad: si la app se cierra a la fuerza (administrador de tareas, cuelgue) queda el último informe
  betaAutosaveTimer = setInterval(() => {
    try {
      telemetryHandle?.flushRecording?.();
      generateBetaReport({ name: BETA_AUTOSAVE_NAME });
    } catch (err) {
      console.error("[iFuel] Autoguardado del informe beta fallido:", err);
    }
  }, betaAutosaveMs);
  betaTimer = setInterval(() => {
    try {
      if (!telemetryHandle?.isSdkConnected?.()) return;
      const now = Date.now();
      betaConnectedAt ??= now;
      // primer volcado 30 s después de recibir datos; luego uno cada 10 minutos
      const due = betaSnapshotsTaken === 0 ? now - betaConnectedAt > 30_000 : now - betaLastSnapshotAt > 10 * 60_000;
      if (due && betaSnapshotsTaken < 8) {
        telemetryHandle.saveSnapshot(diagnosticsDir());
        betaSnapshotsTaken++;
        betaLastSnapshotAt = now;
      }
    } catch (err) {
      console.error("[iFuel] Volcado automático del SDK fallido:", err);
    }
  }, 5000);
}

// Borrar informes guardados: cuenta archivos y MB, ofrece borrar todos, conservar los últimos o borrar los antiguos.
async function deleteReportsDialog() {
  const dir = betaReportsDir();
  const protect = reportsActive ? [BETA_AUTOSAVE_NAME] : [];
  const files = betaReport.listReports(dir).filter((f) => !protect.includes(f.name));
  const mb = (n) => (n / 1048576).toFixed(1);
  if (files.length === 0) {
    await dialog.showMessageBox({ type: "info", message: "No hay informes guardados.", detail: dir, buttons: ["Aceptar"] });
    return;
  }
  const total = files.reduce((n, f) => n + f.size, 0);
  const KEEP = 5, DAYS = 30;
  const { response } = await dialog.showMessageBox({
    type: "question",
    message: `Hay ${files.length} informes (${mb(total)} MB) en la carpeta de informes.`,
    detail: `${dir}\n\nElige qué borrar. Esta acción no se puede deshacer.`,
    buttons: ["Borrar todos", `Conservar los ${KEEP} últimos`, `Borrar los de más de ${DAYS} días`, "Cancelar"],
    defaultId: 3,
    cancelId: 3,
  });
  if (response === 3) return;
  const pick = response === 0 ? {} : response === 1 ? { keep: KEEP } : { olderThanDays: DAYS };
  const doomed = betaReport.pickReportsToDelete(files, { ...pick, protect });
  let freed = 0, removed = 0;
  for (const f of doomed) {
    try { fs.rmSync(f.file, { force: true }); freed += f.size; removed++; } catch { /* en uso: se omite */ }
  }
  await dialog.showMessageBox({ type: "info", message: `Borrados ${removed} informes (${mb(freed)} MB).`, buttons: ["Aceptar"] });
}

function openTestGuide() {
  const guide = isDev
    ? path.join(__dirname, "..", "docs", "PRUEBA-BETA.txt")
    : path.join(process.resourcesPath, "PRUEBA-BETA.txt");
  shell.openPath(guide).then((err) => {
    if (err) console.error("No se pudo abrir la guía:", err);
  });
}

// Reúne logs, grabación, volcados y configuración en un .zip. Devuelve la ruta (o null si falla).
function generateBetaReport({ reveal = false, name = null } = {}) {
  try {
    const { zipPath, included } = betaReport.buildReport({
      userData: app.getPath("userData"),
      outDir: betaReportsDir(),
      fileName: name,
      prefix: isBetaBuild ? "ifuel-beta" : "ifuel-informe",
      since: runStartedAt - 1000,
      summary: {
        app: `iFuel ${app.getVersion()}`,
        electron: process.versions.electron,
        sistema: `${process.platform} ${process.arch} ${require("os").release()}`,
        inicio: new Date(runStartedAt).toISOString(),
        duracionMin: Math.round((Date.now() - runStartedAt) / 600) / 100,
        volcadosAutomaticos: betaSnapshotsTaken,
        modoVentanaForzado: forceWindowed,
        overlay: { ...overlayState },
        monitores: screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, scale: d.scaleFactor })),
        // memoria (MB) y CPU acumulada por proceso en el momento del informe: sirve para vigilar fugas
        procesos: (app.getAppMetrics?.() ?? []).map((m) => ({
          tipo: m.type, pid: m.pid, memoriaMB: Math.round((m.memory?.workingSetSize ?? 0) / 1024), cpuPct: Math.round((m.cpu?.percentCPUUsage ?? 0) * 10) / 10,
        })),
      },
    });
    console.log(`[iFuel] Informe beta: ${zipPath} (${included.length} archivos)`);
    if (reveal) shell.showItemInFolder(zipPath);
    return zipPath;
  } catch (err) {
    console.error("No se pudo generar el informe beta:", err);
    return null;
  }
}

// Posición, tamaño y estado maximizado de la ventana normal, por layout (pitboard y replay pueden ir en
// monitores distintos). Formato: { pitboard: { bounds, maximized, displayId }, replay: {...} }.
// El formato antiguo { bounds, maximized } se toma como el de pitboard.
const windowBoundsPath = path.join(app.getPath("userData"), "window-bounds.json");
function windowKey() {
  return overlayState.layoutMode === "replay" ? "replay" : "pitboard";
}
function readAllWindowBounds() {
  try {
    const raw = JSON.parse(fs.readFileSync(windowBoundsPath, "utf8"));
    if (raw && raw.bounds) return { pitboard: raw }; // formato antiguo
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}
function readWindowBounds(key = windowKey()) {
  return readAllWindowBounds()[key] ?? null;
}
// Geometría con la que abrir la ventana normal: la guardada para este layout si sigue cayendo en un monitor
// conectado; si no hay ninguna, un monitor distinto del overlay (el del juego); si no, el tamaño por defecto.
function resolveWindowGeometry(key = windowKey()) {
  const displays = screen.getAllDisplays();
  const saved = readWindowBounds(key);
  const overlayDisplay = overlayWindow.pickDisplay(screen, overlayState.overlayDisplayId, overlayState.overlayDisplayBounds);
  let bounds = saved ? overlayWindow.pickWindowBounds(saved.bounds, displays) : null;
  // Entradas antiguas (sin displayId) que quedaron en el monitor del juego, habiendo otro monitor: se descartan
  // (un pitboard encima del juego no sirve y era lo que pasaba al pasar de libre a pitboard).
  if (bounds && saved.displayId == null && displays.length > 1 && screen.getDisplayMatching(bounds).id === overlayDisplay.id) bounds = null;
  if (bounds) return { bounds, maximized: !!saved.maximized };
  return { bounds: overlayWindow.defaultWindowBounds(displays, overlayDisplay.id), maximized: false };
}
let trackedKey = null;
function trackWindowBounds(win) {
  let timer = null;
  trackedKey = windowKey();
  const save = () => {
    if (win.isDestroyed() || win.isMinimized()) return;
    const maximized = win.isMaximized();
    // getNormalBounds() da la posición "restaurada" también estando maximizada: así se recuerda en qué monitor está
    const bounds = win.getNormalBounds();
    const all = readAllWindowBounds();
    all[trackedKey ?? windowKey()] = { bounds, maximized, displayId: screen.getDisplayMatching(win.getBounds()).id };
    try {
      fs.writeFileSync(windowBoundsPath, JSON.stringify(all));
    } catch {
      /* sin permisos: no se recuerda */
    }
  };
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  };
  win.on("move", later);
  win.on("resize", later);
  win.on("maximize", later);
  win.on("unmaximize", later);
  win.on("close", save);
}
// Cambio entre layouts de ventana normal (pitboard <-> replay) sin recrear la ventana: coloca la ventana
// donde se dejó ese layout.
function applyWindowGeometryForLayout() {
  if (!mainWindow || windowIsOverlay) return;
  const key = windowKey();
  if (key === trackedKey) return;
  trackedKey = key;
  const { bounds, maximized } = resolveWindowGeometry(key);
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  if (bounds) mainWindow.setBounds(bounds);
  if (maximized) mainWindow.maximize();
}

let startupSoundTestDone = false;

function createWindow() {
  const overlay = overlayWindow.shouldUseOverlay(overlayState, { forceWindowed });
  const geometry = overlay ? null : resolveWindowGeometry();
  const windowBounds = geometry ? geometry.bounds : null;
  const display = { bounds: overlayWindow.overlayBounds(screen, overlayState) };

  const win = new BrowserWindow(
    overlayWindow.buildMainWindowOptions({
      overlay,
      bounds: display.bounds,
      isDev,
      preloadPath: path.join(__dirname, "preload.cjs"),
      iconPath: isDev ? path.join(__dirname, "..", "build", "icon.ico") : undefined,
      windowBounds,
    }),
  );
  mainWindow = win;
  if (!overlay) {
    if (windowBounds && geometry.maximized) win.maximize();
    trackWindowBounds(win);
  }
  windowIsOverlay = overlay;
  overlayHidden = false;

  hardenWebContents(win);
  createMenu();

  const startUrl = DEV_START_URL;
  if (startUrl) {
    win.loadURL(startUrl);
  } else {
    win.loadFile(path.join(__dirname, "../dist/index.html"));
  }

  if (overlay) {
    // Se muestra sin activarla (showInactive) para no sacar el foco al simulador.
    let revealed = false;
    const reveal = () => {
      if (revealed || win.isDestroyed()) return;
      revealed = true;
      overlayWindow.applyOverlayBehavior(win, {
        locked: overlayState.widgetsLocked,
        bounds: display.bounds,
      });
      win.showInactive();
    };
    win.once("ready-to-show", reveal);
    win.webContents.once("did-fail-load", reveal); // que no se quede invisible si la página falla
    setTimeout(reveal, 5000);
  }

  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });

  win.webContents.on("did-finish-load", () => {
    sendOverlayState();
    // Test de audio solo al arrancar el programa (no al cambiar de layout, que recrea la ventana)
    if (!startupSoundTestDone) {
      startupSoundTestDone = true;
      setTimeout(() => {
        if (!overlayState.spotterEnabled || !mainWindow || mainWindow.isDestroyed()) return;
        overlayState.spotterTestNonce = (overlayState.spotterTestNonce || 0) + 1;
        sendOverlayState();
      }, 2500);
    }
  });

  if (isDev && process.env.IFUEL_DEVTOOLS === "1") {
    win.webContents.openDevTools({ mode: "detach" });
  }

  // cinturón extra: si alguien consigue abrir DevTools en producción, cerrarlos
  if (!isDev) {
    win.webContents.on("devtools-opened", () => {
      win.webContents.closeDevTools();
    });
  }
}

// Una sola instancia: una segunda intentaría abrir el mismo puerto 7071
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (windowIsOverlay) {
      mainWindow.showInactive();
    } else {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    // La app no necesita ningún permiso del navegador (cámara, micro, USB, notificaciones…): todo denegado
    const ses = session.defaultSession;
    // Única excepción: micrófono (solo audio) para la página de la app y solo con la voz del ingeniero activada
    ses.setPermissionRequestHandler((wc, permission, callback, details) =>
      callback(micPermissionAllowed({ permission, mediaTypes: details?.mediaTypes, voiceOn: !!overlayState.engineerVoice, fromApp: isAppUrl(details?.requestingUrl ?? wc?.getURL?.() ?? "") })));
    ses.setPermissionCheckHandler((wc, permission, _origin, details) =>
      micPermissionAllowed({ permission, mediaType: details?.mediaType, voiceOn: !!overlayState.engineerVoice, fromApp: isAppUrl(details?.requestingUrl ?? wc?.getURL?.() ?? "") }));
    ses.setDevicePermissionHandler(() => false);
    await startTelemetryServerInElectron();
    createWindow();
    createTray();
    registerShortcuts();
    readEngineerConfig(); // crea ingeniero.json la primera vez
    registerEngineerShortcuts();
    if (overlayState.engineerEnabled) startPtt();
    startBetaSession();
    scheduleUpdateChecks();

    // Reafirma "siempre encima" y reacomoda el overlay si cambian los monitores
    topmostTimer = setInterval(() => {
      if (windowIsOverlay) overlayWindow.keepOnTop(mainWindow);
    }, 3000);
    for (const event of ["display-added", "display-removed", "display-metrics-changed"]) {
      screen.on(event, () => {
        syncWindowMode();
        reloadIfScreensChanged();
        createMenu();
        refreshTray();
      });
    }
  });
}

// Se espera a que el servidor cierre (y finalice la grabación gzip) antes de salir
app.on("before-quit", (event) => {
  if (quitting) return;
  quitting = true;
  try { joystick.stop(); } catch { /* ya parado */ }
  event.preventDefault();
  // las ventanas desaparecen ya: el cierre (servidor + informe) puede tardar unos segundos
  for (const w of [replayWindow, mainWindow]) {
    try {
      if (w && !w.isDestroyed()) w.destroy();
    } catch {
      /* ignorar */
    }
  }
  console.log("[iFuel] Cierre: iniciado");
  if (topmostTimer) clearInterval(topmostTimer);
  if (betaTimer) clearInterval(betaTimer);
  if (betaAutosaveTimer) clearInterval(betaAutosaveTimer);
  if (reportsActive) {
    // volcado final con la sesión aún viva, antes de parar el servidor
    try {
      if (telemetryHandle?.isSdkConnected?.()) telemetryHandle.saveSnapshot(diagnosticsDir());
      telemetryHandle?.flushRecording?.();
    } catch (err) {
      console.error("Volcado final del SDK fallido:", err);
    }
  }
  // Si parar el servidor se cuelga, no se queda la app sin cerrar ni sin informe
  const STOP_TIMEOUT_MS = 8000;
  let timedOut = false;
  Promise.race([
    stopTelemetryServerInElectron(),
    new Promise((resolve) => setTimeout(() => { timedOut = true; resolve(); }, STOP_TIMEOUT_MS)),
  ])
    .catch((err) => console.error("[iFuel] Cierre: error parando el servidor:", err))
    .finally(() => {
      if (timedOut) console.error(`[iFuel] Cierre: el servidor no paró en ${STOP_TIMEOUT_MS} ms; se continúa`);
      else console.log("[iFuel] Cierre: servidor parado");
      if (reportsActive) {
        // el servidor ya cerró la grabación gzip: ahora sí, el informe definitivo (la estable no abre la carpeta)
        const zip = generateBetaReport({ reveal: isBetaBuild });
        if (zip) {
          console.log(`[iFuel] Cierre: informe final ${zip}`);
          try {
            fs.rmSync(path.join(betaReportsDir(), BETA_AUTOSAVE_NAME), { force: true });
          } catch {
            /* ignorar */
          }
        } else {
          // el final falló: que al menos se vea el último autoguardado
          const auto = path.join(betaReportsDir(), BETA_AUTOSAVE_NAME);
          if (isBetaBuild && fs.existsSync(auto)) shell.showItemInFolder(auto);
        }
      }
      console.log("[iFuel] Cierre: terminado");
      app.quit();
    });
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  if (tray) tray.destroy();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
