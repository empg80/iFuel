// electron/preload.cjs
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("ifuelOverlay", {
  /**
   * Suscribe un callback a los cambios de estado del overlay.
   * Devuelve una función para desuscribirse.
   */
  onOverlayStateChanged(callback) {
    if (typeof callback !== "function") return () => {};

    const listener = (_event, state) => {
      // Sólo pasamos el payload, nunca el event con sender
      callback(state);
    };

    ipcRenderer.on("overlay-state-changed", listener);

    // devolvemos función para desuscribir
    return () => {
      ipcRenderer.removeListener("overlay-state-changed", listener);
    };
  },

  /**
   * Opcional: obtener el estado completo actual desde React
   * (usa ipcMain.handle('overlay:get-state') en main.cjs).
   */
  /** Ratón sobre un control (botón, selector…) con el overlay en click-through: captura los clics solo ahí. */
  setMouseCapture(capture) {
    ipcRenderer.send("overlay:mouse-capture", !!capture);
  },

  /** Frases del spotter (spotter-frases.json del usuario) y aviso cuando se editan. */
  /** Ingeniero: atajos globales (ingeniero.json), órdenes de boxes a iRacing y cambios del archivo. */
  getEngineerConfig: () => ipcRenderer.invoke("engineer:get-config"),
  historyList: () => ipcRenderer.invoke("history:list"),
  pitCommand: (cmd) => ipcRenderer.invoke("engineer:pit-command", cmd),
  onEngineerCommand(callback) {
    if (typeof callback !== "function") return () => {};
    const listener = (_e, id) => callback(id);
    ipcRenderer.on("engineer:command", listener);
    return () => ipcRenderer.removeListener("engineer:command", listener);
  },
  onEngineerConfig(callback) {
    if (typeof callback !== "function") return () => {};
    const listener = (_e, cfg) => callback(cfg);
    ipcRenderer.on("engineer:config", listener);
    return () => ipcRenderer.removeListener("engineer:config", listener);
  },
  reportEngineer: (p) => ipcRenderer.invoke("engineer:report", p),
  voiceEnsureModel: () => ipcRenderer.invoke("voice:ensure-model"),
  getVoiceStatus: () => ipcRenderer.invoke("voice:get-status"),
  onVoiceStatus(callback) {
    if (typeof callback !== "function") return () => {};
    const listener = (_e, st) => callback(st);
    ipcRenderer.on("voice:status", listener);
    return () => ipcRenderer.removeListener("voice:status", listener);
  },
  onEngineerPtt(callback) {
    if (typeof callback !== "function") return () => {};
    const listener = (_e, p) => callback(p);
    ipcRenderer.on("engineer:ptt", listener);
    return () => ipcRenderer.removeListener("engineer:ptt", listener);
  },
  getSpotterPhrases: () => ipcRenderer.invoke("spotter:get-phrases"),
  onSpotterPhrases(callback) {
    if (typeof callback !== "function") return () => {};
    const listener = (_e, phrases) => callback(phrases);
    ipcRenderer.on("spotter:phrases", listener);
    return () => ipcRenderer.removeListener("spotter:phrases", listener);
  },

  /** Análisis de vueltas desde .ibt */
  ibtList: () => ipcRenderer.invoke("ibt:list"),
  ibtPick: () => ipcRenderer.invoke("ibt:pick"),
  ibtAnalyze: (p, other) => ipcRenderer.invoke("ibt:analyze", p, other ?? null),
  ibtPickMany: () => ipcRenderer.invoke("ibt:pick-many"),
  ibtProfile: (p) => ipcRenderer.invoke("ibt:profile", p),

  getState: () => ipcRenderer.invoke("overlay:get-state"),

  /** Monitores reales dentro de la ventana del overlay (coordenadas de la ventana), síncrono para colocar widgets al cargar. */
  getScreens: () => ipcRenderer.sendSync("overlay:get-screens"),

  /**
   * Opcional: aplicar un patch parcial al estado desde React
   * (usa ipcMain.handle('overlay:update-partial') en main.cjs).
   * Se asume validación fuerte en main.
   */
  updateState(partial) {
    if (typeof partial !== "object" || partial === null) {
      throw new Error("Invalid overlay update payload");
    }
    return ipcRenderer.invoke("overlay:update-partial", partial);
  },
});
