const express = require('express');
const router = express.Router();
const { dbGet, dbAll, dbRun, dbExec } = require('../database/init');

// ==================== EXAMS CRUD ====================

// List all exams
router.get('/', (req, res) => {
    try {
        const exams = dbAll('SELECT * FROM exams ORDER BY created_at DESC');
        // Attach section count
        for (const exam of exams) {
            const sc = dbGet('SELECT COUNT(*) as count FROM exam_sections WHERE exam_id = ?', [exam.id]);
            exam.section_count = sc ? sc.count : 0;
            const students = dbGet('SELECT COUNT(*) as count FROM student_exams WHERE exam_id = ?', [exam.id]);
            exam.student_count = students ? students.count : 0;
        }
        res.json(exams);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Get single exam with full details (sections + questions)
router.get('/:id', (req, res) => {
    try {
        const exam = dbGet('SELECT * FROM exams WHERE id = ?', [parseInt(req.params.id)]);
        if (!exam) return res.status(404).json({ error: 'Exam not found' });

        const sections = dbAll('SELECT * FROM exam_sections WHERE exam_id = ? ORDER BY sort_order', [exam.id]);
        for (const section of sections) {
            section.questions = dbAll(`
        SELECT q.*, esq.sort_order as question_order
        FROM exam_section_questions esq
        JOIN questions q ON esq.question_id = q.id
        WHERE esq.section_id = ?
        ORDER BY esq.sort_order
      `, [section.id]);

            // Attach test case count for each question
            for (const q of section.questions) {
                const tc = dbGet('SELECT COUNT(*) as count FROM test_cases WHERE question_id = ?', [q.id]);
                q.test_case_count = tc ? tc.count : 0;
            }
        }

        exam.sections = sections;
        res.json(exam);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Create exam
router.post('/', (req, res) => {
    try {
        const { name, description, duration_minutes, timer_mode, per_question_time_minutes, adminUsername } = req.body;
        const result = dbRun(
            'INSERT INTO exams (name, description, duration_minutes, timer_mode, per_question_time_minutes, created_by) VALUES (?, ?, ?, ?, ?, ?)',
            [name, description || '', duration_minutes || 60, timer_mode || 'global', per_question_time_minutes || 0, adminUsername || 'admin']
        );
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'CREATE_EXAM', `Created exam: ${name}`]);
        res.json({ success: true, id: result.lastInsertRowid });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Update exam
router.put('/:id', (req, res) => {
    try {
        const { name, description, duration_minutes, timer_mode, per_question_time_minutes, is_active, adminUsername } = req.body;
        dbRun(
            'UPDATE exams SET name=?, description=?, duration_minutes=?, timer_mode=?, per_question_time_minutes=?, is_active=?, updated_at=CURRENT_TIMESTAMP WHERE id=?',
            [name, description || '', duration_minutes || 60, timer_mode || 'global', per_question_time_minutes || 0, is_active || 0, parseInt(req.params.id)]
        );
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'UPDATE_EXAM', `Updated exam ID: ${req.params.id}`]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Delete exam
router.delete('/:id', (req, res) => {
    try {
        const id = parseInt(req.params.id);
        dbRun('DELETE FROM exam_section_questions WHERE section_id IN (SELECT id FROM exam_sections WHERE exam_id = ?)', [id]);
        dbRun('DELETE FROM exam_sections WHERE exam_id = ?', [id]);
        dbRun('DELETE FROM student_exams WHERE exam_id = ?', [id]);
        dbRun('DELETE FROM student_answers WHERE exam_id = ?', [id]);
        dbRun('DELETE FROM exams WHERE id = ?', [id]);
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            ['admin', 'DELETE_EXAM', `Deleted exam ID: ${id}`]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Toggle exam active status
router.post('/:id/toggle-active', (req, res) => {
    try {
        const exam = dbGet('SELECT * FROM exams WHERE id = ?', [parseInt(req.params.id)]);
        if (!exam) return res.status(404).json({ error: 'Exam not found' });
        const newStatus = exam.is_active ? 0 : 1;
        dbRun('UPDATE exams SET is_active = ? WHERE id = ?', [newStatus, exam.id]);
        res.json({ success: true, is_active: newStatus });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== SECTIONS ====================

// Add section to exam
router.post('/:id/sections', (req, res) => {
    try {
        const { name, difficulty, num_questions } = req.body;
        const examId = parseInt(req.params.id);
        const maxOrder = dbGet('SELECT MAX(sort_order) as mx FROM exam_sections WHERE exam_id = ?', [examId]);
        const order = (maxOrder?.mx || 0) + 1;
        const result = dbRun(
            'INSERT INTO exam_sections (exam_id, name, difficulty, num_questions, sort_order) VALUES (?, ?, ?, ?, ?)',
            [examId, name, difficulty || 'medium', num_questions || 1, order]
        );
        res.json({ success: true, id: result.lastInsertRowid });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Delete section
router.delete('/sections/:sectionId', (req, res) => {
    try {
        const sectionId = parseInt(req.params.sectionId);
        dbRun('DELETE FROM exam_section_questions WHERE section_id = ?', [sectionId]);
        dbRun('DELETE FROM exam_sections WHERE id = ?', [sectionId]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== SECTION QUESTIONS ====================

// Add question to section
router.post('/sections/:sectionId/questions', (req, res) => {
    try {
        const { question_id } = req.body;
        const sectionId = parseInt(req.params.sectionId);
        const maxOrder = dbGet('SELECT MAX(sort_order) as mx FROM exam_section_questions WHERE section_id = ?', [sectionId]);
        const order = (maxOrder?.mx || 0) + 1;
        dbRun(
            'INSERT OR IGNORE INTO exam_section_questions (section_id, question_id, sort_order) VALUES (?, ?, ?)',
            [sectionId, parseInt(question_id), order]
        );
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Remove question from section
router.delete('/sections/:sectionId/questions/:questionId', (req, res) => {
    try {
        dbRun('DELETE FROM exam_section_questions WHERE section_id = ? AND question_id = ?',
            [parseInt(req.params.sectionId), parseInt(req.params.questionId)]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== ASSIGN EXAM TO STUDENTS ====================

router.post('/:id/assign', (req, res) => {
    try {
        const examId = parseInt(req.params.id);
        const { roll_numbers, roll_start, roll_end, adminUsername } = req.body;

        let rolls = [];
        if (roll_numbers && Array.isArray(roll_numbers)) {
            rolls = roll_numbers;
        } else if (roll_start && roll_end) {
            // Generate roll range
            const start = parseInt(roll_start);
            const end = parseInt(roll_end);
            const prefix = roll_start.replace(/\d+$/, '');
            for (let i = start; i <= end; i++) {
                rolls.push(prefix ? prefix + i : String(i));
            }
            if (rolls.length === 0) {
                for (let i = parseInt(roll_start.match(/\d+/)?.[0] || 0); i <= parseInt(roll_end.match(/\d+/)?.[0] || 0); i++) {
                    rolls.push(prefix + i);
                }
            }
        }

        if (rolls.length === 0) {
            return res.status(400).json({ error: 'No roll numbers specified' });
        }

        const exam = dbGet('SELECT * FROM exams WHERE id = ?', [examId]);
        if (!exam) return res.status(404).json({ error: 'Exam not found' });

        let assigned = 0;
        for (const roll of rolls) {
            try {
                // Create student if not exists
                dbRun('INSERT OR IGNORE INTO students (roll_number) VALUES (?)', [roll.trim()]);
                // Assign exam
                dbRun(
                    'INSERT OR IGNORE INTO student_exams (roll_number, exam_id, status, remaining_time_seconds) VALUES (?, ?, ?, ?)',
                    [roll.trim(), examId, 'assigned', exam.duration_minutes * 60]
                );
                assigned++;
            } catch (e) { /* skip duplicates */ }
        }

        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [adminUsername || 'admin', 'ASSIGN_EXAM', `Assigned exam ${examId} to ${assigned} students`]);

        res.json({ success: true, assigned });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
