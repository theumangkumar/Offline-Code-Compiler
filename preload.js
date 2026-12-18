const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    // Focus / kiosk control
    onFocusLost: (callback) => ipcRenderer.on('focus-lost', callback),
    onRestrictedKey: (callback) => ipcRenderer.on('restricted-key', (event, key) => callback(key)),
    requestExit: () => ipcRenderer.send('request-exit'),
    disableKiosk: () => ipcRenderer.send('disable-kiosk'),
    enableKiosk: () => ipcRenderer.send('enable-kiosk'),

    // Exam state tracking (prevents blur acting when not in exam)
    setExamActive: (active) => ipcRenderer.send('exam-active', active),

    // Blur detection control (disable during confirm dialogs)
    disableBlurDetection: () => ipcRenderer.send('disable-blur-detection'),
    enableBlurDetection: () => ipcRenderer.send('enable-blur-detection'),

    // v2.5 Anti-cheat APIs
    onForceEndExam: (callback) => ipcRenderer.on('force-end-exam', callback),
    captureScreenshot: (rollNumber, reason) => ipcRenderer.invoke('capture-screenshot', rollNumber, reason),

    // Admin lockdown
    lockdownMode: (enable) => ipcRenderer.invoke('lockdown-mode', enable),
    exitWithPassword: (password) => ipcRenderer.invoke('exit-with-password', password),
});
