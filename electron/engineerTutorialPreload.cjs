const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("tutorial", {
  get: () => ipcRenderer.invoke("tutorial:get"),
  action: (a) => ipcRenderer.invoke("tutorial:action", a),
});
