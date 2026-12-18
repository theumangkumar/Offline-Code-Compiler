/**
 * Anti-Cheat Monitoring Utilities v2.5
 * - USB device detection
 * - Network interface monitoring
 */
const os = require('os');
const { exec } = require('child_process');
const { dbRun } = require('../database/init');

let previousNetworkState = null;
let networkMonitorInterval = null;
let usbMonitorInterval = null;

// ==================== Network Monitoring ====================

function getNetworkState() {
    const interfaces = os.networkInterfaces();
    const state = {};
    for (const [name, addrs] of Object.entries(interfaces)) {
        if (name.toLowerCase().includes('loopback')) continue;
        state[name] = addrs.map(a => ({
            address: a.address,
            family: a.family,
            internal: a.internal,
            mac: a.mac
        }));
    }
    return state;
}

function startNetworkMonitor(rollNumber, interval = 5000) {
    previousNetworkState = JSON.stringify(getNetworkState());

    networkMonitorInterval = setInterval(() => {
        const currentState = JSON.stringify(getNetworkState());
        if (currentState !== previousNetworkState) {
            // Network changed
            try {
                const current = getNetworkState();
                const details = Object.entries(current).map(([name, addrs]) => {
                    return `${name}: ${addrs.map(a => a.address).join(', ')}`;
                }).join('; ');

                dbRun('INSERT INTO network_logs (roll_number, interface_name, ip_address, event_type, details) VALUES (?, ?, ?, ?, ?)',
                    [rollNumber, 'multiple', details, 'NETWORK_CHANGE', `Network state changed during exam`]);
            } catch (e) { /* non-critical */ }
            previousNetworkState = currentState;
        }
    }, interval);

    return networkMonitorInterval;
}

function stopNetworkMonitor() {
    if (networkMonitorInterval) {
        clearInterval(networkMonitorInterval);
        networkMonitorInterval = null;
    }
}

// ==================== USB Monitoring (Windows) ====================

let previousUsbDevices = null;

function getUsbDevices() {
    return new Promise((resolve) => {
        if (os.platform() !== 'win32') {
            resolve([]);
            return;
        }

        exec('wmic diskdrive where "InterfaceType=\'USB\'" get Caption,DeviceID,Size /format:csv', { timeout: 5000 }, (error, stdout) => {
            if (error) {
                resolve([]);
                return;
            }
            const lines = stdout.split('\n').filter(l => l.trim() && !l.startsWith('Node'));
            const devices = lines.map(l => {
                const parts = l.split(',');
                return {
                    caption: (parts[1] || '').trim(),
                    deviceId: (parts[2] || '').trim(),
                    size: (parts[3] || '').trim()
                };
            }).filter(d => d.caption);
            resolve(devices);
        });
    });
}

function startUsbMonitor(rollNumber, interval = 3000) {
    getUsbDevices().then(devices => {
        previousUsbDevices = JSON.stringify(devices);
    });

    usbMonitorInterval = setInterval(async () => {
        try {
            const devices = await getUsbDevices();
            const currentState = JSON.stringify(devices);

            if (previousUsbDevices && currentState !== previousUsbDevices) {
                // USB change detected
                const details = devices.map(d => d.caption).join(', ') || 'USB device removed';
                dbRun('INSERT INTO usb_logs (roll_number, device_info, event_type) VALUES (?, ?, ?)',
                    [rollNumber, details, 'USB_CHANGE']);
            }
            previousUsbDevices = currentState;
        } catch (e) { /* non-critical */ }
    }, interval);

    return usbMonitorInterval;
}

function stopUsbMonitor() {
    if (usbMonitorInterval) {
        clearInterval(usbMonitorInterval);
        usbMonitorInterval = null;
    }
}

// ==================== Process Management (Lockdown) ====================

function killBackgroundProcesses() {
    return new Promise((resolve) => {
        if (os.platform() !== 'win32') {
            resolve({ success: true, message: 'Non-Windows: skipped' });
            return;
        }

        const processesToKill = [
            'chrome.exe', 'firefox.exe', 'msedge.exe', 'opera.exe', 'brave.exe',
            'iexplore.exe', 'notepad.exe', 'notepad++.exe', 'code.exe',
            'slack.exe', 'discord.exe', 'teams.exe', 'telegram.exe', 'whatsapp.exe'
        ];

        const commands = processesToKill.map(p => `taskkill /F /IM ${p} 2>nul`);
        const cmd = commands.join(' & ');

        exec(cmd, { timeout: 10000 }, (error, stdout) => {
            resolve({ success: true, killed: stdout || '' });
        });
    });
}

// ==================== Exports ====================

module.exports = {
    getNetworkState,
    startNetworkMonitor,
    stopNetworkMonitor,
    getUsbDevices,
    startUsbMonitor,
    stopUsbMonitor,
    killBackgroundProcesses
};
