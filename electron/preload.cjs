const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('OVS_DESKTOP', {
  isDesktop: true,
  openDataDir: () => ipcRenderer.invoke('ovs:open-data-dir'),
  getInfo: () => ipcRenderer.invoke('ovs:get-desktop-info'),
});
