import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
const { isInstalledBuild, createSelfUpdater } = createRequire(import.meta.url)("../electron/selfUpdate.cjs");

test("detecta instalación por el desinstalador junto al exe", () => {
  const ex = (p) => p === "C:\\Users\\k\\AppData\\Local\\Programs\\iFuel\\Uninstall iFuel.exe";
  assert.equal(isInstalledBuild({ execPath: "C:\\Users\\k\\AppData\\Local\\Programs\\iFuel\\iFuel.exe", exists: ex, platform: "win32" }), true);
  assert.equal(isInstalledBuild({ execPath: "D:\\portable\\iFuel.exe", exists: () => false, platform: "win32" }), false);
  assert.equal(isInstalledBuild({ execPath: "/x/iFuel", exists: () => true, platform: "linux" }), false);
});

function fake() {
  const au = new EventEmitter();
  au.calls = 0; au.quit = 0;
  au.checkForUpdates = async () => { au.calls++; };
  au.quitAndInstall = (...a) => { au.quit = a; };
  return au;
}

test("flujo: busca, descarga y queda lista; no vuelve a buscar", async () => {
  const au = fake(); const states = [];
  const u = createSelfUpdater({ autoUpdater: au, onState: (s) => states.push(s) });
  assert.equal(au.autoInstallOnAppQuit, true);
  await u.check({ betas: false });
  assert.equal(au.allowPrerelease, false);
  au.emit("update-available", { version: "0.1.6" });
  au.emit("download-progress", { percent: 41.6 });
  au.emit("update-downloaded", { version: "0.1.6" });
  assert.deepEqual(states.map((s) => s.phase), ["available", "downloading", "ready"]);
  assert.equal(states[1].percent, 42);
  await u.check({ betas: true });
  assert.equal(au.calls, 1);
  assert.equal(states.at(-1).phase, "ready");
  u.installNow();
  assert.deepEqual(au.quit, [true, true]);
});

test("error de red se comunica y permite reintentar", async () => {
  const au = fake(); au.checkForUpdates = async () => { throw new Error("offline"); };
  const states = []; const u = createSelfUpdater({ autoUpdater: au, onState: (s) => states.push(s) });
  await u.check({ betas: true });
  assert.equal(states.at(-1).phase, "error");
  assert.equal(au.allowPrerelease, true);
  au.checkForUpdates = async () => { au.calls++; };
  await u.check({ betas: true });
  assert.equal(au.calls, 1);
});

test("installNow no hace nada sin descarga lista", () => {
  const au = fake(); const u = createSelfUpdater({ autoUpdater: au, onState: () => {} });
  u.installNow();
  assert.equal(au.quit, 0);
});
