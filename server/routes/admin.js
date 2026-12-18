const express = require('express');
const router = express.Router();
const { dbGet, dbAll, dbRun, dbExec } = require('../database/init');
const { getMacAddress, getAllMacAddresses } = require('../utils/mac');
const { runPlagiarismCheck } = require('../utils/plagiarism');
const { exportSubmissions, exportActivityLogs, exportPlagiarismReports, exportAdminAudit } = require('../utils/export');
const { createBackup } = require('../utils/backup');
const { generateMarksheet, exportMarksheetCsv, getStudentReport } = require('../utils/marksheet');

// ==================== QUESTIONS ====================

router.get('/questions', (req, res) => {
    try {
        const questions = dbAll('SELECT * FROM questions ORDER BY created_at DESC');
        // Attach test case count
        for (const q of questions) {
            const tc = dbGet('SELECT COUNT(*) as count FROM test_cases WHERE question_id = ?', [q.id]);
            q.test_case_count = tc ? tc.count : 0;
        }
        res.json(questions);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/questions', (req, res) => {
    try {
        const { title, description, allowed_language, duration_minutes, difficulty, max_marks, adminUsername } = req.body;
        const result = dbRun(
            'INSERT INTO questions (title, description, allowed_language, duration_minutes, difficulty, max_marks) VALUES (?, ?, ?, ?, ?, ?)',
            [title, description, allowed_language, duration_minutes || 60, difficulty || 'medium', max_marks || 100]
        );
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'ADD_QUESTION', `Added question: ${title}`]);
        res.json({ success: true, id: result.lastInsertRowid });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.put('/questions/:id', (req, res) => {
    try {
        const { title, description, allowed_language, duration_minutes, difficulty, max_marks } = req.body;
        dbRun(
            'UPDATE questions SET title=?, description=?, allowed_language=?, duration_minutes=?, difficulty=?, max_marks=?, updated_at=CURRENT_TIMESTAMP WHERE id=?',
            [title, description, allowed_language, duration_minutes || 60, difficulty || 'medium', max_marks || 100, parseInt(req.params.id)]
        );
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.delete('/questions/:id', (req, res) => {
    try {
        dbRun('DELETE FROM test_cases WHERE question_id = ?', [parseInt(req.params.id)]);
        dbRun('DELETE FROM questions WHERE id = ?', [parseInt(req.params.id)]);
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            ['admin', 'DELETE_QUESTION', `Deleted question ID: ${req.params.id}`]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== TEST CASES ====================

router.get('/test-cases/:questionId', (req, res) => {
    try {
        const testCases = dbAll('SELECT * FROM test_cases WHERE question_id = ?', [parseInt(req.params.questionId)]);
        res.json(testCases);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/test-cases', (req, res) => {
    try {
        const { question_id, input, expected_output, is_hidden, weight, is_time_complexity_test, time_limit_ms, memory_limit_mb, adminUsername } = req.body;
        const result = dbRun(
            'INSERT INTO test_cases (question_id, input, expected_output, is_hidden, weight, is_time_complexity_test, time_limit_ms, memory_limit_mb) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [question_id, input, expected_output, is_hidden !== undefined ? is_hidden : 1, weight || 10, is_time_complexity_test || 0, time_limit_ms || 10000, memory_limit_mb || 256]
        );
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'ADD_TEST_CASE', `Added test case for question ID: ${question_id}`]);
        res.json({ success: true, id: result.lastInsertRowid });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.delete('/test-cases/:id', (req, res) => {
    try {
        dbRun('DELETE FROM test_cases WHERE id = ?', [parseInt(req.params.id)]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== DEVICES ====================

router.get('/devices', (req, res) => {
    try {
        const devices = dbAll('SELECT * FROM allowed_devices ORDER BY registered_at DESC');
        res.json(devices);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/devices', (req, res) => {
    try {
        const { mac_address, device_name, adminUsername } = req.body;
        dbRun('INSERT OR IGNORE INTO allowed_devices (mac_address, device_name) VALUES (?, ?)',
            [mac_address.toUpperCase(), device_name || 'Lab PC']);
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'REGISTER_DEVICE', `Registered device: ${mac_address}`]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/devices/register-current', (req, res) => {
    try {
        const { device_name, adminUsername } = req.body;
        const mac = getMacAddress();
        if (!mac) {
            return res.status(400).json({ error: 'Could not detect MAC address' });
        }
        dbRun('INSERT OR IGNORE INTO allowed_devices (mac_address, device_name) VALUES (?, ?)',
            [mac, device_name || 'This PC']);
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'REGISTER_DEVICE', `Registered current device: ${mac}`]);
        res.json({ success: true, mac });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.delete('/devices/:id', (req, res) => {
    try {
        dbRun('DELETE FROM allowed_devices WHERE id = ?', [parseInt(req.params.id)]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/current-mac', (req, res) => {
    const macs = getAllMacAddresses();
    const primary = getMacAddress();
    res.json({ primary, all: macs });
});

// ==================== EXAM WINDOW ====================

router.get('/exam-window', (req, res) => {
    try {
        const window = dbGet('SELECT * FROM exam_window WHERE is_active = 1 ORDER BY id DESC LIMIT 1');
        res.json(window || null);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/exam-window', (req, res) => {
    try {
        const { start_time, end_time, adminUsername } = req.body;
        dbRun('UPDATE exam_window SET is_active = 0', []);
        dbRun('INSERT INTO exam_window (start_time, end_time, is_active) VALUES (?, ?, 1)',
            [start_time, end_time]);
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'SET_EXAM_WINDOW', `Window: ${start_time} to ${end_time}`]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== PLAGIARISM ====================

router.post('/plagiarism/run', (req, res) => {
    try {
        const { adminUsername } = req.body;
        const submissions = dbAll('SELECT * FROM submissions');
        if (submissions.length < 2) {
            return res.status(400).json({ error: 'Need at least 2 submissions to check plagiarism' });
        }
        const results = runPlagiarismCheck(submissions);
        dbExec('DELETE FROM plagiarism_reports');
        for (const r of results) {
            dbRun(
                'INSERT INTO plagiarism_reports (roll_number_1, roll_number_2, question_id, similarity_score, normalized_similarity, code_1, code_2, matching_lines, flagged) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [r.roll_number_1, r.roll_number_2, r.question_id, r.similarity_score, r.normalized_similarity, r.code_1, r.code_2, r.matching_lines, r.flagged]
            );
        }
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'RUN_PLAGIARISM', `Checked ${submissions.length} submissions, found ${results.filter(r => r.flagged).length} flagged pairs`]);
        res.json({
            success: true,
            total: results.length,
            flagged: results.filter(r => r.flagged).length,
            results
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/plagiarism', (req, res) => {
    try {
        const reports = dbAll('SELECT * FROM plagiarism_reports ORDER BY similarity_score DESC');
        res.json(reports);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Get plagiarism comparison detail
router.get('/plagiarism/:id/compare', (req, res) => {
    try {
        const report = dbGet('SELECT * FROM plagiarism_reports WHERE id = ?', [parseInt(req.params.id)]);
        if (!report) return res.status(404).json({ error: 'Report not found' });

        let matchingLines = [];
        try { matchingLines = JSON.parse(report.matching_lines || '[]'); } catch (e) { }

        res.json({
            ...report,
            matching_lines: matchingLines,
            code1_lines: (report.code_1 || '').split('\n'),
            code2_lines: (report.code_2 || '').split('\n')
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== SUBMISSIONS ====================

router.get('/submissions', (req, res) => {
    try {
        const submissions = dbAll(`
            SELECT s.*, q.title as question_title
            FROM submissions s
            LEFT JOIN questions q ON s.question_id = q.id
            ORDER BY s.submitted_at DESC
        `);
        res.json(submissions);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== ACTIVITY LOGS ====================

router.get('/activity-logs', (req, res) => {
    try {
        const logs = dbAll('SELECT * FROM activity_logs ORDER BY created_at DESC');
        res.json(logs);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== USB & NETWORK LOGS ====================

router.get('/usb-logs', (req, res) => {
    try {
        const logs = dbAll('SELECT * FROM usb_logs ORDER BY created_at DESC');
        res.json(logs);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/network-logs', (req, res) => {
    try {
        const logs = dbAll('SELECT * FROM network_logs ORDER BY created_at DESC');
        res.json(logs);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== VIOLATION SCREENSHOTS ====================

router.get('/screenshots', (req, res) => {
    try {
        const screenshots = dbAll('SELECT * FROM violation_screenshots ORDER BY created_at DESC');
        res.json(screenshots);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== AUDIT LOG ====================

router.get('/audit', (req, res) => {
    try {
        const audits = dbAll('SELECT * FROM admin_audit ORDER BY created_at DESC');
        res.json(audits);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== LIVE MONITOR ====================

router.get('/live-monitor', (req, res) => {
    try {
        const examId = req.query.exam_id;

        let students;
        if (examId) {
            students = dbAll(`
                SELECT se.*, s.name as student_name, e.name as exam_name, e.duration_minutes
                FROM student_exams se
                LEFT JOIN students s ON se.roll_number = s.roll_number
                LEFT JOIN exams e ON se.exam_id = e.id
                WHERE se.exam_id = ?
                ORDER BY se.status, se.roll_number
            `, [parseInt(examId)]);
        } else {
            students = dbAll(`
                SELECT se.*, s.name as student_name, e.name as exam_name, e.duration_minutes
                FROM student_exams se
                LEFT JOIN students s ON se.roll_number = s.roll_number
                LEFT JOIN exams e ON se.exam_id = e.id
                ORDER BY se.status, se.roll_number
            `);
        }

        const result = students.map(se => {
            const violations = dbGet('SELECT COUNT(*) as count FROM activity_logs WHERE roll_number = ?', [se.roll_number]);
            const lastActivity = dbGet('SELECT created_at FROM activity_logs WHERE roll_number = ? ORDER BY created_at DESC LIMIT 1', [se.roll_number]);
            const lastSave = dbGet('SELECT last_saved_at FROM student_answers WHERE roll_number = ? ORDER BY last_saved_at DESC LIMIT 1', [se.roll_number]);
            const answeredCount = dbGet("SELECT COUNT(*) as count FROM student_answers WHERE roll_number = ? AND exam_id = ? AND status = 'answered'", [se.roll_number, se.exam_id]);
            const totalQuestions = dbGet('SELECT COUNT(*) as count FROM exam_section_questions esq JOIN exam_sections es ON esq.section_id = es.id WHERE es.exam_id = ?', [se.exam_id]);

            let statusColor = 'green';
            const vCount = violations?.count || 0;
            if (se.status === 'completed' || se.status === 'submitted') {
                statusColor = 'blue';
            } else if (vCount >= 5) {
                statusColor = 'red';
            } else if (vCount >= 2 || se.status === 'crashed') {
                statusColor = 'yellow';
            } else if (se.status !== 'in_progress') {
                statusColor = 'gray';
            }

            return {
                roll_number: se.roll_number,
                student_name: se.student_name || se.roll_number,
                exam_name: se.exam_name,
                status: se.status,
                statusColor,
                remaining_time_seconds: se.remaining_time_seconds,
                violation_count: vCount,
                last_activity: lastActivity?.created_at || se.last_activity,
                last_save: lastSave?.last_saved_at || null,
                answered_questions: answeredCount?.count || 0,
                total_questions: totalQuestions?.count || 0,
                resume_count: se.resume_count
            };
        });

        const summary = {
            total: result.length,
            active: result.filter(r => r.status === 'in_progress').length,
            submitted: result.filter(r => ['completed', 'submitted'].includes(r.status)).length,
            disconnected: result.filter(r => r.status === 'crashed').length,
            notStarted: result.filter(r => r.status === 'assigned').length
        };

        res.json({ students: result, summary });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== MARKSHEET ====================

router.get('/marksheet/:examId', (req, res) => {
    try {
        const data = generateMarksheet(parseInt(req.params.examId));
        if (!data) return res.status(404).json({ error: 'Exam not found' });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/marksheet/:examId/export', async (req, res) => {
    try {
        const filePath = await exportMarksheetCsv(parseInt(req.params.examId));
        if (!filePath) return res.status(404).json({ error: 'No data to export' });
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            ['admin', 'EXPORT_MARKSHEET', `Exported marksheet for exam ${req.params.examId}`]);
        res.download(filePath);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/marksheet/:examId/student/:rollNumber', (req, res) => {
    try {
        const report = getStudentReport(req.params.rollNumber, parseInt(req.params.examId));
        if (!report) return res.status(404).json({ error: 'Report not found' });
        res.json(report);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== EXPORTS ====================

router.get('/export/submissions', async (req, res) => {
    try {
        const { adminUsername } = req.query;
        const submissions = dbAll('SELECT * FROM submissions');
        const filePath = await exportSubmissions(submissions);
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'EXPORT_SUBMISSIONS', `Exported ${submissions.length} submissions`]);
        res.download(filePath);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/export/activity-logs', async (req, res) => {
    try {
        const { adminUsername } = req.query;
        const logs = dbAll('SELECT * FROM activity_logs');
        const filePath = await exportActivityLogs(logs);
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'EXPORT_ACTIVITY_LOGS', `Exported ${logs.length} activity logs`]);
        res.download(filePath);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/export/plagiarism', async (req, res) => {
    try {
        const { adminUsername } = req.query;
        const reports = dbAll('SELECT * FROM plagiarism_reports');
        const filePath = await exportPlagiarismReports(reports);
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'EXPORT_PLAGIARISM', `Exported ${reports.length} plagiarism reports`]);
        res.download(filePath);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/export/audit', async (req, res) => {
    try {
        const { adminUsername } = req.query;
        const audits = dbAll('SELECT * FROM admin_audit');
        const filePath = await exportAdminAudit(audits);
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'EXPORT_AUDIT', `Exported ${audits.length} audit records`]);
        res.download(filePath);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== BACKUP ====================

router.post('/backup', (req, res) => {
    try {
        const backupPath = createBackup();
        if (backupPath) {
            res.json({ success: true, path: backupPath });
        } else {
            res.status(500).json({ error: 'Backup failed' });
        }
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== STATS ====================

router.get('/stats', (req, res) => {
    try {
        const stats = {
            questions: (dbGet('SELECT COUNT(*) as count FROM questions') || { count: 0 }).count,
            submissions: (dbGet('SELECT COUNT(*) as count FROM submissions') || { count: 0 }).count,
            students: (dbGet('SELECT COUNT(DISTINCT roll_number) as count FROM students') || { count: 0 }).count,
            devices: (dbGet('SELECT COUNT(*) as count FROM allowed_devices') || { count: 0 }).count,
            violations: (dbGet('SELECT COUNT(*) as count FROM activity_logs') || { count: 0 }).count,
            flaggedPlagiarism: (dbGet('SELECT COUNT(*) as count FROM plagiarism_reports WHERE flagged = 1') || { count: 0 }).count,
            exams: (dbGet('SELECT COUNT(*) as count FROM exams') || { count: 0 }).count,
            activeExams: (dbGet('SELECT COUNT(*) as count FROM exams WHERE is_active = 1') || { count: 0 }).count,
            activeStudents: (dbGet("SELECT COUNT(*) as count FROM student_exams WHERE status = 'in_progress'") || { count: 0 }).count,
        };
        res.json(stats);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== RESET ====================

router.post('/reset-assignments', (req, res) => {
    try {
        dbExec('DELETE FROM student_questions');
        dbExec('DELETE FROM student_exams');
        dbExec('DELETE FROM student_answers');
        dbExec('DELETE FROM submissions');
        dbExec('DELETE FROM activity_logs');
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
