// 桌面小寵物主程序：透明置頂寵物視窗、設定視窗、系統匣、設定持久化
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

// 內建圖片在 repo 裡以 base64 存放（scripts/prepare-assets.js），啟動時確保已還原
try { require('../scripts/prepare-assets').ensureAssets(); } catch {}

let petWindow = null;
let settingsWindow = null;
let tray = null;

// 預設設定：大小、透明度、自動走動、台詞、自訂動作
const DEFAULT_SETTINGS = {
  size: 180,
  opacity: 1,
  autoWalk: true,
  walkIntervalSec: 20,
  paused: false,
  phrases: ['你好呀！', '摸摸我嘛～', '今天也要加油喔！', '肚子餓了…', '陪我玩一下！', '嘿嘿，被你發現了'],
  recordedDances: [],
  customActions: [
    {
      id: 'demo-hello',
      name: '打招呼範例',
      steps: [
        { type: 'say', text: '哈囉！我是你的小寵物', duration: 1800 },
        { type: 'jump', times: 2, amount: 40 },
        { type: 'spin', times: 1 },
        { type: 'say', text: '請多指教！', duration: 1500 },
      ],
    },
  ],
};

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings() {
  try {
    const raw = fs.readFileSync(settingsPath(), 'utf8');
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

let settings = null;

function saveSettings() {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), 'utf8');
}

function petImagePath() {
  // 使用者換過的圖片存在 userData，否則用內建預設圖
  const custom = settings && settings.customImage;
  if (custom && fs.existsSync(custom)) return custom;
  return path.join(__dirname, '..', 'assets', 'default-pet.png');
}

function statePayload() {
  return { settings, imagePath: petImagePath() };
}

function broadcastState() {
  for (const win of [petWindow, settingsWindow]) {
    if (win && !win.isDestroyed()) win.webContents.send('state-updated', statePayload());
  }
}

function clampToWorkArea(x, y, width, height) {
  const display = screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) });
  const area = display.workArea;
  return {
    x: Math.min(Math.max(Math.round(x), area.x), area.x + area.width - width),
    y: Math.min(Math.max(Math.round(y), area.y), area.y + area.height - height),
  };
}

function createPetWindow() {
  const { workArea } = screen.getPrimaryDisplay();
  const width = 260;
  const height = 300;
  petWindow = new BrowserWindow({
    width,
    height,
    x: workArea.x + workArea.width - width - 40,
    y: workArea.y + workArea.height - height - 10,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  petWindow.setAlwaysOnTop(true, 'screen-saver');
  petWindow.loadFile(path.join(__dirname, 'pet.html'));
  petWindow.on('closed', () => { petWindow = null; });
}

let pendingGeneratorImage = null;

function createSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    if (pendingGeneratorImage) {
      settingsWindow.webContents.send('generator-image', pendingGeneratorImage);
      pendingGeneratorImage = null;
    }
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 860,
    height: 720,
    title: '桌面小寵物設定',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWindow.loadFile(path.join(__dirname, 'settings.html'));
  settingsWindow.webContents.once('did-finish-load', () => {
    if (pendingGeneratorImage && settingsWindow && !settingsWindow.isDestroyed()) {
      settingsWindow.webContents.send('generator-image', pendingGeneratorImage);
      pendingGeneratorImage = null;
    }
  });
  settingsWindow.on('closed', () => { settingsWindow = null; });
}

function triggerAction(actionId) {
  if (petWindow && !petWindow.isDestroyed()) {
    petWindow.show();
    petWindow.webContents.send('trigger-action', actionId);
  }
}

function buildPetMenu() {
  const customItems = (settings.customActions || []).map((action) => ({
    label: action.name,
    click: () => triggerAction(`custom:${action.id}`),
  }));
  return Menu.buildFromTemplate([
    { label: '跳躍', click: () => triggerAction('jump') },
    { label: '旋轉', click: () => triggerAction('spin') },
    { label: '跳舞', click: () => triggerAction('dance') },
    { label: '💃 Whiplash', click: () => triggerAction('whiplash') },
    { label: '走一走', click: () => triggerAction('walk') },
    { label: '睡覺 / 起床', click: () => triggerAction('sleep') },
    ...(customItems.length
      ? [{ type: 'separator' }, { label: '自訂動作', submenu: customItems }]
      : []),
    ...((settings.recordedDances || []).length
      ? [{
        label: '💃 錄製舞蹈',
        submenu: settings.recordedDances.map((dance) => ({
          label: dance.name,
          click: () => triggerAction(`dance-replay:${dance.id}`),
        })),
      }]
      : []),
    { type: 'separator' },
    {
      label: settings.paused ? '繼續走動' : '暫停走動',
      click: () => {
        settings.paused = !settings.paused;
        saveSettings();
        broadcastState();
      },
    },
    { label: '✨ 用圖片生成新寵物…', click: createSettingsWindow },
    { label: '設定…', click: createSettingsWindow },
    { type: 'separator' },
    { label: '關閉小寵物', click: () => app.quit() },
  ]);
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'tray-icon.png'));
  tray = new Tray(icon.resize({ width: 16, height: 16 }));
  tray.setToolTip('桌面小寵物');
  const menu = Menu.buildFromTemplate([
    {
      label: '顯示 / 隱藏寵物',
      click: () => {
        if (!petWindow) return createPetWindow();
        if (petWindow.isVisible()) petWindow.hide();
        else petWindow.show();
      },
    },
    { label: '設定…', click: createSettingsWindow },
    { type: 'separator' },
    { label: '結束', click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => {
    if (petWindow && !petWindow.isDestroyed()) petWindow.show();
  });
}

// ---- IPC ----
ipcMain.handle('get-state', () => statePayload());

ipcMain.handle('save-settings', (_event, next) => {
  settings = { ...settings, ...next };
  saveSettings();
  broadcastState();
  return statePayload();
});

// 把 data URL 圖片寫進 userData 並設為寵物圖（生成圖與原圖共用）
function savePetImageDataUrl(dataUrl, filename) {
  const match = /^data:image\/(png|jpeg|webp|gif|bmp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!match) throw new Error('不支援的圖片格式');
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 32 * 1024 * 1024) throw new Error('圖片太大了');
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  const dest = path.join(app.getPath('userData'), filename);
  fs.writeFileSync(dest, buffer);
  settings.customImage = dest;
  saveSettings();
  broadcastState();
  return statePayload();
}

// 設定頁生成好的寵物圖（去背後 PNG）
ipcMain.handle('save-generated-pet', (_event, dataUrl) => savePetImageDataUrl(dataUrl, 'pet-generated.png'));

// 用原圖當寵物（不去背；GIF 保留動畫）
ipcMain.handle('save-original-pet', (_event, { dataUrl, type }) => {
  const extByType = {
    'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
    'image/gif': 'gif', 'image/bmp': 'bmp',
  };
  return savePetImageDataUrl(dataUrl, `pet-image.${extByType[type] || 'png'}`);
});

// 圖片拖放到寵物身上：開啟設定視窗並把圖送進生成流程
ipcMain.on('open-generator', (_event, payload) => {
  pendingGeneratorImage = payload;
  createSettingsWindow();
});

ipcMain.handle('reset-image', () => {
  delete settings.customImage;
  saveSettings();
  broadcastState();
  return statePayload();
});

ipcMain.on('show-context-menu', () => {
  if (petWindow && !petWindow.isDestroyed()) buildPetMenu().popup({ window: petWindow });
});

ipcMain.on('move-window', (_event, { dx, dy }) => {
  if (!petWindow || petWindow.isDestroyed()) return;
  const [x, y] = petWindow.getPosition();
  const [width, height] = petWindow.getSize();
  const next = clampToWorkArea(x + dx, y + dy, width, height);
  petWindow.setPosition(next.x, next.y);
});

ipcMain.on('trigger-action-from-settings', (_event, actionId) => triggerAction(actionId));

// ---- 舞蹈跟跳 ----
// MediaPipe wasm 路徑：打包版在 resources/mediapipe-wasm，開發版在 node_modules
ipcMain.handle('mediapipe-wasm-url', () => {
  const packaged = path.join(process.resourcesPath || '', 'mediapipe-wasm');
  const dev = path.join(__dirname, '..', 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
  const dir = fs.existsSync(packaged) ? packaged : dev;
  return `file://${dir.replace(/\\/g, '/')}`;
});

// Pose Landmarker 模型：首次使用從 Google 官方 storage 下載並快取到 userData，之後離線可用
const POSE_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
ipcMain.handle('pose-model-buffer', async () => {
  const dir = path.join(app.getPath('userData'), 'models');
  const file = path.join(dir, 'pose_landmarker_lite.task');
  if (!fs.existsSync(file)) {
    const response = await fetch(POSE_MODEL_URL);
    if (!response.ok) throw new Error(`模型下載失敗（HTTP ${response.status}），請確認網路後再試`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }
  const buffer = fs.readFileSync(file);
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
});

// 跟跳變換：設定頁（影片分析）→ 主程序 → 寵物視窗
let danceAnchor = null;
ipcMain.on('dance-transform', (_event, transform) => {
  if (petWindow && !petWindow.isDestroyed()) {
    petWindow.webContents.send('dance-transform', transform);
  }
});
ipcMain.on('dance-window-offset', (_event, { x, y }) => {
  if (!petWindow || petWindow.isDestroyed()) return;
  if (!danceAnchor) danceAnchor = petWindow.getPosition();
  const [width, height] = petWindow.getSize();
  const next = clampToWorkArea(danceAnchor[0] + x, danceAnchor[1] + y, width, height);
  petWindow.setPosition(next.x, next.y);
});
ipcMain.on('dance-end', () => {
  if (petWindow && !petWindow.isDestroyed()) {
    if (danceAnchor) petWindow.setPosition(danceAnchor[0], danceAnchor[1]);
    petWindow.webContents.send('dance-end');
  }
  danceAnchor = null;
});

app.whenReady().then(() => {
  settings = loadSettings();
  createPetWindow();
  createTray();
});

app.on('window-all-closed', () => {
  // 有系統匣時不因關閉設定視窗就結束；寵物視窗關閉才結束
  if (!petWindow) app.quit();
});
