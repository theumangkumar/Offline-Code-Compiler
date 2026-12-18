const fs = require('fs');
const path = require('path');
const { DB_PATH, BACKUP_DIR } = require('../database/init');

function createBackup() {
    try {
        if (!fs.existsSync(DB_PATH)) {
            console.log('No database file to backup');
            return null;
        }

        if (!fs.existsSync(BACKUP_DIR)) {
            fs.mkdirSync(BACKUP_DIR, { recursive: true });
        }

        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const backupFileName = `exam_backup_${timestamp}.db`;
        const backupPath = path.join(BACKUP_DIR, backupFileName);

        fs.copyFileSync(DB_PATH, backupPath);
        console.log(`Backup created: ${backupFileName}`);
        return backupPath;
    } catch (error) {
        console.error('Backup failed:', error);
        return null;
    }
}

module.exports = { createBackup };
