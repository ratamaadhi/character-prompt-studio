// Minimal bridge for the spike window; the real app routes this through its existing desktop bridge.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("spike", {
  signIn: provider => ipcRenderer.invoke("sign-in", provider),
  enterCode: code => ipcRenderer.invoke("enter-code", code),
  signOut: () => ipcRenderer.invoke("sign-out"),
  refresh: () => ipcRenderer.invoke("refresh"),
  onUser: callback => ipcRenderer.on("user", (_event, user) => callback(user)),
  onError: callback => ipcRenderer.on("error", (_event, message) => callback(message)),
});
