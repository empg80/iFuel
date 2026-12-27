// telemetry-server.mjs
import { fixSessionNames } from "./nameFix.mjs";
import { penaltyFromFlags } from "./penalty.mjs";
import { parseLicense } from "./license.mjs";
import { relativeGapSeconds } from "./relativeGap.mjs";
import { computeStandingsGaps } from "./standingsGaps.mjs";
import { WebSocketServer } from "ws";
import fs from "fs";
import path from "path";

import http from "node:http";
import zlib from "node:zlib";
import { pathToFileURL } from "node:url";
import { createCarSpeedTracker } from "./carSpeed.mjs";
import {
  getOrCreatePitState,
  updatePitAndStintState,
  resetPitAndStintState,
} from "./pitState.mjs";
import { computePitClearAirSuggestion } from "./pitClearAir.mjs";
import { buildPitPasses } from "./pitPasses.mjs";
import { estimateRivalStops } from "./rivalStops.mjs";
import { createStaticHandler } from "./staticServer.mjs";
import { createLivePositions } from "./livePositions.mjs";
import { qualifyGridRanks, mergeMissingCars } from "./gridOrder.mjs";
import { fuelSaving, finishInfo, computeFuelPlan, updateTimeLatch, updateLeaderFinished, resetExtraLapHold } from "./fuelPlan.mjs";
import { createTrackHistory, sessionKind, historyKey } from "./trackHistory.mjs";
import { computePitHelper, parsePitLimitKph } from "./pitHelper.mjs";
import { createWeatherTracker } from "./weather.mjs";
import { createFuelModel } from "./fuelModel.mjs";
import { readSessionData } from "./sessionYaml.mjs";
import { createPitLossTracker } from "./pitLoss.mjs";
import { createPitDecisionStabilizer } from "./pitDecision.mjs";
import { computeFastTraffic } from "./fastTraffic.mjs";
import { computeRejoin, createRejoinTracker } from "./rejoin.mjs";
import { sendPitCommand, pitServiceFrom } from "./pitControl.mjs";
import { createYellowTracker } from "./yellowWarning.mjs";
import { createCarTracker, createTraceBuffer, CAR_VARS } from "./carData.mjs";

const TIMEOUT = Math.floor((1 / 60) * 1000);
const BROADCAST_INTERVAL = 250; // ms
const MAX_CLIENT_BACKLOG = 1024 * 1024; // bytes pendientes por cliente WS antes de saltar envíos
const WS_PORT = 7071;
const WS_PATH = "/ifuel";
const WS_HOST = "127.0.0.1"; 
const MAX_MESSAGE_BYTES = 16 * 1024; // 16 KB

// El SDK nativo (irsdk-node) solo se carga cuando hace falta: así el módulo se puede importar
// y probar en cualquier sistema inyectando un SDK simulado (options.createSdk / isSimRunning).
let irsdkModulePromise = null;
// velocidad derivada del coche en cámara (replay: no hay CarIdxSpeed); se suaviza con una EMA
let camSpeedState = { idx: -1, t: 0, pct: 0, kph: null };
function loadIRacingSDK() {
  irsdkModulePromise ??= import("irsdk-node").then((m) => m.IRacingSDK ?? m.default?.IRacingSDK);
  return irsdkModulePromise;
}
// Mismo sondeo que IRacingSDK.IsSimRunning() (servicio HTTP local de iRacing), pero silencioso y con
// timeout: la versión de la librería imprime un error de red completo cada vez que el sim está cerrado.
const SIM_STATUS_URL = "http://127.0.0.1:32034/get_sim_status?object=simStatus";
function probeSimRunning({ url = SIM_STATUS_URL, timeoutMs = 1500 } = {}) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => resolve(data.includes("running:1")));
      res.on("error", () => resolve(false));
    });
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
    req.on("error", () => resolve(false));
  });
}
const defaultIsSimRunning = () => probeSimRunning();
const defaultCreateSdk = async () => {
  const IRacingSDK = await loadIRacingSDK();
  return new IRacingSDK({ autoEnableTelemetry: true });
};

// Variables de telemetría que lee el servidor. irsdk-node >= 4.4 recomienda pedirlas por nombre
// (getTelemetryVariable, con caché de índice) en vez de construir las ~430 con getTelemetry()
// en cada tick. Debe coincidir con las lecturas `telemetry.<Nombre>` del bucle: lo comprueba test/variables.test.mjs,
// que además verifica que cada nombre existe en el SDK (CarIdxSpeed no existía y fallaba en silencio).
const TELEMETRY_VARS = [
  "AirTemp", "CamCarIdx", "CarIdxBestLapTime", "CarIdxClass", "CarIdxClassPosition", "CarIdxEstTime",
  "CarIdxLap", "CarIdxLapCompleted", "CarIdxLapDistPct", "CarIdxLastLapTime",
  "CarIdxOnPitRoad", "CarIdxPosition", "CarIdxSessionFlags", "CarIdxTireCompound", "PlayerCarMyIncidentCount", "EngineWarnings", "Precipitation", "RelativeHumidity", "Skies", "TrackWetness", "WindDir", "WindVel", "CarIdxTrackSurface", "FuelLevel", "IsInGarage", "PitSvFuel", "PitSvFlags",
  "SessionTimeOfDay", "SessionTimeTotal", "SessionLapsTotal",
  "IsReplayPlaying", "Lap", "LapCompleted", "LapDistPct", "LapLastLapTime", "OnPitRoad",
  "PlayerCarIdx", "SessionFlags", "SessionLapsRemainEx", "SessionNum", "SessionTime",
  "SessionState", "SessionTimeRemain", "Speed", "TrackTemp", "TrackTempCrew",
  ...CAR_VARS,
];

// Variables extra que se vuelcan en el "SDK snapshot" de diagnóstico (no las usa el bucle).
// Sirven para comprobar unidades y significado de los datos en una sesión real.
const SNAPSHOT_VARS = [
  "FuelLevel", "FuelLevelPct", "FuelUsePerHour", "PitSvFuel", "PitSvFlags",
  "SessionLapsRemainEx", "SessionLapsTotal", "SessionTimeRemain", "SessionTimeTotal",
  "SessionState", "SessionFlags", "SessionNum", "Lap", "LapCompleted", "LapDistPct",
  "LapLastLapTime", "LapBestLapTime", "LapCurrentLapTime", "Speed", "OnPitRoad", "IsOnTrack",
  "IsInGarage", "IsReplayPlaying", "PlayerCarIdx", "PlayerTrackSurface",
  "CarIdxEstTime", "CarIdxF2Time", "CarIdxLapDistPct", "CarIdxLapCompleted", "CarIdxPosition",
  "CarIdxClassPosition", "CarIdxClass", "CarIdxOnPitRoad", "CarIdxTrackSurface",
  "TrackTemp", "TrackTempCrew", "AirTemp",
  // clima (para comprobar si iRacing expone alguna previsión o solo el estado actual)
  "TrackWetness", "Skies", "AirDensity", "AirPressure", "WindVel", "WindDir", "RelativeHumidity",
  "FogLevel", "Precipitation", "SolarAltitude",
];

// Campos de clima del YAML de sesión (WeekendInfo y WeekendOptions) y variables de telemetría de clima.
const WEATHER_INFO_KEYS = [
  "TrackWeatherType", "TrackSkies", "TrackSurfaceTemp", "TrackAirTemp", "TrackWindVel", "TrackWindDir",
  "TrackRelativeHumidity", "TrackFogLevel",
];
const WEATHER_OPTION_KEYS = ["WeatherType", "Skies", "WindDirection", "WindSpeed", "WeatherTemp", "RelativeHumidity", "FogLevel"];
const WEATHER_TELEMETRY = ["TrackWetness", "Skies", "WindVel", "WindDir", "RelativeHumidity", "FogLevel", "Precipitation", "AirTemp", "TrackTemp"];

// Una línea de clima para el informe: lo que dice la sesión y lo que mide la telemetría. Cada minuto se graba una,
// así se ve si algo (p. ej. una previsión) cambia a lo largo de la carrera.
export function weatherDump(session, readVar) {
  const weekend = session?.WeekendInfo ?? {};
  const telemetry = {};
  for (const name of WEATHER_TELEMETRY) {
    const v = readVar(name);
    telemetry[name] = v ? Array.from(v.value ?? []).slice(0, 4) : null;
  }
  return {
    info: pick(weekend, WEATHER_INFO_KEYS),
    options: pick(weekend.WeekendOptions, WEATHER_OPTION_KEYS),
    telemetry,
  };
}

const pick = (obj, keys) =>
  Object.fromEntries(keys.filter((k) => obj && k in obj).map((k) => [k, obj[k]]));

const timestamp = () => new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

// Grabador de payloads: una línea JSON por mensaje (~4 Hz), comprimido con gzip al vuelo.
const MAX_RECORDING_BYTES = 400 * 1024 * 1024; // tope de datos SIN comprimir
function openRecorder(file) {
  const gz = zlib.createGzip({ level: 6 });
  const out = fs.createWriteStream(file);
  gz.pipe(out);
  let bytes = 0;
  return {
    file,
    write(line) {
      if (bytes > MAX_RECORDING_BYTES) return;
      bytes += line.length;
      gz.write(line);
    },
    // vuelca lo escrito hasta ahora para que el .gz sea legible aunque la app no llegue a cerrarlo
    flush: () => { try { gz.flush(); } catch { /* ignorar */ } },
    close: () => new Promise((resolve) => { out.on("finish", resolve); gz.end(); }),
  };
}

// Lectura SEGURA de una variable. En irsdk-node, pedir una variable que el coche actual no tiene
// (p. ej. dcTractionControl2, LFwearL) cuelga un puntero nulo en el código nativo y cierra el
// proceso de golpe: el envoltorio JS guarda el índice -1 en su caché porque solo trata `null` como
// "no existe". Por eso se comprueba el índice antes y se lee por número, nunca por nombre.
export function safeTelemetryVariable(sdk, name) {
  const native = sdk?._sdk;
  if (native && typeof native.getTelemetryVariableIndex === "function") {
    const idx = native.getTelemetryVariableIndex(name);
    if (typeof idx !== "number" || idx < 0) return null;
    return sdk.getTelemetryVariable(idx);
  }
  return sdk.getTelemetryVariable(name); // SDK simulado (tests) o sin acceso al índice
}

function readTelemetry(sdk) {
  if (typeof sdk.getTelemetryVariable !== "function") return sdk.getTelemetry();
  const telemetry = {};
  for (const name of TELEMETRY_VARS) {
    const variable = safeTelemetryVariable(sdk, name);
    if (variable) telemetry[name] = variable;
  }
  return telemetry;
}
const SIM_CLOSED_CHECK_MS = 5000; // sin datos durante este tiempo -> comprobar si iRacing sigue abierto
// Ruta del mapa de clases: startTelemetryServer({ dataDir }) la mueve a una carpeta
// escribible (userData en Electron). Por defecto, el directorio de trabajo.
let classMapFile = path.join(process.cwd(), "classColorMap.json");

// mapa global por sesión: classId -> índice 0..5
let classColorIndexById = {};
let nextClassIndex = 0;

// parámetros provisionales de estrategia (luego los alimentarás desde el FuelWidget)
let pitStrategyParams = {
  pitWindowStartLap: null,
  pitWindowEndLap: null,
  pitDeltaSeconds: 32, // tiempo total de pit estimado
  fuelPerLap: null, // consumo por vuelta (lo envía el cliente); con él la ventana sale del combustible real
  safetyLaps: 1,
  clearAirSeconds: 3, // ±s alrededor de tu salida que cuentan como tráfico
};

// Cargar si existe (se invoca desde startTelemetryServer, cuando ya se conoce dataDir)
function loadClassMapFromDisk() {
try {
  if (fs.existsSync(classMapFile)) {
    const raw = fs.readFileSync(classMapFile, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.map && parsed.nextIndex != null) {
      classColorIndexById = parsed.map;
      nextClassIndex = parsed.nextIndex;
      console.log("Class map cargado:", classColorIndexById);
    }
  }
} catch (e) {
  console.error("Error cargando classColorMap:", e);
}
}

function loadClassMapFromDisk_init(dataDir) {
  if (dataDir) classMapFile = path.join(dataDir, "classColorMap.json");
  // El estado vive a nivel de módulo: se parte de cero en cada arranque (p. ej. al reiniciar
  // el servidor) y se carga desde el archivo, en lugar de arrastrar lo de una ejecución previa.
  classColorIndexById = {};
  nextClassIndex = 0;
  loadClassMapFromDisk();
}

function saveClassMapToDisk() {
  try {
    fs.writeFileSync(
      classMapFile,
      JSON.stringify(
        { map: classColorIndexById, nextIndex: nextClassIndex },
        null,
        2,
      ),
      "utf8",
    );
  } catch (e) {
    console.error("Error guardando classColorMap:", e);
  }
}

function registerClassIdsFromCars(cars) {
  let added = false;

  for (const c of cars) {
    const classId = c.classId;
    if (classId == null || classId === -1) continue;
    if (classColorIndexById[classId] == null) {
      classColorIndexById[classId] = nextClassIndex++;
      added = true;
      console.log(
        "Nueva clase registrada",
        classId,
        "->",
        classColorIndexById[classId],
      );
    }
  }

  if (added) {
    console.log("Class ids actuales:", classColorIndexById);
    saveClassMapToDisk();
  }
}


function startTelemetryLoop(
  sdk,
  wss,
  { onSimClosed, isSimRunning = defaultIsSimRunning, simClosedCheckMs = SIM_CLOSED_CHECK_MS, diag = {}, history = createTrackHistory(null) } = {},
) {
  resetPitAndStintState();
  const pitLossTracker = createPitLossTracker();
  const fuelModel = createFuelModel();
  const yellowTracker = createYellowTracker();
  const carTracker = createCarTracker();
  const trace = createTraceBuffer();
  const trackCarSpeeds = createCarSpeedTracker();
  const rejoinTracker = createRejoinTracker();

  let lastSessionKey = null;
  const paceLaps = []; // últimas vueltas limpias (s) para el ritmo de referencia
  let paceLastLap = null;
  let timeWasRunning = false; // se vio el reloj de sesión corriendo (>1 s)
  let timeExpired = false;    // el reloj llegó a 0: solo queda cruzar la meta
  const weatherTracker = createWeatherTracker();
  const livePositions = createLivePositions();
  let histEntry = null; // histórico del circuito+coche actual (se envía al cliente)
  let pitLossSeededKey = null; // circuito+coche cuya pérdida de parada guardada ya se usó como semilla
  let pitLossStopsSaved = 0; // paradas medidas ya guardadas en el histórico
  let lastPlanStatus = null; // estado del plan de combustible del tick anterior (histéresis de "sin parada")
  let histLapSeen = null; // última vuelta completada ya registrada en el histórico
  let histLapHadPit = false;
  let lastCarLeftRight = null; // último valor de CarLeftRight enviado al spotter
  const pitDecision = createPitDecisionStabilizer(); // evita que la recomendación de Pit Clear Air parpadee
  let leaderState = { finished: false, pct: null }; // el líder ya cruzó la meta tras agotarse el reloj
  let sessionCache = { version: -1, data: null };
  let sessionFailedVersion = null; // versión del YAML que no se pudo leer: no se reintenta en cada tick (antes, ~4 errores/s)
  let noDataSince = null;
  let lastDataAt = 0; // último tick con datos válidos del sim (el muestreador de pedales no lee sin él)
  let checkingSim = false;
  let lastErrorLogAt = 0;

  const timer = setInterval(() => {
   try {
    const hasData = sdk.waitForData(TIMEOUT);
    if (!hasData) {
      // Sin datos: si dura, comprobar si iRacing se ha cerrado para reconectar
      const now = Date.now();
      if (noDataSince === null) noDataSince = now;
      if (now - noDataSince > simClosedCheckMs && !checkingSim) {
        checkingSim = true;
        Promise.resolve(isSimRunning())
          .then((running) => {
            if (!running && onSimClosed) onSimClosed();
          })
          .catch(() => {})
          .finally(() => {
            checkingSim = false;
            noDataSince = Date.now();
          });
      }
      return;
    }
    noDataSince = null;
    lastDataAt = Date.now();

    const telemetry = readTelemetry(sdk);

    // El YAML de sesion solo cambia cuando sube su version: no lo re-parseamos en cada tick
    const sessionVersion = sdk.getSessionVersionNum();
    if ((!sessionCache.data || sessionVersion !== sessionCache.version) && sessionFailedVersion !== sessionVersion) {
      const raw = readSessionData(sdk); // con respaldo si un nombre rompe el YAML
      const fresh = fixSessionNames(raw);
      if (fresh) { sessionCache = { version: sessionVersion, data: fresh }; sessionFailedVersion = null; }
      else sessionFailedVersion = sessionVersion;
    }
    const session = sessionCache.data;
    diag.sdk = sdk;
    diag.session = session;

    // -------- WeekendInfo / Weather para TrackInfoWidget --------
const weekend = session?.WeekendInfo ?? {};
const weekendOptions = weekend.WeekendOptions ?? {};

const trackName =
  typeof weekend.TrackDisplayName === "string"
    ? weekend.TrackDisplayName
    : "";

const trackLength =
  typeof weekend.TrackLength === "string"
    ? weekend.TrackLength
    : "";

const windSpeed = (() => {
  const raw = weekendOptions.WindSpeed;
  if (!raw) return null;
  const n = parseFloat(String(raw));
  return Number.isFinite(n) ? n : null; // ya viene en km/h según el dump
})();

const windDirection = (() => {
  const raw = weekendOptions.WindDirection;
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
})();

const rainChance = (() => {
  const raw = weekend.TrackPrecipitation;
  if (!raw) return null;
  const n = parseFloat(String(raw).replace("%", "").trim());
  return Number.isFinite(n) ? n : null;
})();


    const sessionTime = telemetry.SessionTime?.value?.[0] ?? 0; // tiempo que avanza siempre hacia delante [web:27]
const carIdxLapCompleted = telemetry.CarIdxLapCompleted?.value ?? [];

    const fuelLevel = telemetry.FuelLevel?.value?.[0] ?? 0;
    const lap = telemetry.Lap?.value?.[0] ?? 0;
    const lapCompleted = telemetry.LapCompleted?.value?.[0] ?? 0;
    const lastLapTime = telemetry.LapLastLapTime?.value?.[0] ?? null;
    const sessionTimeRemain = telemetry.SessionTimeRemain?.value?.[0] ?? 0;
    const sessionLapsRemainEx =
      telemetry.SessionLapsRemainEx?.value?.[0] ?? 0;

    const airTemp = telemetry.AirTemp?.value?.[0] ?? null;
    const trackTemp =
      (telemetry.TrackTempCrew ?? telemetry.TrackTemp)?.value?.[0] ?? null;

    const driverInfo = session?.DriverInfo ?? {};

    // Capacidad utilizable del deposito: FuelMaxLtr NO es una variable de telemetria del SDK.
    // Sale de DriverInfo: capacidad del coche x porcentaje maximo de llenado permitido.
    const fuelMax = (() => {
      const tankLtr = driverInfo.DriverCarFuelMaxLtr;
      if (!Number.isFinite(tankLtr) || tankLtr <= 0) return 0;
      const pct = driverInfo.DriverCarMaxFuelPct;
      return Number.isFinite(pct) && pct > 0 && pct <= 1 ? tankLtr * pct : tankLtr;
    })();

    // Identificador de sesion: al cambiar se reinicia el estado de pit/stint (y el del cliente)
    const sessionKey = `${weekend.SubSessionID ?? 0}:${telemetry.SessionNum?.value?.[0] ?? 0}`;
    if (sessionKey !== lastSessionKey) {
      if (lastSessionKey !== null) {
        resetPitAndStintState();
        pitLossTracker.reset();
        weatherTracker.reset();
        livePositions.reset(); resetExtraLapHold();
        fuelModel.reset(); histLapSeen = null; histLapHadPit = false; lastPlanStatus = null; pitLossSeededKey = null; pitLossStopsSaved = 0;
        pitDecision.reset(); timeWasRunning = false; timeExpired = false; leaderState = { finished: false, pct: null };
        paceLaps.length = 0; paceLastLap = null;
        yellowTracker.reset();
        carTracker.reset();
        trace.clear();
        // Otro coche/sesión: variables específicas del coche pueden cambiar de índice
        if (typeof sdk.resetTelemetryVariableCache === "function") sdk.resetTelemetryVariableCache();
      }
      lastSessionKey = sessionKey;
    }

// Indice del coche del jugador: DriverInfo si el YAML esta disponible; si no, la variable PlayerCarIdx
let driverIdx =
  driverInfo.DriverCarIdx ??
  driverInfo.PlayerCarIdx ??
  telemetry.PlayerCarIdx?.value?.[0] ??
  -1;

// Telemetry por coche (defínelos antes del fallback)
const carIdxLapDistPct = telemetry.CarIdxLapDistPct?.value ?? [];

const carIdxLap = telemetry.CarIdxLap?.value ?? [];
const carIdxTire = telemetry.CarIdxTireCompound?.value ?? [];
// nombres de compuesto de la sesión (Hard/Medium/Soft/Wet...) por índice
const tireNameByIndex = new Map((session?.DriverInfo?.DriverTires ?? []).map((t) => [t.TireIndex, String(t.TireCompoundType ?? "")]));
const carIdxEstTime = telemetry.CarIdxEstTime?.value ?? [];
const carIdxLastLapTime = telemetry.CarIdxLastLapTime?.value ?? [];
const carIdxBestLapTime = telemetry.CarIdxBestLapTime?.value ?? [];
const carIdxSessionFlags = telemetry.CarIdxSessionFlags?.value ?? [];
const myIncidentCount = telemetry.PlayerCarMyIncidentCount?.value?.[0] ?? null;

// multi‑class
const carIdxClass = telemetry.CarIdxClass?.value ?? [];
const carIdxClassPosition = telemetry.CarIdxClassPosition?.value ?? [];

// banderas / posición en pista
const sessionFlags = telemetry.SessionFlags?.value?.[0] ?? 0;
const carIdxTrackSurface = telemetry.CarIdxTrackSurface?.value ?? [];
const carIdxOnPitRoad = telemetry.CarIdxOnPitRoad?.value ?? [];

// 1) ya tienes trackLength arriba → reutilízalo aquí
// Track length (NECESARIO para baseLapTime y yellowWarning)
const trackLengthStr = trackLength || "";
let trackLengthMeters = null;
if (typeof trackLengthStr === "string") {
  const match = trackLengthStr.match(/([\d.]+)\s*(km|mi)/i);
  if (match) {
    const value = parseFloat(match[1]);
    const unit = match[2].toLowerCase();
    if (!Number.isNaN(value)) {
      trackLengthMeters =
        unit === "km"
          ? value * 1000
          : unit === "mi"
          ? value * 1609.34
          : null;
    }
  }
}

// Velocidad (m/s) de cada coche derivada del avance de LapDistPct; null = desconocida
const carSpeeds = trackCarSpeeds({
  sessionTime,
  carIdxLapDistPct,
  carIdxTrackSurface,
  trackLengthMeters,
});

let relative = { myPosition: null, ahead: null, behind: null };
let relativeOnTrack = { ahead: null, behind: null };
let yellowWarning = null;
let fastTraffic = null; // M1: coche de otra clase más rápido que te alcanza
let rejoinRaw = null; // ventana de reincorporación (solo fuera de pista)
let pitClearAir = { suggestedLap: null, options: [], nowScore: null, nowNearest: null, pitLossSeconds: null, pitLossMeasured: false };
let standings = [];
let emptyStandingsFrames = 0;
// coches en el mundo, formato compacto [número, %vuelta, velocidad m/s, superficie, clase, boxes]:
// sirve para validar avisos con grabaciones y para el widget de pista
let carsCompact = [];
let fuelPlan = null;
let rivalPits = null;
let raceFinish = null; // C1: rivales que paran en tu ventana


// mapa CarIdx -> número de coche (puede ser vacío si DriverInfo viene roto)
const drivers = driverInfo.Drivers ?? [];
const carIdxNumberMap = {};
for (const d of drivers) {
  if (typeof d.CarIdx === "number") {
    carIdxNumberMap[d.CarIdx] = d.CarNumberRaw ?? d.CarNumber ?? null;
  }
}

// nombre corto de cada clase ("Hypercar", "LMP2", "GT3"...) para la leyenda de colores
const classNames = {};
for (const d of drivers) {
  const id = d.CarClassID;
  const name = d.CarClassShortName ?? d.CarClassName;
  if (typeof id === "number" && id > 0 && name && classNames[id] == null) classNames[id] = String(name);
}

// índice del coche en cámara
const camCarIdx = telemetry.CamCarIdx?.value?.[0] ?? driverIdx;
const cameraCarNumber = carIdxNumberMap[camCarIdx] ?? null;
const carIdxPosition = telemetry.CarIdxPosition?.value ?? [];


// Snapshot para debug con telemetry-debug
const debugCamera = {
  camCarIdx,
  cameraCarNumber,
  camPos: carIdxPosition[camCarIdx] ?? null,
  camDistPct: carIdxLapDistPct[camCarIdx] ?? null,
};

// Velocidad del coche en cámara a partir del avance de LapDistPct entre ticks (SessionTime también avanza en replay).
function camSpeedKph(idx) {
  const pct = carIdxLapDistPct[idx];
  const st = camSpeedState;
  if (!trackLengthMeters || !Number.isFinite(pct) || pct < 0) { camSpeedState = { idx, t: sessionTime, pct: -1, kph: null }; return null; }
  if (st.idx !== idx || st.pct < 0) { camSpeedState = { idx, t: sessionTime, pct, kph: null }; return null; }
  const dt = sessionTime - st.t;
  if (dt <= 0.05) return st.kph;
  let dp = pct - st.pct;
  if (dp < -0.5) dp += 1;
  if (dp < 0 || dp > 0.2) { camSpeedState = { idx, t: sessionTime, pct, kph: null }; return null; }
  const raw = (dp * trackLengthMeters / dt) * 3.6;
  const kph = st.kph == null ? raw : st.kph * 0.5 + raw * 0.5;
  camSpeedState = { idx, t: sessionTime, pct, kph };
  return Math.round(kph);
}

// Datos del coche en cámara para el Driver Focus
const cameraDriver = (() => {
  if (camCarIdx == null || camCarIdx < 0) return null;

  const driver = drivers.find((d) => d.CarIdx === camCarIdx) ?? null;

  const carNum = carIdxNumberMap[camCarIdx] ?? "";
  const classId = carIdxClass[camCarIdx] ?? 0;
  const position = carIdxPosition[camCarIdx] ?? 0;
  const bestLapRaw = carIdxBestLapTime[camCarIdx] ?? 0;
  const bestLapSeconds = bestLapRaw > 0 ? bestLapRaw : null;

  return {
    carIdx: camCarIdx,
    carNumber: String(carNum || `#${camCarIdx}`),
    classId,
    position,
    driverName: driver?.UserName ?? String(carNum || `#${camCarIdx}`),
    carModel: driver?.CarPath ?? "",
    bestLapSeconds,
    lastLapSeconds: (carIdxLastLapTime[camCarIdx] ?? 0) > 0 ? carIdxLastLapTime[camCarIdx] : null,
    speedKph: camSpeedKph(camCarIdx),
    tireName: tireNameByIndex.get(carIdxTire[camCarIdx]) || null,
    onPitRoad: !!carIdxOnPitRoad[camCarIdx],
  };
})();

if (driverIdx >= 0 && carIdxLapDistPct.length > 0) {
  const myLap = carIdxLap[driverIdx] ?? 0;
  const myPct = carIdxLapDistPct[driverIdx] ?? 0;


      const myLastLap = carIdxLastLapTime[driverIdx] ?? 0;
      const myBestLap = carIdxBestLapTime[driverIdx] ?? 0;

      const myClassId = carIdxClass[driverIdx] ?? null;
      const myClassPos = carIdxClassPosition[driverIdx] ?? 0;

      const myGlobalDist = myLap + myPct;

      const cars = carIdxLapDistPct.map((pct, idx) => {
        const lapIdx = carIdxLap[idx] ?? 0;
        const posClass = carIdxClassPosition[idx] ?? 0;
        const last = carIdxLastLapTime[idx] ?? 0;
        const best = carIdxBestLapTime[idx] ?? 0;
        const carNum = carIdxNumberMap[idx] ?? null;
        const drv = drivers.find((d) => d.CarIdx === idx);
        const driverName = drv?.UserName ?? null;
        const globalDist = lapIdx + pct;
        const classId = carIdxClass[idx] ?? null;
        const speed = carSpeeds[idx] ?? null; // null = desconocida (no es "parado")
        const surface = carIdxTrackSurface[idx] ?? 0;
        const onPit = carIdxOnPitRoad[idx] ?? 0;
        const est = carIdxEstTime[idx];

        return {
          idx,
          est,
          carNum,
          driverName,
          iRating: drv?.IRating > 0 ? drv.IRating : null,
          ...parseLicense(drv), // licClass, safetyRating, licColor
          lapIdx,
          pct,
          posClass,
          lastLap: last,
          bestLap: best,
          globalDist,
          classId,
          speed,
          surface,
          onPit,
        };
      });

      registerClassIdsFromCars(cars);

      // Si aún no tienes posición de clase (>0), calculamos myPosition aproximado
      let computedMyPos = myClassPos;
      if (myClassId != null && (!myClassPos || myClassPos <= 0)) {
        const sameClassCars = cars.filter(
          (c) =>
            c.classId === myClassId &&
            Number.isFinite(c.pct) &&
            c.pct >= 0 &&
            c.pct <= 1
        );
        const validClassCars = [...sameClassCars].sort(
          (a, b) => a.globalDist - b.globalDist
        );
        const myIndex = validClassCars.findIndex((c) => c.idx === driverIdx);
        if (myIndex >= 0) {
          computedMyPos = myIndex + 1; // P1, P2, ...
        }
      }

      // ---------- Standing Battle (posición en clase) ----------

      let aheadCar = null;
      let behindCar = null;

      // 1) Usar positions de clase si están disponibles
      if (myClassId != null && myClassPos > 0) {
        const sameClassCars = cars.filter(
          (c) =>
            carIdxClass[c.idx] === myClassId &&
            c.posClass > 0,
        );

        const aheadIdx = sameClassCars.findIndex(
          (c) => carIdxClassPosition[c.idx] === myClassPos - 1,
        );
        const behindIdx = sameClassCars.findIndex(
          (c) => carIdxClassPosition[c.idx] === myClassPos + 1,
        );

        if (aheadIdx >= 0) aheadCar = sameClassCars[aheadIdx];
        if (behindIdx >= 0) behindCar = sameClassCars[behindIdx];

        // fallback por distancia dentro de la clase
        if (!aheadCar || !behindCar) {
          const validClassCars = sameClassCars.filter(
            (c) =>
              Number.isFinite(c.pct) &&
              c.pct >= 0 &&
              c.pct <= 1,
          );

          validClassCars.sort((a, b) => a.globalDist - b.globalDist);

          if (!aheadCar) {
            for (const c of validClassCars) {
              if (c.globalDist > myGlobalDist) {
                aheadCar = c;
                break;
              }
            }
          }
          if (!behindCar) {
            for (let i = validClassCars.length - 1; i >= 0; i--) {
              const c = validClassCars[i];
              if (c.globalDist < myGlobalDist) {
                behindCar = c;
                break;
              }
            }
          }
        }
      }

      // 2) Fallback geométrico si aún no tenemos posición de clase fiable
      if (myClassId != null && (!myClassPos || myClassPos <= 0)) {
        const sameClassCars = cars.filter(
          (c) =>
            c.classId === myClassId &&
            Number.isFinite(c.pct) &&
            c.pct >= 0 &&
            c.pct <= 1,
        );

        const validClassCars = [...sameClassCars].sort(
          (a, b) => a.globalDist - b.globalDist,
        );

        if (!aheadCar) {
          for (const c of validClassCars) {
            if (c.globalDist > myGlobalDist) {
              aheadCar = c;
              break;
            }
          }
        }
        if (!behindCar) {
          for (let i = validClassCars.length - 1; i >= 0; i--) {
            const c = validClassCars[i];
            if (c.globalDist < myGlobalDist) {
              behindCar = c;
              break;
            }
          }
        }
      }

      // ---------- baseLapTime con fallback (no esperar vuelta completa) ----------

      // Ritmo de referencia: mediana de las últimas vueltas limpias. La última vuelta puede ser una vuelta de boxes
      // (+30 s) o de bandera amarilla y descuadra los cálculos de "vueltas que quedan" y de tráfico.
      if (!telemetry.IsReplayPlaying?.value?.[0] && myLap !== paceLastLap) {
        paceLastLap = myLap;
        if (myLastLap > 0 && (!(myBestLap > 0) || myLastLap <= myBestLap * 1.06)) {
          paceLaps.push(myLastLap);
          if (paceLaps.length > 5) paceLaps.shift();
        }
      }
      const pace = paceLaps.length > 0 ? [...paceLaps].sort((a, b) => a - b)[Math.floor((paceLaps.length - 1) / 2)] : 0;
      let baseLapTime =
        pace > 0 ? pace :
        myLastLap > 0 ? myLastLap :
        myBestLap > 0 ? myBestLap : 0;

      if (baseLapTime <= 0) {
        // Sin vueltas todavía: la estimación de iRacing para este coche acierta mucho más que una media de 150 km/h
        const estLap = parseFloat(driverInfo.DriverCarEstLapTime);
        if (Number.isFinite(estLap) && estLap > 30 && estLap < 1200) {
          baseLapTime = estLap;
        } else if (trackLengthMeters && trackLengthMeters > 0) {
          // Aprox: 150 km/h de media (41.6 m/s)
          baseLapTime = trackLengthMeters / 41.6;
        } else {
          // fallback global si no tenemos longitud de pista
          baseLapTime = 120; // 2 minutos
        }
      }

      // Gap con CarIdxEstTime (misma clase) o, si no hay dato, % de vuelta * tiempo de vuelta.
      const myEstTime = carIdxEstTime[driverIdx];
      const myEstLap = drivers.find((d) => d.CarIdx === driverIdx)?.CarClassEstLapTime;
      const gapSecondsFor = (target, dPct) =>
        target
          ? relativeGapSeconds({
              dPct,
              myEst: myEstTime,
              otherEst: target.est,
              lapRef: myEstLap > 0 ? myEstLap : baseLapTime,
              fallbackLap: baseLapTime,
              sameClass: target.classId === myClassId,
            })
          : null;

      const norm = (x) => {
        let r = x % 1;
        if (r < 0) r += 1;
        return r;
      };

      const myPosOnLap = norm(myPct);

      const computeGapSeconds = (target) => {
        if (!target || baseLapTime <= 0 || !Number.isFinite(target.pct)) {
          return null;
        }
        const tPos = norm(target.pct);
        let diff = tPos - myPosOnLap;
        if (diff > 0.5) diff -= 1;
        if (diff < -0.5) diff += 1;
        return gapSecondsFor(target, diff);
      };

      const aheadGapSeconds = computeGapSeconds(aheadCar);
      const behindGapSeconds = computeGapSeconds(behindCar);

      const computeDeltaLastToMe = (target) => {
        if (!target || myLastLap <= 0 || target.lastLap <= 0) return null;
        return myLastLap - target.lastLap;
      };

      const aheadDeltaLastToMe = computeDeltaLastToMe(aheadCar);
      const behindDeltaLastToMe = computeDeltaLastToMe(behindCar);

      relative = {
        myPosition: computedMyPos > 0 ? computedMyPos : myClassPos > 0 ? myClassPos : null,
        ahead:
          aheadCar
            ? {
                carNum: aheadCar.carNum,
                driverName: aheadCar.driverName ?? null,
                iRating: aheadCar.iRating ?? null,
                licClass: aheadCar.licClass ?? null,
                safetyRating: aheadCar.safetyRating ?? null,
                licColor: aheadCar.licColor ?? null,
                position: aheadCar.posClass || null,
                classId: aheadCar.classId,
                classPosition: aheadCar.posClass || null,
                gapSeconds: aheadGapSeconds,
                lastLap:
                  aheadCar.lastLap > 0 ? aheadCar.lastLap : null,
                bestLap:
                  aheadCar.bestLap > 0 ? aheadCar.bestLap : null,
                deltaLastToMe: aheadDeltaLastToMe,
              }
            : null,
        behind:
          behindCar
            ? {
                carNum: behindCar.carNum,
                driverName: behindCar.driverName ?? null,
                iRating: behindCar.iRating ?? null,
                licClass: behindCar.licClass ?? null,
                safetyRating: behindCar.safetyRating ?? null,
                licColor: behindCar.licColor ?? null,
                position: behindCar.posClass || null,
                classId: behindCar.classId,
                classPosition: behindCar.posClass || null,
                gapSeconds: behindGapSeconds,
                lastLap:
                  behindCar.lastLap > 0 ? behindCar.lastLap : null,
                bestLap:
                  behindCar.bestLap > 0 ? behindCar.bestLap : null,
                deltaLastToMe: behindDeltaLastToMe,
              }
            : null,
      };

      // ---------- On-Track Relative (solo geometría) ----------

      const onTrackCars = cars.filter(
        (c) =>
          c.idx !== driverIdx &&
          Number.isFinite(c.pct) &&
          c.pct >= 0 && c.pct <= 1,
      );

      const diffPct = (from, to) => {
        let d = to - from;
        if (d > 0.5) d -= 1;
        if (d <= -0.5) d += 1;
        return d;
      };

      let onTrackAhead = null;
      let onTrackBehind = null;
      let bestAheadDiff = Infinity;
      let bestBehindDiff = -Infinity;

      for (const c of onTrackCars) {
        const d = diffPct(myPct, c.pct);

        if (d > 0 && d < bestAheadDiff) {
          bestAheadDiff = d;
          onTrackAhead = c;
        }

        if (d < 0 && d > bestBehindDiff) {
          bestBehindDiff = d;
          onTrackBehind = c;
        }
      }

      const computeGapSecondsOnTrack = (d, target) => gapSecondsFor(target, d);

      const aheadOnTrackGap =
        bestAheadDiff !== Infinity
          ? computeGapSecondsOnTrack(bestAheadDiff, onTrackAhead)
          : null;
      const behindOnTrackGap =
        bestBehindDiff !== -Infinity
          ? computeGapSecondsOnTrack(bestBehindDiff, onTrackBehind)
          : null;

      const computeLapsDiff = (target) => {
        if (!target) return null;
        return (target.lapIdx ?? 0) - myLap;
      };

      const aheadLapsDiff = computeLapsDiff(onTrackAhead);
      const behindLapsDiff = computeLapsDiff(onTrackBehind);

      relativeOnTrack = {
        ahead:
          onTrackAhead
            ? {
                carNum: onTrackAhead.carNum,
                driverName: onTrackAhead.driverName ?? null,
                iRating: onTrackAhead.iRating ?? null,
                licClass: onTrackAhead.licClass ?? null,
                safetyRating: onTrackAhead.safetyRating ?? null,
                licColor: onTrackAhead.licColor ?? null,
                classId: onTrackAhead.classId,
                classPosition: onTrackAhead.posClass || null,
                gapSeconds: aheadOnTrackGap,
                lapsDiff: aheadLapsDiff,
              }
            : null,
        behind:
          onTrackBehind
            ? {
                carNum: onTrackBehind.carNum,
                driverName: onTrackBehind.driverName ?? null,
                iRating: onTrackBehind.iRating ?? null,
                licClass: onTrackBehind.licClass ?? null,
                safetyRating: onTrackBehind.safetyRating ?? null,
                licColor: onTrackBehind.licColor ?? null,
                classId: onTrackBehind.classId,
                classPosition: onTrackBehind.posClass || null,
                gapSeconds: behindOnTrackGap,
                lapsDiff: behindLapsDiff,
              }
            : null,
      };
// --------- Actualizar estado de pit y stint por coche ---------
updatePitAndStintState({
  sessionTime,
  carIdxOnPitRoad,
  carIdxLapCompleted,
  carIdxLapDistPct,
});

// ---------- Standings global (clasificación completa) ----------
const carIdxPosition = telemetry.CarIdxPosition?.value ?? [];

const prevStandings = standings;
standings = [];
const rivalInputs = [];

const carsForStandings = [];
for (let idx = 0; idx < carIdxPosition.length; idx++) {
  const pos = carIdxPosition[idx];
  if (!pos || pos <= 0) continue;

  const lapIdx = carIdxLap[idx] ?? 0;
  const pct = carIdxLapDistPct[idx] ?? 0;
  const totalProgress = lapIdx + pct;

  carsForStandings.push({ idx, pos, totalProgress });
}

// Parrilla de formación / antes de la salida iRacing deja CarIdxPosition en 0 para todos: solo salías tú. Si nadie tiene
// posición, se ordena a los coches que están en el mundo por su progreso en pista (el pole es el más cercano a la línea).
if (carsForStandings.length === 0) {
  const grid = [];
  for (let idx = 0; idx < carIdxLapDistPct.length; idx++) {
    const pct = carIdxLapDistPct[idx];
    const d = drivers.find((x) => x.CarIdx === idx);
    if (!d || d.CarIsPaceCar || d.IsSpectator || !(pct >= 0) || (carIdxTrackSurface[idx] ?? -1) < 0) continue;
    grid.push({ idx, totalProgress: (carIdxLap[idx] ?? 0) + pct });
  }
  // Primero el orden de la clasificación (parrilla real); quien no esté en ella va detrás, por progreso en pista
  const ranks = qualifyGridRanks(session);
  grid.sort((a, b) => {
    const ra = ranks?.get(a.idx), rb = ranks?.get(b.idx);
    if (ra != null && rb != null) return ra - rb;
    if (ra != null) return -1;
    if (rb != null) return 1;
    return b.totalProgress - a.totalProgress;
  });
  grid.forEach((g, i) => carsForStandings.push({ idx: g.idx, pos: i + 1, totalProgress: g.totalProgress }));
}

// Salida de carrera: posiciones parciales → completar con el resto de coches en pista
if (carsForStandings.length > 0) {
  const sessTypeNow = (session?.SessionInfo?.Sessions ?? []).find(
    (x) => x.SessionNum === telemetry.SessionNum?.value?.[0],
  )?.SessionType;
  if (sessTypeNow && /race/i.test(sessTypeNow)) {
    const present = new Set(carsForStandings.map((c) => c.idx));
    const cands = [];
    for (let idx = 0; idx < carIdxLapDistPct.length; idx++) {
      const pct = carIdxLapDistPct[idx];
      if (present.has(idx)) continue;
      const d = drivers.find((x) => x.CarIdx === idx);
      if (!d || d.CarIsPaceCar || d.IsSpectator || !(pct >= 0) || (carIdxTrackSurface[idx] ?? -1) < 0) continue;
      cands.push({ idx, totalProgress: (carIdxLap[idx] ?? 0) + pct });
    }
    if (cands.length) {
      const maxPos = carsForStandings.reduce((m, c) => Math.max(m, c.pos), 0);
      carsForStandings.push(...mergeMissingCars(present, cands, maxPos, qualifyGridRanks(session)));
    }
  }
}

// Tu coche siempre aparece: tras un incidente, reset a boxes o grúa iRacing puede dejar CarIdxPosition en 0
// y entonces desaparecías de la tabla. Se coloca tras el último clasificado, con su progreso real.
if (driverIdx != null && driverIdx >= 0 && !carsForStandings.some((c) => c.idx === driverIdx)
    && (carIdxLapDistPct[driverIdx] ?? -1) >= 0) {
  const maxPos = carsForStandings.reduce((m, c) => Math.max(m, c.pos), 0);
  carsForStandings.push({
    idx: driverIdx, pos: maxPos + 1,
    totalProgress: (carIdxLap[driverIdx] ?? 0) + (carIdxLapDistPct[driverIdx] ?? 0),
  });
}

// ordenar de más adelantado a más atrasado por progreso total
carsForStandings.sort((a, b) => b.totalProgress - a.totalProgress);

// Huecos respecto al líder (P1 oficial) con el tiempo de vuelta del LÍDER, no el del jugador
const leaderEntry = carsForStandings.find((c) => c.pos === 1) ?? carsForStandings[0];
const leaderLapTime = leaderEntry
  ? (carIdxLastLapTime[leaderEntry.idx] > 0 ? carIdxLastLapTime[leaderEntry.idx]
    : carIdxBestLapTime[leaderEntry.idx] > 0 ? carIdxBestLapTime[leaderEntry.idx] : baseLapTime)
  : baseLapTime;
const currentSessionType = (session?.SessionInfo?.Sessions ?? []).find(
  (x) => x.SessionNum === telemetry.SessionNum?.value?.[0],
)?.SessionType;
// Posición en vivo (solo carrera en marcha): se reordena por progreso en pista en vez de esperar a la línea de meta
const liveRace = !!currentSessionType && /race/i.test(currentSessionType) && telemetry.SessionState?.value?.[0] === 4;
const livePos = liveRace
  ? livePositions.update(carsForStandings.map((c) => ({
      idx: c.idx, pos: c.pos, lap: carIdxLap[c.idx] ?? -1, pct: carIdxLapDistPct[c.idx] ?? -1,
      valid: (carIdxTrackSurface[c.idx] ?? 0) >= 0,
    })))
  : (livePositions.reset(), null);
const standingsGaps = computeStandingsGaps(
  carsForStandings.map((c) => ({
    idx: c.idx, pos: c.pos, lap: carIdxLap[c.idx] ?? -1, pct: carIdxLapDistPct[c.idx] ?? -1,
    best: carIdxBestLapTime[c.idx] ?? 0,
  })),
  leaderLapTime,
  { byBestLap: !!currentSessionType && !/race/i.test(currentSessionType) },
);

for (const entry of carsForStandings) {
  const { idx, pos } = entry;

  const carNum = carIdxNumberMap[idx] ?? "";
  const classId = carIdxClass[idx] ?? 0;
  const bestLap = carIdxBestLapTime[idx] ?? 0;

  const driver = drivers.find((d) => d.CarIdx === idx);
  const driverName = driver?.UserName ?? String(carNum || `#${idx}`);
  const carModel = driver?.CarPath ?? ""; 

  const gapInfo = standingsGaps.get(idx) ?? { lapsDown: 0, gapSeconds: null, gapLaps: null, refLap: null };
  const lapsDown = gapInfo.lapsDown;
  const gapToLeaderSeconds = gapInfo.gapSeconds;

  // Stint y última parada desde el estado persistente
  const pitState = getOrCreatePitState(idx);
const lapCompleted = carIdxLapCompleted[idx] ?? 0;

let stintLapCount = 0;
if (pitState.stintStartLapCompleted != null) {
  stintLapCount = Math.max(
    0,
    lapCompleted - pitState.stintStartLapCompleted,
  );
}

const lastPitDurationSeconds = pitState.lastPitDurationSeconds ?? null;
const pitStops = pitState.pitStops ?? 0; 
//  indicador en pit usando CarIdxOnPitRoad directamente
const inPit = !!carIdxOnPitRoad[idx];

rivalInputs.push({ carNumber: String(carNum ?? ""), classId, position: pos, stintLapCount, completedStints: pitState.completedStints ?? [], inPit });
standings.push({
  position: livePos?.get(idx) ?? pos,
  officialPosition: pos,
  carNumber: String(carNum ?? ""),
  classId,
  driverName,
  bestLapSeconds: bestLap > 0 ? bestLap : null,
  stintLapCount,
  lastPitDurationSeconds,
  tire: Number.isFinite(carIdxTire[idx]) && carIdxTire[idx] >= 0 ? carIdxTire[idx] : null,
  tireName: tireNameByIndex.get(carIdxTire[idx]) || null,
  gapToLeaderSeconds,
  gapLaps: gapInfo.gapLaps ?? null,
  refLap: gapInfo.refLap ?? null,
  lapsDown,
  pitStops,
  inPit,
  carModel,
  iRating: driver?.IRating > 0 ? driver.IRating : null,
  ...parseLicense(driver), // licClass, safetyRating, licColor
  incidents: idx === driverIdx && myIncidentCount != null && myIncidentCount >= 0 ? myIncidentCount : null, // iRacing no da los de los demás
  penalty: penaltyFromFlags(carIdxSessionFlags[idx] ?? 0),
  flagsRaw: carIdxSessionFlags[idx] ? carIdxSessionFlags[idx] : undefined, // diagnóstico: bits crudos de CarIdxSessionFlags
});


}

// ordenar por posición (en vivo en carrera, oficial en el resto)
standings.sort((a, b) => a.position - b.position);
// Frames sueltos sin CarIdxPosition vaciaban la clasificación (parpadeo): se mantiene la anterior hasta 2 s (~8 frames).
if (!standings.length && prevStandings.length && ++emptyStandingsFrames <= 8) standings = prevStandings;
else if (standings.length) emptyStandingsFrames = 0;


          // ---------- Pit Clear Air (estrategia de parada limpia) ----------

    // 1) Calcular info de fuel/carrera para el filtro
    const lapsRemainForRace =
      typeof sessionLapsRemainEx === "number" && sessionLapsRemainEx > 0
        ? sessionLapsRemainEx
        : null;

    let maxStintLapsFromFull = null;

    if (fuelMax && fuelMax > 0 && fuelLevel > 0 && baseLapTime > 0) {
      const lapsDone = lapCompleted || lap || 0;

      if (lapsDone >= 2) {
        const fuelUsedSoFar = (fuelMax || fuelLevel) - fuelLevel;
        const fuelPerLapApprox =
          fuelUsedSoFar > 0 ? fuelUsedSoFar / lapsDone : null;

        if (fuelPerLapApprox && fuelPerLapApprox > 0) {
          maxStintLapsFromFull = fuelMax / fuelPerLapApprox;
        }
      }

      if (!maxStintLapsFromFull || maxStintLapsFromFull <= 0) {
        maxStintLapsFromFull = 30; // fallback genérico
      }
    }

    // Pérdida de parada: la medida en tus propias paradas; mientras no haya ninguna, la estimada
    const measuredPitLoss = pitLossTracker.update({
      onPitRoad: !!carIdxOnPitRoad[driverIdx],
      sessionTime,
      lapDistPct: myPct,
      baseLapTime,
      fuelLevel,
      // garaje, replay o coche fuera del mundo: CarIdxOnPitRoad no es fiable
      inWorld: !telemetry.IsReplayPlaying?.value?.[0] && !telemetry.IsInGarage?.value?.[0] && (carIdxTrackSurface[driverIdx] ?? -1) >= 0,
    });
    const pitLossSeconds = measuredPitLoss ?? pitStrategyParams.pitDeltaSeconds;

    // Plan de combustible y de parada: una sola fórmula para el widget de combustible y el pit clear air.
    // Consumo: el del cliente (vueltas válidas) si lo hay; si no, el medido en pista desde media vuelta.
    // En carrera no se mide antes de la bandera verde: la vuelta de formación es lenta y bajaba el consumo medido
    // (1,67 L/v tras la primera vuelta frente a 2,17 reales), con lo que el plan de parada salía varias vueltas tarde.
    const sessState = telemetry.SessionState?.value?.[0] ?? null;
    const preGreenRace = sessState != null && sessState < 4 && /race/i.test(
      (session?.SessionInfo?.Sessions ?? []).find((x) => x.SessionNum === telemetry.SessionNum?.value?.[0])?.SessionType ?? "");
    const measuredFuelPerLap = fuelModel.update({
      fuelLevel, lap: myLap, lapDistPct: myPct, onPitRoad: !!carIdxOnPitRoad[driverIdx],
      inWorld: !preGreenRace && !telemetry.IsReplayPlaying?.value?.[0] && !telemetry.IsInGarage?.value?.[0] && (carIdxTrackSurface[driverIdx] ?? -1) >= 0,
    });
    ({ timeWasRunning, timeExpired } = updateTimeLatch(
      { timeWasRunning, timeExpired },
      { timeRemain: sessionTimeRemain, sessionState: telemetry.SessionState?.value?.[0] ?? null, replay: !!telemetry.IsReplayPlaying?.value?.[0] },
    ));
    {
      const lc = leaderEntry && leaderEntry.idx !== driverIdx ? cars.find((c) => c.idx === leaderEntry.idx) : null;
      leaderState = updateLeaderFinished(leaderState, {
        timeExpired, leaderPct: lc?.pct ?? null, sessionState: telemetry.SessionState?.value?.[0] ?? null,
      });
    }
    // bandera a cuadros ya mostrada a mi coche tras agotarse el reloj: he terminado
    const iFinished = timeExpired && (sessionFlags & 0x1) === 1;
    // Histórico circuito+coche: récords y consumo (semilla si aún no hay medida)
    const histCarPath = drivers.find((d) => d.CarIdx === driverIdx)?.CarPath ?? "";
    const histKey = historyKey(weekend.TrackName ?? "", histCarPath);
    const histKind = sessionKind(
      (session?.SessionInfo?.Sessions ?? []).find((x) => x.SessionNum === telemetry.SessionNum?.value?.[0])?.SessionType,
    );
    if (carIdxOnPitRoad[driverIdx]) histLapHadPit = true;
    if (histKey && !telemetry.IsReplayPlaying?.value?.[0]) {
      if (histLapSeen == null) histLapSeen = lapCompleted;
      else if (lapCompleted > histLapSeen) {
        histLapSeen = lapCompleted;
        if (!histLapHadPit && lastLapTime > 0) {
          history.recordMeta(histKey, {
            track: weekend.TrackDisplayName ?? weekend.TrackName,
            car: drivers.find((d) => d.CarIdx === driverIdx)?.CarScreenName,
            tank: fuelMax,
          });
          history.recordLap(histKey, histKind, lastLapTime);
          if (fuelModel.lapsMeasured >= 3 && measuredFuelPerLap != null) history.recordFuel(histKey, measuredFuelPerLap);
          history.save();
        }
        histLapHadPit = false;
      }
    }
    histEntry = history.get(histKey);
    const histFuel = histEntry?.fuelPerLap ?? null;
    // Pérdida de parada por circuito y coche: la medida en una carrera sirve de semilla en la siguiente
    // (hasta ahora siempre se partía de 32 s por defecto; en Red Bull Ring + BMW M8 GTE salieron 21,5 s reales).
    if (histKey && !telemetry.IsReplayPlaying?.value?.[0]) {
      if (pitLossTracker.stops > pitLossStopsSaved && pitLossTracker.lastLoss != null) {
        pitLossStopsSaved = pitLossTracker.stops;
        history.recordPitLoss(histKey, { loss: pitLossTracker.lastLoss, liters: pitLossTracker.lastLiters, rate: pitLossTracker.fuelRate });
        history.save();
        histEntry = history.get(histKey);
      } else if (pitLossSeededKey !== histKey) {
        pitLossSeededKey = histKey;
        const pl = histEntry?.pitLoss;
        if (pl && pitLossTracker.stops === 0) pitLossTracker.seed(pl);
      }
    }
    // Con menos de una vuelta medida (p. ej. vuelta de formación, a ritmo lento) el consumo medido engaña:
    // si hay histórico de este circuito y coche se usa ese hasta tener una vuelta completa.
    const useMeasured = measuredFuelPerLap != null && (fuelModel.lapsMeasured >= 1 || histFuel == null);
    const fpl = pitStrategyParams.fuelPerLap ?? (useMeasured ? measuredFuelPerLap : null) ?? histFuel;
    const fplSource = pitStrategyParams.fuelPerLap != null ? "laps" : useMeasured ? "measured" : histFuel != null ? "history" : null;
    const pitPct = Number(driverInfo.DriverPitTrkPct);
    // en replay el combustible vale 0: no hay plan que calcular
    const plan = fpl > 0 && fuelMax > 0 && !telemetry.IsReplayPlaying?.value?.[0]
      ? computeFuelPlan({
          fuelLevel, fuelPerLap: fpl, fuelCapacity: fuelMax, myLap, myPct,
          pitPct: Number.isFinite(pitPct) ? pitPct : null,
          safetyLaps: pitStrategyParams.safetyLaps,
          lapsRemain: sessionLapsRemainEx, timeRemain: sessionTimeRemain, lapTime: baseLapTime, timeExpired, finished: iFinished,
          wasNoStop: lastPlanStatus === "no-stop",
          leader: (() => {
            if (!leaderEntry || leaderEntry.idx === driverIdx || leaderState.finished) return null;
            const lc = cars.find((c) => c.idx === leaderEntry.idx);
            const lt = carIdxBestLapTime[leaderEntry.idx] > 0 ? carIdxBestLapTime[leaderEntry.idx] : carIdxLastLapTime[leaderEntry.idx];
            return lc && Number.isFinite(lc.pct) && lc.pct >= 0 && lt > 0 ? { pct: lc.pct, lapTime: lt } : null;
          })(),
        })
      : null;
    const windowInfo = plan?.window ?? null;
    lastPlanStatus = plan?.status ?? null;
    {
      const lc = leaderEntry && leaderEntry.idx !== driverIdx ? cars.find((c) => c.idx === leaderEntry.idx) : null;
      const lt = lc ? (carIdxBestLapTime[lc.idx] > 0 ? carIdxBestLapTime[lc.idx] : carIdxLastLapTime[lc.idx]) : 0;
      const fi = lc && !leaderState.finished && Number.isFinite(lc.pct) && lt > 0
        ? finishInfo({ lapsRemain: sessionLapsRemainEx, timeRemain: sessionTimeRemain, lapTime: baseLapTime, myPct, timeExpired, leader: { pct: lc.pct, lapTime: lt } })
        : null;
      raceFinish = leaderEntry && leaderEntry.idx !== driverIdx
        ? { leaderCarNumber: carIdxNumberMap[leaderEntry.idx] ?? "", leaderClassId: carIdxClass[leaderEntry.idx] ?? 0,
            sameClass: (carIdxClass[leaderEntry.idx] ?? 0) === (carIdxClass[driverIdx] ?? 0),
            extraLap: fi?.extraLap ?? false, leaderFinished: leaderState.finished }
        : null;
    }
    if (plan) {
      const firstPass = windowInfo?.passes?.[0];
      const fuelAtPit = firstPass ? Math.max(0, fuelLevel - firstPass.lapsToPit * fpl) : fuelLevel;
      fuelPlan = {
        perLap: fpl, perLapSource: fplSource, status: plan.status, stops: plan.stops, stintLaps: plan.stintLaps,
        litersToAdd: plan.litersToAdd,
        litersNextStop: plan.litersToAdd == null ? null : Math.min(plan.litersToAdd, Math.max(0, fuelMax - fuelAtPit)),
        windowStartLap: windowInfo?.startLap ?? null, windowEndLap: windowInfo?.endLap ?? null,
        remainingLaps: plan.remainingLaps,
        saving: fuelSaving({ fuelLevel, fuelPerLap: fpl, remaining: plan.remainingLaps ?? 0, stops: plan.stops ?? 0 }),
      };
      const myLapNow = telemetry.Lap?.value?.[0] ?? 0;
      rivalPits = estimateRivalStops({
        rows: rivalInputs,
        myCarNumber: carIdxNumberMap[driverIdx] ?? "",
        myClassId: carIdxClass[driverIdx] ?? 0,
        myStintLaps: fpl > 0 && fuelMax > 0 ? fuelMax / fpl : null,
        lapsToWindowStart: windowInfo?.startLap != null ? windowInfo.startLap - myLapNow : null,
        lapsToWindowEnd: windowInfo?.endLap != null ? windowInfo.endLap - myLapNow : null,
      });
    } else {
      rivalPits = null;
      fuelPlan = { perLap: fpl ?? null, perLapSource: fplSource, status: "unknown", stops: null, stintLaps: [], litersToAdd: null, litersNextStop: null, windowStartLap: null, windowEndLap: null, remainingLaps: null };
    }

    if (windowInfo && windowInfo.passes.length > 0 && (windowInfo.status === "window" || windowInfo.status === "extra-stop" || windowInfo.status === "critical")) {
      const remaining = plan?.remainingLaps ?? 0;
      const passes = buildPitPasses({
        passes: windowInfo.passes, status: windowInfo.status, fuelLevel, fuelPerLap: fpl, fuelCapacity: fuelMax,
        remaining, safetyLaps: pitStrategyParams.safetyLaps,
        lossFor: (liters) => pitLossTracker.lossFor(liters) ?? pitStrategyParams.pitDeltaSeconds,
      });
      pitClearAir = computePitClearAirSuggestion({
        myLap, myPct, cars, myIdx: driverIdx, baseLapTime,
        pitPct: Number.isFinite(pitPct) ? pitPct : null,
        passes,
        pitDeltaSeconds: pitLossSeconds,
        clearAirSeconds: pitStrategyParams.clearAirSeconds,
      });
      pitClearAir.windowStatus = windowInfo.status;
      pitClearAir.windowStartLap = passes[0].lap;
      pitClearAir.windowEndLap = passes.at(-1).lap;
      pitClearAir.litersNeeded = passes[0].liters; // lo que se repostaría en la primera parada válida
      // consumo aún poco fiable: medido sobre menos de una vuelta
      pitClearAir.fuelEstimateLow = fplSource === "measured" && fuelModel.lapsMeasured < 1;
      pitClearAir.pitLossSeconds = pitLossSeconds;
      pitClearAir.pitLossMeasured = pitLossTracker.stops > 0;
      pitClearAir = pitDecision.stabilize(pitClearAir, { lapsToNextPit: passes[0].lapsToPit });
    } else if (windowInfo && windowInfo.status === "no-stop") {
      pitDecision.reset();
      pitClearAir = { suggestedLap: null, options: [], nowScore: null, nowNearest: null, windowStatus: "no-stop",
        windowStartLap: null, windowEndLap: null, pitLossSeconds, pitLossMeasured: pitLossTracker.stops > 0 };
    } else if (
      pitStrategyParams.pitWindowStartLap != null &&
      pitStrategyParams.pitWindowEndLap != null &&
      pitStrategyParams.pitWindowEndLap >= pitStrategyParams.pitWindowStartLap
    ) {
      // Sin consumo conocido: ventana manual enviada por el cliente
      pitClearAir = computePitClearAirSuggestion({
        myLap,
        myPct,
        cars,
        myIdx: driverIdx,
        baseLapTime,
        pitWindowStartLap: pitStrategyParams.pitWindowStartLap,
        pitWindowEndLap: pitStrategyParams.pitWindowEndLap,
        pitDeltaSeconds: pitLossSeconds,
        lapsRemainForRace,
        maxStintLapsFromFull,
        clearAirSeconds: pitStrategyParams.clearAirSeconds,
      });
      pitClearAir.windowStatus = "window";
      pitClearAir.windowStartLap = pitStrategyParams.pitWindowStartLap;
      pitClearAir.windowEndLap = pitStrategyParams.pitWindowEndLap;
      pitClearAir.pitLossSeconds = pitLossSeconds;
      pitClearAir.pitLossMeasured = pitLossTracker.stops > 0;
    }



      carsCompact = cars
        .filter((c) => Number.isFinite(c.pct) && c.pct >= 0)
        .map((c) => [c.carNum ?? null, Math.round(c.pct * 10000) / 10000, Number.isFinite(c.speed) ? Math.round(c.speed * 10) / 10 : null, c.surface ?? null, c.classId ?? null, c.onPit ? 1 : 0]);

      // ---------- Yellow Warning (bandera amarilla / debris + coche incidente) ----------
      yellowWarning = yellowTracker.update({
        sessionFlags,
        cars,
        myIdx: driverIdx,
        myPct,
        mySpeed: telemetry.Speed?.value?.[0] ?? carSpeeds[driverIdx] ?? 0,
        trackLengthMeters,
        baseLapTime,
        sessionTime,
      });
      fastTraffic = computeFastTraffic({
        myIdx: driverIdx, myClassId: carIdxClass[driverIdx] ?? null, myLap, myPct, myPace: baseLapTime, cars,
      });
      // Bandera azul real de iRacing (bit 0x20) aunque no haya un coche identificado
      if (!fastTraffic && sessionFlags != null && (sessionFlags & 0x20)) {
        fastTraffic = { carNum: null, classId: null, gapSeconds: null, catchInSeconds: 0, count: 1, lapping: true, sameClass: true, blueFlag: true };
      }
      rejoinRaw = telemetry.IsReplayPlaying?.value?.[0] || telemetry.IsInGarage?.value?.[0] ? null : computeRejoin({
        mySurface: carIdxTrackSurface[driverIdx] ?? -1,
        myOnPitRoad: !!carIdxOnPitRoad[driverIdx],
        myPct,
        trackLengthM: trackLengthMeters,
        cars,
        myIdx: driverIdx,
        fallbackSpeedMs: trackLengthMeters && baseLapTime > 0 ? trackLengthMeters / baseLapTime : undefined,
      });
    }

    const bestLapTime = driverIdx >= 0 && carIdxBestLapTime[driverIdx] > 0
      ? carIdxBestLapTime[driverIdx]
      : null;

    // Sin clientes conectados (y sin grabación en curso) no merece la pena serializar ni enviar nada
    if (wss.clients.size === 0 && !diag.recorder) return;

    const carVars = {};
    for (const name of CAR_VARS) {
      const v = telemetry[name]?.value?.[0];
      if (v !== undefined) carVars[name] = typeof v === "boolean" ? v : Number(v);
    }
    const carData = carTracker.update({
      vars: carVars,
      sessionTime,
      lap,
      lapDistPct: telemetry.LapDistPct?.value?.[0] ?? -1,
      onPitRoad: !!telemetry.OnPitRoad?.value?.[0],
      inWorld: !telemetry.IsReplayPlaying?.value?.[0] && !telemetry.IsInGarage?.value?.[0] && (carIdxTrackSurface[driverIdx] ?? -1) >= 0,
      sectorStarts: (session?.SplitTimeInfo?.Sectors ?? []).map((s) => s.SectorStartPct).filter(Number.isFinite),
      rpmInfo: {
        idle: Number(driverInfo.DriverCarIdleRPM) || null, first: Number(driverInfo.DriverCarSLFirstRPM) || null,
        shift: Number(driverInfo.DriverCarSLShiftRPM) || null, last: Number(driverInfo.DriverCarSLLastRPM) || null,
        blink: Number(driverInfo.DriverCarSLBlinkRPM) || null, redline: Number(driverInfo.DriverCarRedLine) || null,
      },
    });

    const payload = JSON.stringify({
  fuelLevel,
  lap,
  lapCompleted,
  lastLapTime,
  bestLapTime,
  sessionTimeRemain,
  sessionLapsRemainEx,
  fuelMax,
  sessionKey,
  onPitRoad: !!telemetry.OnPitRoad?.value?.[0],
  isInGarage: !!telemetry.IsInGarage?.value?.[0],
  isReplayPlaying: !!telemetry.IsReplayPlaying?.value?.[0],
  lapDistPct: telemetry.LapDistPct?.value?.[0] ?? null,
  sessionFlags,
  airTemp,
  trackTemp,
  speedMs: telemetry.Speed?.value?.[0] ?? null,
  engineWarnings: telemetry.EngineWarnings?.value?.[0] ?? 0,
  relative,
  relativeOnTrack,
  classColorIndexById,
  classNames,
  cars: carsCompact,
  pitHelper: computePitHelper({
    onPitRoad: !!carIdxOnPitRoad[driverIdx] && !telemetry.IsInGarage?.value?.[0],
    speedMs: telemetry.Speed?.value?.[0] ?? 0,
    limitKph: parsePitLimitKph(weekend.TrackPitSpeedLimit),
    engineWarnings: telemetry.EngineWarnings?.value?.[0] ?? 0,
    myPct: telemetry.LapDistPct?.value?.[0] ?? -1,
    pitPct: Number(driverInfo.DriverPitTrkPct),
    trackLengthM: trackLengthMeters,
  }),
  weather: (() => {
    const precip = telemetry.Precipitation?.value?.[0] ?? 0;
    const wetness = telemetry.TrackWetness?.value?.[0] ?? 1;
    const skies = telemetry.Skies?.value?.[0] ?? 0;
    const w = weatherTracker.update({ precip, wetness, skies, rainChance: rainChance ?? 0 });
    return {
      state: w.state, event: w.event, precip, wetness, skies,
      humidity: telemetry.RelativeHumidity?.value?.[0] ?? null,
      windKph: telemetry.WindVel?.value?.[0] != null ? telemetry.WindVel.value[0] * 3.6 : null,
      windDir: telemetry.WindDir?.value?.[0] ?? null,
    };
  })(),
  fuelPlan,
  rivalPits,
  raceFinish,
  raceRunning: /race/i.test((session?.SessionInfo?.Sessions ?? []).find((x) => x.SessionNum === telemetry.SessionNum?.value?.[0])?.SessionType ?? "")
    && telemetry.SessionState?.value?.[0] === 4,
  trackHistory: histEntry ? { best: histEntry.best, fuelPerLap: histEntry.fuelPerLap } : null,
  yellowWarning,
  fastTraffic,
  rejoin: rejoinTracker(rejoinRaw, Date.now()),
  pitService: pitServiceFrom(telemetry.PitSvFuel?.value?.[0], telemetry.PitSvFlags?.value?.[0]),
  pitClearAir,
  standings,
  cameraCarNumber,
  playerCarNumber: carIdxNumberMap[driverIdx] ?? null,
  carData,
  trace: trace.snapshot(),
  debugCamera,
  cameraDriver,
  sessionTimeOfDay: telemetry.SessionTimeOfDay?.value?.[0] ?? null,
  sessionTimeTotal: telemetry.SessionTimeTotal?.value?.[0] ?? null,
  sessionLapsTotal: telemetry.SessionLapsTotal?.value?.[0] ?? null,
  sessionElapsed: sessionTime,
  sessionName: ((session?.SessionInfo?.Sessions ?? []).find((x) => x.SessionNum === telemetry.SessionNum?.value?.[0]) ?? {}).SessionName ?? null,
  sessionType: ((session?.SessionInfo?.Sessions ?? []).find((x) => x.SessionNum === telemetry.SessionNum?.value?.[0]) ?? {}).SessionType ?? null,

   //  datos para TrackInfoWidget
  trackName,
  trackLength,
  windSpeed,
  windDirection,
  rainChance,
});


    if (diag.recorder) {
      diag.recorder.write(payload + "\n");
      if (Date.now() - (diag.lastWeatherAt ?? 0) > 60_000) {
        diag.lastWeatherAt = Date.now();
        try {
          diag.recorder.write(JSON.stringify({ _weather: { t: Date.now(), ...weatherDump(session, (n) => safeTelemetryVariable(sdk, n)) } }) + "\n");
        } catch { /* el clima es solo diagnóstico */ }
      }
    }

    wss.clients.forEach((client) => {
      // Cliente lento (p. ej. OBS bloqueado): si ya tiene >1 MB pendiente se salta el envío para no acumular memoria
      if (client.readyState === 1 && client.bufferedAmount < MAX_CLIENT_BACKLOG) {
        client.send(payload);
      }
    });
   } catch (err) {
     // Una excepcion en un tick no debe tumbar el proceso (en Electron corre en el proceso principal)
     const now = Date.now();
     if (now - lastErrorLogAt > 5000) {
       lastErrorLogAt = now;
       console.error("[iFuel] Error en el ciclo de telemetría (se ignora este tick):", err);
     }
   }
  }, BROADCAST_INTERVAL);

  // Muestreador rápido del pedal: no usa waitForData (lee el último valor) y se para solo
  // cuando se cancela el temporizador principal.
  if (typeof sdk.getTelemetryVariable === "function") {
    const fast = setInterval(() => {
      if (timer._destroyed) return clearInterval(fast);
      if (wss.clients.size === 0) return;
      // sin datos recientes (iRacing cargando una sesión, memoria compartida cambiando) no se toca el SDK
      if (Date.now() - lastDataAt > 400) return;
      try {
        trace.push(safeTelemetryVariable(sdk, "ThrottleRaw")?.value?.[0], safeTelemetryVariable(sdk, "BrakeRaw")?.value?.[0]);
        // Spotter: se envía en el mismo instante en que cambia (no espera al ciclo de 4 Hz)
        const lr = safeTelemetryVariable(sdk, "CarLeftRight")?.value?.[0];
        if (Number.isFinite(lr) && lr !== lastCarLeftRight) {
          lastCarLeftRight = lr;
          diag.recorder?.write(JSON.stringify({ _spotter: { t: Date.now(), carLeftRight: lr } }) + "\n"); // para revisar el spotter en los informes
          const msg = JSON.stringify({ type: "spotter", carLeftRight: lr, t: Date.now() });
          wss.clients.forEach((c) => { if (c.readyState === 1 && c.bufferedAmount < MAX_CLIENT_BACKLOG) c.send(msg); });
        }
      } catch { /* ignorar un fallo puntual de lectura */ }
    }, Math.round(1000 / trace.hz));
    fast.unref?.();
  }

  return timer;
}

// telemetry-server.mjs (solo la parte de abajo)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connectToIRacingWithRetry(control) {
  while (!control.stopped) {
    try {
      if (await control.isSimRunning()) {
        const sdk = await control.createSdk();
        if (!sdk.startSDK()) {
          console.warn("[iFuel] startSDK() devolvió false; se continúa igualmente");
        }
        control.waitingLogged = false;
        console.log("[iFuel] Conectado a iRacing");
        return sdk;
      } else if (!control.waitingLogged) {
        control.waitingLogged = true; // un solo aviso hasta que el sim se abra de nuevo
        console.log("[iFuel] iRacing no está en ejecución; esperando...");
      }
    } catch (err) {
      console.error("[iFuel] Error comprobando iRacing:", err);
    }
    await sleep(5000); // reintenta cada 5s
  }
  return null;
}

async function startTelemetryServer(options = {}) {
  const host = options.host || WS_HOST;
  const port = options.port || WS_PORT;
  const pathWs = options.path || WS_PATH;

  loadClassMapFromDisk_init(options.dataDir);

  // N3: con staticDir se sirve la app por HTTP en el mismo puerto (widgets como fuente de navegador de OBS)
  const httpServer = options.staticDir
    ? http.createServer(createStaticHandler(options.staticDir, { allowedHosts: new Set([`127.0.0.1:${port}`, `localhost:${port}`]) }))
    : null;
  const wss = new WebSocketServer({
    ...(httpServer ? { server: httpServer } : { host, port }),
    path: pathWs,
    maxPayload: MAX_MESSAGE_BYTES, // rechaza mensajes grandes antes de bufferizarlos
    // Rechazo en el propio handshake (HTTP 403) para orígenes no permitidos.
    // Sin Origin (clientes no-navegador en localhost) se admite, como antes.
    verifyClient: ({ origin }) => !origin || allowedOrigins.has(origin),
  });

  // Estado de conexion con iRacing, para poder parar/reiniciar el servidor de forma limpia
  // Estado compartido con el bucle para diagnóstico (SDK actual, sesión y grabador)
  const diag = { sdk: null, session: null, recorder: null };

  const control = {
    stopped: false,
    sdk: null,
    timer: null,
    finishLoop: null,
    isSimRunning: options.isSimRunning || defaultIsSimRunning,
    createSdk: options.createSdk || defaultCreateSdk,
    simClosedCheckMs: options.simClosedCheckMs ?? SIM_CLOSED_CHECK_MS,
    history: createTrackHistory(options.dataDir ? path.join(options.dataDir, "trackHistory.json") : null),
  };

  // El origen de desarrollo (Vite) solo se admite si no se indica lo contrario
  const allowedOrigins = new Set(["file://", "app://ifuel"]);
  if (options.dev !== false) allowedOrigins.add("http://localhost:5173");
  if (httpServer) { allowedOrigins.add(`http://127.0.0.1:${port}`); allowedOrigins.add(`http://localhost:${port}`); }
  if (httpServer) httpServer.listen(port, host);

  wss.on("connection", (ws, request) => {
    console.log("[iFuel] Nuevo cliente conectado a iFuel WS");

    const origin = request.headers.origin;

if (origin && !allowedOrigins.has(origin)) {
  console.warn("[iFuel] Origin no permitido en WS:", origin);
  ws.close(1008, "Origin not allowed");
  return;
}


    ws.on("message", (data) => {
      if (data.length > MAX_MESSAGE_BYTES) {
        console.warn("[iFuel] Mensaje WS demasiado grande, cerrando conexión");
        ws.close(1009, "Message too big");
        return;
      }

      let msg;
      try {
        msg = JSON.parse(data.toString("utf8"));
      } catch {
        console.warn("[iFuel] Mensaje WS JSON inválido");
        ws.close(1003, "Invalid JSON");
        return;
      }

      if (!msg || typeof msg !== "object") {
        ws.close(1003, "Invalid message");
        return;
      }

      switch (msg.type) {
        case "updatePitStrategy": {
          const { pitWindowStartLap, pitWindowEndLap, pitDeltaSeconds, fuelPerLap, safetyLaps, clearAirSeconds } = msg;
          const next = { ...pitStrategyParams };

          if (fuelPerLap !== undefined) {
            if (fuelPerLap !== null && (typeof fuelPerLap !== "number" || !Number.isFinite(fuelPerLap) || fuelPerLap <= 0 || fuelPerLap > 1000)) {
              console.warn("[iFuel] updatePitStrategy: fuelPerLap inválido");
              return;
            }
            next.fuelPerLap = fuelPerLap;
          }
          if (safetyLaps !== undefined) {
            if (typeof safetyLaps !== "number" || !Number.isFinite(safetyLaps) || safetyLaps < 0 || safetyLaps > 10) {
              console.warn("[iFuel] updatePitStrategy: safetyLaps inválido");
              return;
            }
            next.safetyLaps = safetyLaps;
          }
          if (clearAirSeconds !== undefined) {
            if (typeof clearAirSeconds !== "number" || !Number.isFinite(clearAirSeconds) || clearAirSeconds < 0.5 || clearAirSeconds > 10) {
              console.warn("[iFuel] updatePitStrategy: clearAirSeconds inválido");
              return;
            }
            next.clearAirSeconds = clearAirSeconds;
          }
          if (pitDeltaSeconds !== undefined) {
            if (typeof pitDeltaSeconds !== "number" || !Number.isFinite(pitDeltaSeconds) || pitDeltaSeconds <= 0 || pitDeltaSeconds > 600) {
              console.warn("[iFuel] updatePitStrategy: pitDeltaSeconds inválido");
              return;
            }
            next.pitDeltaSeconds = pitDeltaSeconds;
          }
          if (pitWindowStartLap !== undefined || pitWindowEndLap !== undefined) {
            if (
              typeof pitWindowStartLap !== "number" || typeof pitWindowEndLap !== "number" ||
              !Number.isFinite(pitWindowStartLap) || !Number.isFinite(pitWindowEndLap) ||
              pitWindowStartLap < 1 || pitWindowEndLap < pitWindowStartLap || pitWindowEndLap - pitWindowStartLap > 100
            ) {
              console.warn("[iFuel] updatePitStrategy: rango inválido");
              return;
            }
            next.pitWindowStartLap = pitWindowStartLap;
            next.pitWindowEndLap = pitWindowEndLap;
          }
          pitStrategyParams = next;
          break;
        }

        default:
          // ignorar mensajes desconocidos
          break;
      }
    });

    ws.on("error", (err) => {
      console.error("[iFuel] Error en conexión WS cliente:", err);
    });
  });

  wss.on("listening", () => {
    console.log(
      `[iFuel] Servidor WS iFuel en ws://${host}:${port}${pathWs}`,
    );
  });

  wss.on("error", (err) => {
    console.error("Error en WebSocketServer:", err);
    if (err && err.code === "EADDRINUSE") {
      // El puerto ya esta ocupado (otra instancia): no tiene sentido seguir leyendo del sim
      control.stopped = true;
      if (control.finishLoop) control.finishLoop();
    }
  });

  // Bucle de conexion con iRacing: conecta, procesa ticks y, si el sim se cierra, vuelve a esperar
  const runConnectionLoop = async () => {
    while (!control.stopped) {
      const sdk = await connectToIRacingWithRetry(control);
      if (!sdk) break;
      control.sdk = sdk;

      await new Promise((resolve) => {
        control.finishLoop = resolve;
        try {
          control.timer = startTelemetryLoop(sdk, wss, {
            isSimRunning: control.isSimRunning,
            simClosedCheckMs: control.simClosedCheckMs,
            diag,
            history: control.history,
            onSimClosed: () => {
              console.log("[iFuel] iRacing se ha cerrado; esperando para reconectar...");
              resolve();
            },
          });
        } catch (err) {
          console.error("[iFuel] Error arrancando el telemetry loop:", err);
          resolve();
        }
      });

      if (control.timer) clearInterval(control.timer);
      control.timer = null;
      control.finishLoop = null;
      // El SDK parado no se debe volver a leer (volcados, estado): en iRacing real la lectura de la memoria
      // compartida ya liberada puede cerrar el proceso de golpe. Se suelta ANTES de pararlo.
      diag.sdk = null;
      try {
        sdk.stopSDK();
      } catch {
        /* ignorar */
      }
      control.sdk = null;
      if (!control.stopped) await sleep(1000);
    }
  };

  runConnectionLoop().catch((err) => {
    console.error("[iFuel] Error en el bucle de conexión con iRacing:", err);
  });

  // Parada limpia: corta el bucle, libera el SDK y cierra el servidor WS
  const startRecording = (dir) => {
    if (diag.recorder) return diag.recorder.file;
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `ifuel-${timestamp()}.jsonl.gz`);
    diag.recorder = openRecorder(file);
    diag.recorder.write(
      JSON.stringify({ _meta: { startedAt: new Date().toISOString(), format: "un payload de iFuel por línea (~4 Hz)" } }) + "\n",
    );
    return file;
  };

  const stopRecording = async () => {
    const recorder = diag.recorder;
    diag.recorder = null;
    if (!recorder) return null;
    await recorder.close();
    return recorder.file;
  };

  // Volcado puntual de datos crudos del SDK. No incluye nombres ni IDs de pilotos.
  const saveSnapshot = (dir) => {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `ifuel-sdk-snapshot-${timestamp()}.json`);
    const session = diag.session ?? {};
    const sessionNum = (diag.sdk ? safeTelemetryVariable(diag.sdk, "SessionNum") : null)?.value?.[0];
    const telemetry = {};
    for (const name of SNAPSHOT_VARS) {
      const variable = diag.sdk ? safeTelemetryVariable(diag.sdk, name) : null;
      telemetry[name] = variable ? Array.from(variable.value ?? []).slice(0, 64) : null;
    }
    const snapshot = {
      _meta: { takenAt: new Date().toISOString(), sdkConnected: !!diag.sdk, sessionNum },
      weekendInfo: pick(session.WeekendInfo, [
        "TrackName", "TrackDisplayName", "TrackLength", "TrackLengthOfficial", "SeriesID",
        "SeasonID", "SessionID", "SubSessionID", "EventType", "Category", "NumCarClasses",
      ]),
      weather: weatherDump(session, (n) => (diag.sdk ? safeTelemetryVariable(diag.sdk, n) : null)),
      // diagnóstico de la parrilla: de dónde sale el orden de salida
      grid: {
        qualifyResults: (session.QualifyResultsInfo?.Results ?? []).slice(0, 80).map((r) => ({ CarIdx: r.CarIdx, Position: r.Position, ClassPosition: r.ClassPosition })),
        sessions: (session.SessionInfo?.Sessions ?? []).map((x) => ({
          SessionNum: x.SessionNum, SessionType: x.SessionType,
          ResultsPositions: (x.ResultsPositions ?? []).slice(0, 80).map((r) => ({ CarIdx: r.CarIdx, Position: r.Position })),
        })),
      },
      driverInfo: pick(session.DriverInfo, [
        "DriverCarIdx", "DriverCarFuelKgPerLtr", "DriverCarFuelMaxLtr", "DriverCarMaxFuelPct",
        "DriverCarEstLapTime", "DriverPitTrkPct", "DriverCarVersion",
      ]),
      session: pick(
        (session.SessionInfo?.Sessions ?? []).find((x) => x.SessionNum === sessionNum),
        ["SessionNum", "SessionType", "SessionName", "SessionLaps", "SessionTime"],
      ),
      telemetry,
    };
    fs.writeFileSync(file, JSON.stringify(snapshot, null, 2));
    return file;
  };

  const stop = async () => {
    control.stopped = true;
    diag.sdk = null; // nadie debe leer el SDK mientras se para
    await stopRecording();
    if (control.timer) clearInterval(control.timer);
    if (control.finishLoop) control.finishLoop();
    try {
      if (control.sdk) control.sdk.stopSDK();
    } catch {
      /* ignorar */
    }
    for (const client of wss.clients) client.terminate();
    await new Promise((resolve) => wss.close(() => resolve()));
    if (httpServer) { httpServer.closeAllConnections?.(); await new Promise((resolve) => httpServer.close(() => resolve())); }
  };

  const isSdkConnected = () => !!diag.sdk;
  const flushRecording = () => { diag.recorder?.flush?.(); };

  // Órdenes de boxes del ingeniero (solo por IPC desde la app; el WebSocket no las acepta)
  const pitCommand = (cmd) => sendPitCommand(diag.sdk, cmd);

  return { stop, startRecording, stopRecording, saveSnapshot, isSdkConnected, flushRecording, pitCommand };
}

export { startTelemetryServer, probeSimRunning, TELEMETRY_VARS, SNAPSHOT_VARS };

// Arranque manual: `npm run telemetry` (node telemetry-server.mjs). Electron lo importa y
// lo arranca él mismo, así que esto solo se ejecuta si el archivo es el punto de entrada.
// (pathToFileURL: la comparación con import.meta.url también funciona con rutas de Windows)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startTelemetryServer()
    .then((server) => {
      const shutdown = () => {
        server.stop().finally(() => process.exit(0));
      };
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
    })
    .catch((err) => {
      console.error("Error en telemetry-server:", err);
      process.exit(1);
    });
}
