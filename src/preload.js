// 預載腳本：只暴露安全的 IPC 介面給渲染程序
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petApi', {
  getState: () => ipcRenderer.invoke('get-state'),
  saveSettings: (next) => ipcRenderer.invoke('save-settings', next),
  saveGeneratedPet: (dataUrl) => ipcRenderer.invoke('save-generated-pet', dataUrl),
  saveOriginalPet: (dataUrl, type) => ipcRenderer.invoke('save-original-pet', { dataUrl, type }),
  resetImage: () => ipcRenderer.invoke('reset-image'),
  openGenerator: (payload) => ipcRenderer.send('open-generator', payload),
  showContextMenu: () => ipcRenderer.send('show-context-menu'),
  moveWindow: (dx, dy) => ipcRenderer.send('move-window', { dx, dy }),
  triggerAction: (actionId) => ipcRenderer.send('trigger-action-from-settings', actionId),
  onStateUpdated: (callback) => ipcRenderer.on('state-updated', (_e, state) => callback(state)),
  onTriggerAction: (callback) => ipcRenderer.on('trigger-action', (_e, actionId) => callback(actionId)),
  onGeneratorImage: (callback) => ipcRenderer.on('generator-image', (_e, payload) => callback(payload)),
  mediapipeWasmUrl: () => ipcRenderer.invoke('mediapipe-wasm-url'),
  poseModelBuffer: () => ipcRenderer.invoke('pose-model-buffer'),
  sendDanceTransform: (transform) => ipcRenderer.send('dance-transform', transform),
  danceWindowOffset: (x, y) => ipcRenderer.send('dance-window-offset', { x, y }),
  danceEnd: () => ipcRenderer.send('dance-end'),
  onDanceTransform: (callback) => ipcRenderer.on('dance-transform', (_e, t) => callback(t)),
  onDanceEnd: (callback) => ipcRenderer.on('dance-end', () => callback()),
});
