// electron/selfUpdate.cjs
// Actualización automática de la versión INSTALADA (instalador NSIS) con electron-updater y los Releases de GitHub.
// La versión portable (zip) no se actualiza sola: sigue el aviso con enlace de descarga (updateCheck.cjs).
// Seguridad: electron-updater descarga solo del repositorio configurado en `publish` y verifica el SHA-512 de latest.yml.

const path = require("node:path");
const winPath = path.win32;
const fs = require("node:fs");

/** ¿Es una instalación hecha con el instalador? (el instalador deja "Uninstall <nombre>.exe" junto al ejecutable). */
function isInstalledBuild({ execPath = process.execPath, productName = "iFuel", exists = fs.existsSync, platform = process.platform } = {}) {
  if (platform !== "win32") return false;
  // path.win32: la ruta del ejecutable es de Windows aunque el código se pruebe en otro sistema
  return exists(winPath.join(winPath.dirname(execPath), `Uninstall ${productName}.exe`));
}

/**
 * Envuelve el autoUpdater para poder probarlo sin Electron.
 * `onState({ phase, version?, percent?, error? })`: phase = "checking" | "none" | "available" | "downloading" | "ready" | "error".
 */
function createSelfUpdater({ autoUpdater, onState, logger = () => {} }) {
  let busy = false;
  let readyVersion = null;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true; // se instala al cerrar iFuel: nunca interrumpe una carrera
  autoUpdater.autoRunAppAfterInstall = true;
  autoUpdater.allowDowngrade = false;

  autoUpdater.on("checking-for-update", () => onState({ phase: "checking" }));
  autoUpdater.on("update-not-available", () => { busy = false; onState({ phase: "none" }); });
  autoUpdater.on("update-available", (info) => onState({ phase: "available", version: String(info?.version ?? "") }));
  autoUpdater.on("download-progress", (p) => onState({ phase: "downloading", percent: Math.round(Number(p?.percent ?? 0)) }));
  autoUpdater.on("update-downloaded", (info) => {
    busy = false;
    readyVersion = String(info?.version ?? "");
    onState({ phase: "ready", version: readyVersion });
  });
  autoUpdater.on("error", (err) => {
    busy = false;
    logger(`[iFuel] autoUpdater error: ${err?.message ?? err}`);
    onState({ phase: "error", error: String(err?.message ?? err) });
  });

  return {
    /** Busca (y descarga si hay) una versión nueva. Si ya hay una lista para instalar no vuelve a buscar. */
    async check({ betas }) {
      if (readyVersion) { onState({ phase: "ready", version: readyVersion }); return; }
      if (busy) return;
      busy = true;
      autoUpdater.allowPrerelease = !!betas;
      try {
        await autoUpdater.checkForUpdates();
      } catch (err) {
        busy = false;
        onState({ phase: "error", error: String(err?.message ?? err) });
      }
    },
    /** Cierra iFuel e instala ya, en silencio, y lo vuelve a abrir. */
    installNow() {
      if (readyVersion) autoUpdater.quitAndInstall(true, true);
    },
    get readyVersion() { return readyVersion; },
  };
}

module.exports = { isInstalledBuild, createSelfUpdater };
