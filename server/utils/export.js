const { createObjectCsvWriter } = require('csv-writer');
const path = require('path');
const fs = require('fs');

const EXPORT_DIR = path.join(__dirname, '..', '..', 'exports');

if (!fs.existsSync(EXPORT_DIR)) {
    fs.mkdirSync(EXPORT_DIR, { recursive: true });
}

async function exportSubmissions(submissions) {
    const filePath = path.join(EXPORT_DIR, `submissions_${Date.now()}.csv`);
    const writer = createObjectCsvWriter({
        path: filePath,
        header: [
            { id: 'id', title: 'ID' },
            { id: 'roll_number', title: 'Roll Number' },
            { id: 'question_id', title: 'Question ID' },
            { id: 'language', title: 'Language' },
            { id: 'code', title: 'Code' },
            { id: 'score', title: 'Score' },
            { id: 'total_test_cases', title: 'Total Test Cases' },
            { id: 'passed_test_cases', title: 'Passed Test Cases' },
            { id: 'compiler_error', title: 'Compiler Error' },
            { id: 'runtime_error', title: 'Runtime Error' },
            { id: 'status', title: 'Status' },
            { id: 'submitted_at', title: 'Submitted At' }
        ]
    });
    await writer.writeRecords(submissions);
    return filePath;
}

async function exportActivityLogs(logs) {
    const filePath = path.join(EXPORT_DIR, `activity_logs_${Date.now()}.csv`);
    const writer = createObjectCsvWriter({
        path: filePath,
        header: [
            { id: 'id', title: 'ID' },
            { id: 'roll_number', title: 'Roll Number' },
            { id: 'event_type', title: 'Event Type' },
            { id: 'details', title: 'Details' },
            { id: 'created_at', title: 'Timestamp' }
        ]
    });
    await writer.writeRecords(logs);
    return filePath;
}

async function exportPlagiarismReports(reports) {
    const filePath = path.join(EXPORT_DIR, `plagiarism_${Date.now()}.csv`);
    const writer = createObjectCsvWriter({
        path: filePath,
        header: [
            { id: 'id', title: 'ID' },
            { id: 'roll_number_1', title: 'Student 1' },
            { id: 'roll_number_2', title: 'Student 2' },
            { id: 'question_id', title: 'Question ID' },
            { id: 'similarity_score', title: 'Similarity (%)' },
            { id: 'flagged', title: 'Flagged' },
            { id: 'created_at', title: 'Detected At' }
        ]
    });
    await writer.writeRecords(reports);
    return filePath;
}

async function exportAdminAudit(audits) {
    const filePath = path.join(EXPORT_DIR, `admin_audit_${Date.now()}.csv`);
    const writer = createObjectCsvWriter({
        path: filePath,
        header: [
            { id: 'id', title: 'ID' },
            { id: 'admin_username', title: 'Admin' },
            { id: 'action', title: 'Action' },
            { id: 'details', title: 'Details' },
            { id: 'created_at', title: 'Timestamp' }
        ]
    });
    await writer.writeRecords(audits);
    return filePath;
}

module.exports = { exportSubmissions, exportActivityLogs, exportPlagiarismReports, exportAdminAudit, EXPORT_DIR };
