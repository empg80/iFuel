const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("tutorial", {
  get: () => ipcRenderer.invoke("tutorial:get"),
  setMic: (n) => ipcRenderer.invoke("tutorial:set-mic", n),
  action: (a) => ipcRenderer.invoke("tutorial:action", a),
});
