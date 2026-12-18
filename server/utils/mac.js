const os = require('os');

function getMacAddress() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            // Skip internal (loopback) and non-IPv4 interfaces
            if (!iface.internal && iface.mac && iface.mac !== '00:00:00:00:00:00') {
                return iface.mac.toUpperCase();
            }
        }
    }
    return null;
}

function getAllMacAddresses() {
    const macs = [];
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (!iface.internal && iface.mac && iface.mac !== '00:00:00:00:00:00') {
                macs.push({
                    name: name,
                    mac: iface.mac.toUpperCase()
                });
            }
        }
    }
    return macs;
}

module.exports = { getMacAddress, getAllMacAddresses };
