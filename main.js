const { app, BrowserWindow, globalShortcut, ipcMain, desktopCapturer } = require('electron');
const path = require('path');
const { fork } = require('child_process');
const fs = require('fs');
const crypto = require('crypto');

const SERVER_PORT = 3000;
let mainWindow = null;
let serverProcess = null;
let isStudentExamActive = false;  // Track if student exam is active
let blurDetectionEnabled = false;  // Start disabled — enable only after student exam loads
let isNavigating = false;          // Suppress blur during page transitions
const ADMIN_MASTER_PASSWORD = 'admin@exit2025';
const SCREENSHOTS_DIR = path.join(__dirname, 'database', 'screenshots');

// Ensure screenshots directory
if (!fs.existsSync(SCREENSHOTS_DIR)) fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

function startServer() {
  return new Promise((resolve, reject) => {
    serverProcess = fork(path.join(__dirname, 'server', 'server.js'), [], {
      env: { ...process.env, PORT: SERVER_PORT }
    });

    serverProcess.on('message', (msg) => {
      if (msg === 'server-ready') {
        resolve();
      }
    });

    serverProcess.on('error', (err) => {
      reject(err);
    });

    // Fallback: resolve after 3 seconds if no message received
    setTimeout(() => resolve(), 3000);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    fullscreen: true,
    kiosk: false,           // Start non-kiosk; student JS enables it after load
    alwaysOnTop: false,     // Start normal; student JS enables it
    resizable: true,
    minimizable: true,
    maximizable: true,
    closable: true,
    frame: false,
    autoHideMenuBar: true,
    skipTaskbar: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      devTools: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
    }
  });

  mainWindow.loadURL(`http://localhost:${SERVER_PORT}`);

  // ── Suppress blur during navigation so page transition doesn't trigger anti-cheat ──
  mainWindow.webContents.on('did-start-navigation', (event, url, isInPlace) => {
    if (!isInPlace) {
      isNavigating = true;
    }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    isNavigating = false;
    // Re-assert focus silently after load completes
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.focus();
    }
  });

  mainWindow.webContents.on('did-fail-load', () => {
    isNavigating = false;
  });

  // Prevent navigation to external URLs
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.includes(`localhost:${SERVER_PORT}`)) {
      event.preventDefault();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => {
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // ── Blur handler: only act during active student exam, not during navigation ──
  mainWindow.on('blur', () => {
    if (
      mainWindow &&
      !mainWindow.isDestroyed() &&
      isStudentExamActive &&
      blurDetectionEnabled &&
      !isNavigating
    ) {
      mainWindow.webContents.send('focus-lost');
      // Silently re-assert always-on-top without calling show() (which causes visible minimize)
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setAlwaysOnTop(true, 'screen-saver');
          mainWindow.moveTop();
        }
      }, 150);
    }
  });
}

function registerGlobalShortcuts() {
  const blockedShortcuts = [
    'Alt+Tab', 'Alt+F4', 'CommandOrControl+W', 'CommandOrControl+Q',
    'CommandOrControl+R', 'CommandOrControl+Shift+I', 'F11', 'F12',
    'CommandOrControl+Shift+Escape', 'Alt+Escape',
    'CommandOrControl+T', 'CommandOrControl+N', 'CommandOrControl+Shift+N',
    'CommandOrControl+L', 'CommandOrControl+D', 'CommandOrControl+H',
    'CommandOrControl+J', 'CommandOrControl+K', 'CommandOrControl+U',
    'CommandOrControl+P', 'CommandOrControl+S',
    'Alt+Space', 'Super',
    'PrintScreen', 'CommandOrControl+PrintScreen', 'Shift+PrintScreen',
    'CommandOrControl+Shift+S',
    'Super+PrintScreen', 'Super+Shift+S'
  ];

  blockedShortcuts.forEach(shortcut => {
    try {
      globalShortcut.register(shortcut, () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('restricted-key', shortcut);
        }
      });
    } catch (e) {
      // Some shortcuts may not be registerable on all platforms
    }
  });
}

// ==================== IPC Handlers ====================

ipcMain.on('request-exit', () => {
  if (mainWindow) {
    mainWindow.setKiosk(false);
    mainWindow.setFullScreen(false);
    mainWindow.setAlwaysOnTop(false);
  }
});

ipcMain.on('disable-kiosk', () => {
  isStudentExamActive = false;
  blurDetectionEnabled = false;
  if (mainWindow) {
    mainWindow.setKiosk(false);
    mainWindow.setFullScreen(false);
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setMinimizable(true);
    mainWindow.setResizable(true);
  }
});

ipcMain.on('enable-kiosk', () => {
  isStudentExamActive = true;
  blurDetectionEnabled = true;
  if (mainWindow) {
    mainWindow.setKiosk(true);
    mainWindow.setFullScreen(true);
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    mainWindow.setMinimizable(false);
    mainWindow.setResizable(false);
    mainWindow.moveTop();
    mainWindow.focus();
  }
});

// Track exam state from renderer
ipcMain.on('exam-active', (event, active) => {
  isStudentExamActive = active;
  if (!active) {
    blurDetectionEnabled = false;
  }
});

// Temporarily disable blur detection (for confirm dialogs)
ipcMain.on('disable-blur-detection', () => {
  blurDetectionEnabled = false;
});

ipcMain.on('enable-blur-detection', () => {
  // Only re-enable if exam is actually active
  if (isStudentExamActive) {
    blurDetectionEnabled = true;
  }
});

// v2.5: Screenshot capture
ipcMain.handle('capture-screenshot', async (event, rollNumber, reason) => {
  try {
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 1920, height: 1080 }
    });

    if (sources.length === 0) return { success: false, error: 'No screen source' };

    const screenshot = sources[0].thumbnail.toPNG();
    const fileName = `${rollNumber}_${Date.now()}_${reason.replace(/\s+/g, '_')}.png`;
    const filePath = path.join(SCREENSHOTS_DIR, fileName);
    fs.writeFileSync(filePath, screenshot);

    return { success: true, path: filePath, fileName };
  } catch (error) {
    console.error('Screenshot capture error:', error);
    return { success: false, error: error.message };
  }
});

// v2.5: Admin master password exit
ipcMain.handle('exit-with-password', async (event, password) => {
  const hash = crypto.createHash('sha256').update(password).digest('hex');
  const expectedHash = crypto.createHash('sha256').update(ADMIN_MASTER_PASSWORD).digest('hex');

  if (hash === expectedHash) {
    if (mainWindow) {
      mainWindow.setKiosk(false);
      mainWindow.setFullScreen(false);
      mainWindow.setAlwaysOnTop(false);
      mainWindow.setResizable(true);
      mainWindow.setMinimizable(true);
    }
    globalShortcut.unregisterAll();
    return { success: true };
  }
  return { success: false, error: 'Invalid master password' };
});

// v2.5: Lockdown mode
ipcMain.handle('lockdown-mode', async (event, enable) => {
  if (enable) {
    if (process.platform === 'win32') {
      const { exec } = require('child_process');
      const procs = ['chrome.exe', 'firefox.exe', 'msedge.exe', 'notepad.exe', 'code.exe', 'slack.exe', 'discord.exe', 'teams.exe'];
      procs.forEach(p => {
        exec(`taskkill /F /IM ${p} 2>nul`, () => { });
      });
    }

    if (mainWindow) {
      mainWindow.setKiosk(true);
      mainWindow.setFullScreen(true);
      mainWindow.setAlwaysOnTop(true, 'screen-saver');
    }
    registerGlobalShortcuts();
    return { success: true, mode: 'lockdown' };
  } else {
    globalShortcut.unregisterAll();
    if (mainWindow) {
      mainWindow.setKiosk(false);
      mainWindow.setAlwaysOnTop(false);
    }
    return { success: true, mode: 'normal' };
  }
});

// ==================== App Lifecycle ====================

app.on('ready', async () => {
  try {
    await startServer();
    createWindow();
    registerGlobalShortcuts();
  } catch (error) {
    console.error('Failed to start:', error);
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (serverProcess) {
    serverProcess.kill();
  }
  globalShortcut.unregisterAll();
  app.quit();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (serverProcess) {
    serverProcess.kill();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});
