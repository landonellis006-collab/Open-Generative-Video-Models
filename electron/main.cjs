const { app, BrowserWindow, shell, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let serverHandle = null;

function resolveAppRoot() {
  return path.resolve(__dirname, '..');
}

async function bootBackend() {
  const root = resolveAppRoot();
  const staticDir = path.join(root, 'dist');
  const dataDir = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  const envDirs = [app.getPath('userData')];
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    envDirs.unshift(process.env.PORTABLE_EXECUTABLE_DIR);
  } else {
    envDirs.unshift(path.dirname(app.getPath('exe')));
  }

  const serverEntry = path.join(root, 'dist-server', 'server', 'index.js');
  const serverModule = await import(pathToFileURL(serverEntry).href);

  // Use ephemeral localhost port so desktop EXE never clashes with port 8787
  serverHandle = await serverModule.startServer({
    host: '127.0.0.1',
    port: 0,
    dataDir,
    staticDir,
    envDirs,
  });

  return serverHandle.url;
}

async function createWindow() {
  const url = await bootBackend();

  mainWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#090b10',
    title: 'Open Video Studio',
    autoHideMenuBar: true,
    icon: path.join(resolveAppRoot(), 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (targetUrl.startsWith('https://') || targetUrl.startsWith('http://')) {
      shell.openExternal(targetUrl);
    }
    return { action: 'deny' };
  });

  await mainWindow.loadURL(url);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('ovs:open-data-dir', async () => {
  const dataDir = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  await shell.openPath(dataDir);
  return dataDir;
});

ipcMain.handle('ovs:get-desktop-info', () => ({
  isDesktop: true,
  platform: process.platform,
  version: app.getVersion(),
  dataDir: path.join(app.getPath('userData'), 'data'),
  envDir: process.env.PORTABLE_EXECUTABLE_DIR || app.getPath('userData'),
}));

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createWindow().catch((err) => {
      console.error('[Open Video Studio Desktop] Boot failed:', err);
      app.quit();
    });
  });

  app.on('window-all-closed', () => {
    if (serverHandle?.server) {
      serverHandle.server.close();
      serverHandle = null;
    }
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
