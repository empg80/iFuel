const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("joyAssign", {
  get: () => ipcRenderer.invoke("joyassign:get"),
  action: (a) => ipcRenderer.invoke("joyassign:action", a),
});
