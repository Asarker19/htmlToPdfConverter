const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("pdfConverter", {
  openPage: (url) => ipcRenderer.invoke("open-page-for-conversion", url),
  saveCurrentPage: (screenCapture) =>
    ipcRenderer.invoke("save-current-page-to-pdf", screenCapture)
});
