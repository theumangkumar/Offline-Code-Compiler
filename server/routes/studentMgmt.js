const express = require('express');
const router = express.Router();
const { dbGet, dbAll, dbRun, dbExec } = require('../database/init');
const fs = require('fs');
const path = require('path');

const GITAM_EMAIL_DOMAIN = '@gitam.in';

function validateEmail(email) {
    if (!email) return { valid: false, error: 'Email is required' };
    if (!email.toLowerCase().endsWith(GITAM_EMAIL_DOMAIN)) {
        return { valid: false, error: `Email must end with ${GITAM_EMAIL_DOMAIN}` };
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
        return { valid: false, error: 'Invalid email format' };
    }
    return { valid: true };
}

// ==================== LIST STUDENTS ====================

router.get('/', (req, res) => {
    try {
        const students = dbAll(`
      SELECT s.*,
        (SELECT COUNT(*) FROM submissions sub WHERE sub.roll_number = s.roll_number) as submission_count,
        (SELECT COUNT(*) FROM student_exams se WHERE se.roll_number = s.roll_number) as exam_count,
        (SELECT COUNT(*) FROM activity_logs al WHERE al.roll_number = s.roll_number) as violation_count
      FROM students s
      ORDER BY s.roll_number
    `);
        res.json(students);
    } catch (error) {
        console.error('[StudentMgmt] GET / error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ==================== ADD STUDENT MANUALLY ====================

router.post('/', (req, res) => {
    try {
        const { rollNumber, roll_number, name, email, adminUsername } = req.body;
        const roll = (rollNumber || roll_number || '').trim();

        if (!roll) {
            return res.status(400).json({ error: 'Roll number is required' });
        }

        // Email validation (required for manual add)
        if (email) {
            const ev = validateEmail(email.trim());
            if (!ev.valid) {
                return res.status(400).json({ error: ev.error });
            }
        }

        // Check if already exists
        const existing = dbGet('SELECT id FROM students WHERE roll_number = ?', [roll]);
        if (existing) {
            return res.status(409).json({ error: `Student with roll number "${roll}" already exists` });
        }

        dbRun('INSERT INTO students (roll_number, name, email, status, is_blocked) VALUES (?, ?, ?, ?, ?)',
            [roll, name || '', email ? email.trim().toLowerCase() : '', 'active', 0]);

        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'ADD_STUDENT', `Added student: ${roll}`]);

        res.json({ success: true, message: `Student ${roll} added successfully` });
    } catch (error) {
        console.error('[StudentMgmt] POST / error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ==================== EDIT STUDENT ====================

router.put('/:rollNumber/edit', (req, res) => {
    try {
        const { rollNumber } = req.params;
        const { name, email, adminUsername } = req.body;

        const existing = dbGet('SELECT id FROM students WHERE roll_number = ?', [rollNumber]);
        if (!existing) {
            return res.status(404).json({ error: 'Student not found' });
        }

        // Email validation
        if (email) {
            const ev = validateEmail(email.trim());
            if (!ev.valid) {
                return res.status(400).json({ error: ev.error });
            }
        }

        dbRun('UPDATE students SET name = ?, email = ? WHERE roll_number = ?',
            [name || '', email ? email.trim().toLowerCase() : '', rollNumber]);

        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'EDIT_STUDENT', `Edited student: ${rollNumber}`]);

        res.json({ success: true });
    } catch (error) {
        console.error('[StudentMgmt] PUT /edit error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ==================== DELETE STUDENT ====================

router.delete('/:rollNumber', (req, res) => {
    try {
        const { rollNumber } = req.params;
        const { adminUsername } = req.body || {};

        const existing = dbGet('SELECT id FROM students WHERE roll_number = ?', [rollNumber]);
        if (!existing) {
            return res.status(404).json({ error: 'Student not found' });
        }

        // Delete all related data
        dbRun('DELETE FROM student_answers WHERE roll_number = ?', [rollNumber]);
        dbRun('DELETE FROM student_questions WHERE roll_number = ?', [rollNumber]);
        dbRun('DELETE FROM student_exams WHERE roll_number = ?', [rollNumber]);
        dbRun('DELETE FROM submissions WHERE roll_number = ?', [rollNumber]);
        dbRun('DELETE FROM activity_logs WHERE roll_number = ?', [rollNumber]);
        dbRun('DELETE FROM student_resume_requests WHERE roll_number = ?', [rollNumber]);
        dbRun('DELETE FROM students WHERE roll_number = ?', [rollNumber]);

        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'DELETE_STUDENT', `Deleted student: ${rollNumber}`]);

        res.json({ success: true });
    } catch (error) {
        console.error('[StudentMgmt] DELETE error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ==================== BLOCK/UNBLOCK ====================

router.put('/:rollNumber/block', (req, res) => {
    try {
        const { rollNumber } = req.params;
        const { is_blocked, adminUsername } = req.body;

        const student = dbGet('SELECT id FROM students WHERE roll_number = ?', [rollNumber]);
        if (!student) {
            // Create student record if doesn't exist (for students who logged in without being added manually)
            dbRun('INSERT OR IGNORE INTO students (roll_number, is_blocked, status) VALUES (?, ?, ?)',
                [rollNumber, is_blocked ? 1 : 0, is_blocked ? 'blocked' : 'active']);
        } else {
            dbRun('UPDATE students SET is_blocked = ?, status = ? WHERE roll_number = ?',
                [is_blocked ? 1 : 0, is_blocked ? 'blocked' : 'active', rollNumber]);
        }

        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', is_blocked ? 'BLOCK_STUDENT' : 'UNBLOCK_STUDENT', `Student: ${rollNumber}`]);

        res.json({ success: true });
    } catch (error) {
        console.error('[StudentMgmt] PUT /block error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ==================== RESTRICT (soft block from exam) ====================

router.put('/:rollNumber/restrict', (req, res) => {
    try {
        const { rollNumber } = req.params;
        const { adminUsername } = req.body;

        dbRun('INSERT OR IGNORE INTO students (roll_number) VALUES (?)', [rollNumber]);
        dbRun('UPDATE students SET status = ? WHERE roll_number = ?', ['restricted', rollNumber]);

        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'RESTRICT_STUDENT', `Restricted student: ${rollNumber}`]);

        res.json({ success: true });
    } catch (error) {
        console.error('[StudentMgmt] PUT /restrict error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ==================== REACTIVATE (unblock + allow exam resume) ====================

router.put('/:rollNumber/reactivate', (req, res) => {
    try {
        const { rollNumber } = req.params;
        const { adminUsername, examId } = req.body;

        dbRun('INSERT OR IGNORE INTO students (roll_number) VALUES (?)', [rollNumber]);
        dbRun("UPDATE students SET is_blocked = 0, status = 'active' WHERE roll_number = ?", [rollNumber]);

        if (examId) {
            // Specific exam: clear malpractice lock and allow resume
            dbRun(`UPDATE student_exams SET status = 'resuming', resume_approved = 1, malpractice_reason = NULL, session_mac = NULL WHERE roll_number = ? AND exam_id = ?`,
                [rollNumber, examId]);
        } else {
            // Reactivate all paused/locked exams for this student
            dbRun(`UPDATE student_exams SET status = 'resuming', resume_approved = 1, malpractice_reason = NULL, session_mac = NULL WHERE roll_number = ? AND status IN ('in_progress', 'crashed', 'malpractice_locked')`,
                [rollNumber]);
        }

        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'REACTIVATE_STUDENT', `Reactivated student: ${rollNumber} — remaining time and code restored`]);

        res.json({ success: true, message: `Student ${rollNumber} reactivated. Exam resumes with saved code and remaining time.` });
    } catch (error) {
        console.error('[StudentMgmt] PUT /reactivate error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ==================== IMPORT CSV ====================

router.post('/import-csv', (req, res) => {
    try {
        const { csvData, adminUsername } = req.body;

        if (!csvData) {
            return res.status(400).json({ error: 'No CSV data provided' });
        }

        const lines = csvData.split('\n').filter(l => l.trim());
        if (lines.length === 0) {
            return res.status(400).json({ error: 'Empty CSV' });
        }

        const firstLine = lines[0].toLowerCase();
        const hasHeader = firstLine.includes('roll') || firstLine.includes('name') || firstLine.includes('email');
        const startIdx = hasHeader ? 1 : 0;

        let imported = 0;
        let skipped = 0;
        const errors = [];

        for (let i = startIdx; i < lines.length; i++) {
            const parts = lines[i].split(',').map(p => p.trim().replace(/^"|"$/g, ''));
            if (parts.length === 0 || !parts[0]) continue;

            const rollNumber = parts[0];
            const name = parts[1] || '';
            const email = (parts[2] || '').toLowerCase();

            // Email validation if provided
            if (email) {
                const ev = validateEmail(email);
                if (!ev.valid) {
                    errors.push(`Row ${i + 1} (${rollNumber}): ${ev.error}`);
                    skipped++;
                    continue;
                }
            }

            try {
                const existing = dbGet('SELECT id FROM students WHERE roll_number = ?', [rollNumber]);
                if (existing) {
                    if (name || email) {
                        dbRun('UPDATE students SET name = CASE WHEN ? != \'\' THEN ? ELSE name END, email = CASE WHEN ? != \'\' THEN ? ELSE email END WHERE roll_number = ?',
                            [name, name, email, email, rollNumber]);
                    }
                    skipped++;
                } else {
                    dbRun('INSERT INTO students (roll_number, name, email, status, is_blocked) VALUES (?, ?, ?, ?, ?)',
                        [rollNumber, name, email, 'active', 0]);
                    imported++;
                }
            } catch (e) {
                skipped++;
            }
        }

        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'IMPORT_STUDENTS', `Imported ${imported} students, ${skipped} skipped/updated`]);

        res.json({ success: true, imported, skipped, total: imported + skipped, errors });
    } catch (error) {
        console.error('[StudentMgmt] import-csv error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ==================== RESET ATTEMPT ====================

router.post('/:rollNumber/reset', (req, res) => {
    try {
        const { rollNumber } = req.params;
        const { exam_id, adminUsername } = req.body;

        if (exam_id) {
            dbRun('DELETE FROM student_exams WHERE roll_number = ? AND exam_id = ?', [rollNumber, exam_id]);
            dbRun('DELETE FROM student_answers WHERE roll_number = ? AND exam_id = ?', [rollNumber, exam_id]);
            dbRun('DELETE FROM submissions WHERE roll_number = ? AND exam_id = ?', [rollNumber, exam_id]);
        } else {
            dbRun('DELETE FROM student_exams WHERE roll_number = ?', [rollNumber]);
            dbRun('DELETE FROM student_answers WHERE roll_number = ?', [rollNumber]);
            dbRun('DELETE FROM student_questions WHERE roll_number = ?', [rollNumber]);
            dbRun('DELETE FROM submissions WHERE roll_number = ?', [rollNumber]);
        }

        dbRun('UPDATE students SET attempt_count = 0 WHERE roll_number = ?', [rollNumber]);
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'RESET_STUDENT', `Reset attempt for: ${rollNumber}`]);

        res.json({ success: true });
    } catch (error) {
        console.error('[StudentMgmt] reset error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ==================== SUBMISSION HISTORY ====================

router.get('/:rollNumber/history', (req, res) => {
    try {
        const { rollNumber } = req.params;
        const submissions = dbAll(`
      SELECT s.*, q.title as question_title
      FROM submissions s
      LEFT JOIN questions q ON s.question_id = q.id
      WHERE s.roll_number = ?
      ORDER BY s.submitted_at DESC
    `, [rollNumber]);

        const violations = dbAll('SELECT * FROM activity_logs WHERE roll_number = ? ORDER BY created_at DESC', [rollNumber]);
        const exams = dbAll(`
      SELECT se.*, e.name as exam_name
      FROM student_exams se
      LEFT JOIN exams e ON se.exam_id = e.id
      WHERE se.roll_number = ?
    `, [rollNumber]);

        res.json({ submissions, violations, exams });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== RESUME REQUESTS ====================

router.get('/resume-requests', (req, res) => {
    try {
        const requests = dbAll(`
      SELECT srr.*, e.name as exam_name, s.name as student_name
      FROM student_resume_requests srr
      LEFT JOIN exams e ON srr.exam_id = e.id
      LEFT JOIN students s ON srr.roll_number = s.roll_number
      ORDER BY srr.created_at DESC
    `);
        res.json(requests);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/resume-requests/:id/approve', (req, res) => {
    try {
        const { adminUsername } = req.body;
        const request = dbGet('SELECT * FROM student_resume_requests WHERE id = ?', [parseInt(req.params.id)]);
        if (!request) return res.status(404).json({ error: 'Request not found' });

        dbRun('UPDATE student_resume_requests SET status = ?, approved_by = ?, resolved_at = CURRENT_TIMESTAMP WHERE id = ?',
            ['approved', adminUsername || 'admin', request.id]);

        // Mark student_exam as resume approved and unblock student
        dbRun('UPDATE student_exams SET resume_approved = 1, status = ? WHERE roll_number = ? AND exam_id = ?',
            ['resuming', request.roll_number, request.exam_id]);

        // Also unblock student
        dbRun('UPDATE students SET is_blocked = 0, status = ? WHERE roll_number = ?',
            ['active', request.roll_number]);

        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'APPROVE_RESUME', `Approved resume for ${request.roll_number}`]);

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/resume-requests/:id/deny', (req, res) => {
    try {
        const { adminUsername } = req.body;
        dbRun('UPDATE student_resume_requests SET status = ?, approved_by = ?, resolved_at = CURRENT_TIMESTAMP WHERE id = ?',
            ['denied', adminUsername || 'admin', parseInt(req.params.id)]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
