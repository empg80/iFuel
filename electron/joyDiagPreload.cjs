const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("joyDiag", { get: () => ipcRenderer.invoke("joydiag:get") });
