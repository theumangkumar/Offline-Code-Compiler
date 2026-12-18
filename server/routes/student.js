const express = require('express');
const router = express.Router();
const { dbGet, dbAll, dbRun } = require('../database/init');
const { compile, cleanSandbox } = require('../utils/compiler');
const { createBackup } = require('../utils/backup');

// ==================== Get Assigned Question (legacy) ====================
router.get('/question/:rollNumber', (req, res) => {
    try {
        const { rollNumber } = req.params;
        const assignment = dbGet(`
            SELECT sq.*, q.title, q.description, q.allowed_language, q.duration_minutes
            FROM student_questions sq
            JOIN questions q ON sq.question_id = q.id
            WHERE sq.roll_number = ? AND sq.is_submitted = 0
        `, [rollNumber]);

        if (!assignment) {
            return res.status(404).json({ error: 'No active exam found' });
        }

        const testCaseCount = dbGet('SELECT COUNT(*) as count FROM test_cases WHERE question_id = ?',
            [assignment.question_id]);

        res.json({
            question: {
                id: assignment.question_id,
                title: assignment.title,
                description: assignment.description,
                allowedLanguage: assignment.allowed_language,
                durationMinutes: assignment.duration_minutes,
                testCaseCount: testCaseCount ? testCaseCount.count : 0
            },
            examStartTime: assignment.exam_start_time,
            examEndTime: assignment.exam_end_time
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== Auto-Save (every 10 seconds) ====================
router.post('/auto-save', (req, res) => {
    try {
        const { rollNumber, questionId, examId, sectionId, code, language } = req.body;

        const existing = dbGet('SELECT id FROM student_answers WHERE roll_number = ? AND question_id = ? AND exam_id = ?',
            [rollNumber, questionId || 0, examId || 0]);

        if (existing) {
            dbRun(`UPDATE student_answers SET code = ?, language = ?, status = CASE WHEN status = 'not_visited' THEN 'not_answered' ELSE status END, last_saved_at = CURRENT_TIMESTAMP WHERE id = ?`,
                [code, language, existing.id]);
        } else {
            dbRun('INSERT INTO student_answers (roll_number, exam_id, section_id, question_id, code, language, status, last_saved_at) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)',
                [rollNumber, examId || 0, sectionId || 0, questionId, code, language, 'not_answered']);
        }

        // Update last activity on student_exams
        if (examId) {
            dbRun('UPDATE student_exams SET last_activity = CURRENT_TIMESTAMP WHERE roll_number = ? AND exam_id = ?',
                [rollNumber, examId]);
        }

        res.json({ success: true, savedAt: new Date().toISOString() });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== Update Answer Status ====================
router.post('/answer-status', (req, res) => {
    try {
        const { rollNumber, questionId, examId, status, markedForReview } = req.body;

        const existing = dbGet('SELECT id FROM student_answers WHERE roll_number = ? AND question_id = ? AND exam_id = ?',
            [rollNumber, questionId, examId || 0]);

        if (existing) {
            if (markedForReview !== undefined) {
                dbRun('UPDATE student_answers SET marked_for_review = ? WHERE id = ?', [markedForReview ? 1 : 0, existing.id]);
            }
            if (status) {
                dbRun('UPDATE student_answers SET status = ? WHERE id = ?', [status, existing.id]);
            }
        }

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== Save Remaining Time ====================
router.post('/save-time', (req, res) => {
    try {
        const { rollNumber, examId, remainingSeconds } = req.body;
        if (examId) {
            dbRun('UPDATE student_exams SET remaining_time_seconds = ?, last_activity = CURRENT_TIMESTAMP WHERE roll_number = ? AND exam_id = ?',
                [remainingSeconds, rollNumber, examId]);
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== Submit Single Question ====================
router.post('/submit', async (req, res) => {
    try {
        const { rollNumber, questionId, language, code, reason, examId, sectionId } = req.body;

        console.log(`[Submit] roll=${rollNumber} questionId=${questionId} examId=${examId} lang=${language} codeLen=${(code || '').length}`);

        // Validate required fields
        if (!rollNumber) return res.status(400).json({ error: 'Roll number is required' });
        if (!questionId) return res.status(400).json({ error: 'Question ID is required' });
        if (!language) return res.status(400).json({ error: 'Language is required' });
        if (!code || !code.trim()) return res.status(400).json({ error: 'Code cannot be empty' });

        // Verify question exists
        const question = dbGet('SELECT * FROM questions WHERE id = ?', [parseInt(questionId)]);
        if (!question) {
            console.error(`[Submit] Question ${questionId} not found in DB`);
            return res.status(404).json({ error: `Question ${questionId} not found` });
        }

        // Check if already submitted — delete old submission so we can re-evaluate with new code
        const existing = dbGet('SELECT * FROM submissions WHERE roll_number = ? AND question_id = ? AND (exam_id = ? OR exam_id IS NULL)',
            [rollNumber, parseInt(questionId), examId || null]);

        if (existing) {
            // Delete old submission to allow re-evaluation with new/corrected code
            dbRun('DELETE FROM submissions WHERE id = ?', [existing.id]);
            console.log(`[Submit] Deleted old submission #${existing.id} for re-evaluation`);
        }

        // Get test cases
        const testCases = dbAll('SELECT * FROM test_cases WHERE question_id = ?', [parseInt(questionId)]);

        let totalPassed = 0;
        let totalTests = testCases.length;
        let allOutput = '';
        let compilerError = '';
        let runtimeError = '';
        let totalScore = 0;
        let totalWeight = 0;
        let maxExecutionTime = 0;
        const detailedScores = [];

        if (testCases.length === 0) {
            const result = await compile(language, code, '', { rollNumber });
            allOutput = result.output;
            compilerError = result.compilerError;
            runtimeError = result.runtimeError;
        } else {
            for (let i = 0; i < testCases.length; i++) {
                const tc = testCases[i];
                const timeoutMs = tc.is_time_complexity_test ? (tc.time_limit_ms || 5000) : 10000;
                const result = await compile(language, code, tc.input, { rollNumber, timeoutMs });

                if (result.compilerError) {
                    compilerError = result.compilerError;
                    detailedScores.push({
                        testCase: i + 1,
                        status: 'CE',
                        weight: tc.weight || 10,
                        passed: false,
                        executionTime: 0,
                        hidden: tc.is_hidden === 1
                    });
                    totalWeight += tc.weight || 10;
                    break;
                }

                const actualOutput = (result.output || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
                const expectedOutput = (tc.expected_output || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
                // Primary: exact match. Fallback: normalized whitespace match (handles trailing newlines, extra spaces, etc.)
                const passed = actualOutput === expectedOutput ||
                    actualOutput.replace(/\s+/g, ' ').trim() === expectedOutput.replace(/\s+/g, ' ').trim();
                const weight = tc.weight || 10;

                // Debug logging for test case comparison
                if (!passed) {
                    console.log(`[Submit] TC ${i + 1} FAILED: actual=[${JSON.stringify(actualOutput)}] expected=[${JSON.stringify(expectedOutput)}]`);
                } else {
                    console.log(`[Submit] TC ${i + 1} PASSED`);
                }

                if (result.runtimeError && !result.output) {
                    runtimeError = result.runtimeError;
                }

                if (passed) {
                    totalPassed++;
                    totalScore += weight;
                }
                totalWeight += weight;

                if (result.executionTime > maxExecutionTime) {
                    maxExecutionTime = result.executionTime;
                }

                detailedScores.push({
                    testCase: i + 1,
                    status: result.status === 'AC' ? (passed ? 'AC' : 'WA') : result.status,
                    weight,
                    passed,
                    marks: passed ? weight : 0,
                    executionTime: result.executionTime,
                    hidden: tc.is_hidden === 1
                });

                allOutput += `Test Case ${i + 1}: ${passed ? 'PASSED' : 'FAILED'} (${passed ? weight : 0}/${weight} marks)`;
                if (result.status === 'TLE') allOutput += ' [TLE]';
                if (result.status === 'MLE') allOutput += ' [MLE]';
                if (result.status === 'RE') allOutput += ' [RE]';
                allOutput += '\n';
                if (!tc.is_hidden) {
                    allOutput += `  Expected: ${expectedOutput}\n`;
                    allOutput += `  Got: ${actualOutput}\n`;
                }
                allOutput += '\n';
            }
        }

        const score = totalWeight > 0 ? totalScore : (totalTests > 0 ? Math.round((totalPassed / totalTests) * 100) : 0);

        // Store submission
        dbRun(`
            INSERT INTO submissions (roll_number, question_id, exam_id, section_id, language, code, output, compiler_error, runtime_error, score, total_test_cases, passed_test_cases, detailed_scores, execution_time_ms, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            rollNumber, questionId, examId || null, sectionId || null, language, code,
            allOutput, compilerError, runtimeError,
            score, totalTests, totalPassed,
            JSON.stringify(detailedScores),
            maxExecutionTime,
            reason ? `auto-submitted: ${reason}` : 'submitted'
        ]);

        // Mark question as submitted (legacy)
        dbRun('UPDATE student_questions SET is_submitted = 1 WHERE roll_number = ? AND question_id = ?',
            [rollNumber, questionId]);

        // Upsert code + status into student_answers so code is preserved for exam resume
        const existingAnswer = dbGet('SELECT id FROM student_answers WHERE roll_number = ? AND question_id = ? AND exam_id = ?',
            [rollNumber, parseInt(questionId), examId || 0]);
        if (existingAnswer) {
            dbRun(`UPDATE student_answers SET code = ?, language = ?, status = 'answered', last_saved_at = CURRENT_TIMESTAMP WHERE id = ?`,
                [code, language, existingAnswer.id]);
        } else {
            dbRun('INSERT INTO student_answers (roll_number, exam_id, section_id, question_id, code, language, status, last_saved_at) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)',
                [rollNumber, examId || 0, sectionId || 0, parseInt(questionId), code, language, 'answered']);
        }

        if (reason) {
            dbRun('INSERT INTO activity_logs (roll_number, event_type, details) VALUES (?, ?, ?)',
                [rollNumber, 'AUTO_SUBMIT', reason]);
        }

        createBackup();

        res.json({
            success: true,
            score,
            totalTestCases: totalTests,
            passedTestCases: totalPassed,
            output: allOutput,
            compilerError,
            runtimeError,
            detailedScores,
            executionTime: maxExecutionTime
        });
    } catch (error) {
        console.error('Submit error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ==================== Submit Entire Exam (v2.5) ====================
router.post('/submit-exam', async (req, res) => {
    try {
        const { rollNumber, examId, reason } = req.body;

        // Get all saved answers
        const answers = dbAll('SELECT * FROM student_answers WHERE roll_number = ? AND exam_id = ?',
            [rollNumber, examId]);

        let totalExamScore = 0;
        let totalExamMax = 0;
        const questionResults = [];

        for (const answer of answers) {
            if (!answer.code || answer.code.trim() === '') continue;

            // Check if already submitted
            const existingSub = dbGet('SELECT * FROM submissions WHERE roll_number = ? AND question_id = ? AND exam_id = ?',
                [rollNumber, answer.question_id, examId]);

            if (existingSub) {
                totalExamScore += existingSub.score;
                const q = dbGet('SELECT max_marks FROM questions WHERE id = ?', [answer.question_id]);
                totalExamMax += q?.max_marks || 100;
                continue;
            }

            // Get test cases and evaluate
            const testCases = dbAll('SELECT * FROM test_cases WHERE question_id = ?', [answer.question_id]);
            let passed = 0;
            let score = 0;
            let totalWeight = 0;
            const detailed = [];

            for (let i = 0; i < testCases.length; i++) {
                const tc = testCases[i];
                const timeoutMs = tc.is_time_complexity_test ? (tc.time_limit_ms || 5000) : 10000;
                const result = await compile(answer.language, answer.code, tc.input, { rollNumber, timeoutMs });

                if (result.compilerError) {
                    detailed.push({ testCase: i + 1, status: 'CE', weight: tc.weight || 10, passed: false });
                    totalWeight += tc.weight || 10;
                    break;
                }

                const actual = (result.output || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
                const expected = (tc.expected_output || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
                // Primary: exact match. Fallback: normalized whitespace match
                const ok = actual === expected ||
                    actual.replace(/\s+/g, ' ').trim() === expected.replace(/\s+/g, ' ').trim();
                const w = tc.weight || 10;

                if (ok) { passed++; score += w; }
                totalWeight += w;

                detailed.push({
                    testCase: i + 1,
                    status: result.status === 'AC' ? (ok ? 'AC' : 'WA') : result.status,
                    weight: w,
                    passed: ok,
                    marks: ok ? w : 0
                });
            }

            dbRun(`INSERT INTO submissions (roll_number, question_id, exam_id, section_id, language, code, score, total_test_cases, passed_test_cases, detailed_scores, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [rollNumber, answer.question_id, examId, answer.section_id, answer.language, answer.code,
                    score, testCases.length, passed, JSON.stringify(detailed),
                    reason ? `auto-submitted: ${reason}` : 'submitted']);

            totalExamScore += score;
            const q = dbGet('SELECT max_marks FROM questions WHERE id = ?', [answer.question_id]);
            totalExamMax += q?.max_marks || 100;

            questionResults.push({ questionId: answer.question_id, score, total: totalWeight });
        }

        // Mark exam as completed
        dbRun('UPDATE student_exams SET status = ?, remaining_time_seconds = 0 WHERE roll_number = ? AND exam_id = ?',
            ['completed', rollNumber, examId]);

        // Clean sandbox
        cleanSandbox(rollNumber);
        createBackup();

        if (reason) {
            dbRun('INSERT INTO activity_logs (roll_number, event_type, details) VALUES (?, ?, ?)',
                [rollNumber, 'AUTO_SUBMIT_EXAM', reason]);
        }

        res.json({
            success: true,
            totalScore: totalExamScore,
            totalMaxMarks: totalExamMax,
            percentage: totalExamMax > 0 ? Math.round((totalExamScore / totalExamMax) * 10000) / 100 : 0,
            questionResults
        });
    } catch (error) {
        console.error('Submit exam error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ==================== Run Code (without submitting) ====================
router.post('/run', async (req, res) => {
    try {
        const { language, code, input, rollNumber } = req.body;
        const result = await compile(language, code, input || '', { rollNumber });
        res.json(result);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== Sample Input for a Question ====================
// Returns the first visible (non-hidden) test case input so the Run button
// can auto-supply stdin instead of immediately failing with EOFError.
router.get('/sample-input/:questionId', (req, res) => {
    try {
        const { questionId } = req.params;

        // Try non-hidden first
        let tc = dbGet('SELECT input FROM test_cases WHERE question_id = ? AND is_hidden = 0 ORDER BY id ASC LIMIT 1',
            [parseInt(questionId)]);

        // Fallback to any test case (hidden) if no visible one exists
        if (!tc) {
            tc = dbGet('SELECT input FROM test_cases WHERE question_id = ? ORDER BY id ASC LIMIT 1',
                [parseInt(questionId)]);
        }

        res.json({ input: tc ? tc.input : '' });
    } catch (error) {
        res.status(500).json({ error: error.message, input: '' });
    }
});

// ==================== Lock Exam for Malpractice ====================
// Pauses the exam (does NOT submit it). Saves code + remaining time.
// Admin uses /reactivate to resume; student logs back in and picks up from saved state.
router.post('/lock-malpractice', async (req, res) => {
    try {
        const { rollNumber, examId, reason, remainingSeconds, questionId, code, language, sectionId } = req.body;
        if (!rollNumber || !examId) {
            return res.status(400).json({ error: 'rollNumber and examId are required' });
        }

        // 1. Save current code so it is restored when student resumes
        if (questionId != null && code !== undefined) {
            const existing = dbGet(
                'SELECT id FROM student_answers WHERE roll_number = ? AND question_id = ? AND exam_id = ?',
                [rollNumber, questionId, examId]
            );
            if (existing) {
                dbRun('UPDATE student_answers SET code = ?, language = ?, last_saved_at = CURRENT_TIMESTAMP WHERE id = ?',
                    [code, language || 'Python', existing.id]);
            } else {
                dbRun('INSERT INTO student_answers (roll_number, exam_id, section_id, question_id, code, language, status, last_saved_at) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)',
                    [rollNumber, examId, sectionId || 0, questionId, code, language || 'Python', 'not_answered']);
            }
        }

        // 2. Persist remaining timer so it is restored on resume
        if (remainingSeconds != null) {
            dbRun('UPDATE student_exams SET remaining_time_seconds = ? WHERE roll_number = ? AND exam_id = ?',
                [remainingSeconds, rollNumber, examId]);
        }

        // 3. Mark exam as malpractice_locked (not submitted/completed)
        dbRun(`UPDATE student_exams SET status = 'malpractice_locked', malpractice_reason = ?, session_mac = NULL WHERE roll_number = ? AND exam_id = ?`,
            [reason || 'Malpractice detected', rollNumber, examId]);

        // 4. Block student account until admin reactivates
        dbRun('INSERT OR IGNORE INTO students (roll_number, is_blocked, status) VALUES (?, 1, ?)', [rollNumber, 'malpractice_locked']);
        dbRun("UPDATE students SET is_blocked = 1, status = 'malpractice_locked' WHERE roll_number = ?", [rollNumber]);

        // 5. Log it
        dbRun('INSERT INTO activity_logs (roll_number, event_type, details) VALUES (?, ?, ?)',
            [rollNumber, 'MALPRACTICE_LOCK', reason || 'Malpractice detected']);

        console.log(`[Malpractice] Exam paused for ${rollNumber}: ${reason}`);
        res.json({ success: true });
    } catch (error) {
        console.error('[lock-malpractice] Error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ==================== Log Activity ====================
router.post('/activity-log', (req, res) => {
    try {
        const { rollNumber, eventType, details, screenshotPath } = req.body;
        dbRun('INSERT INTO activity_logs (roll_number, event_type, details, screenshot_path) VALUES (?, ?, ?, ?)',
            [rollNumber, eventType, details, screenshotPath || null]);
        const count = dbGet('SELECT COUNT(*) as count FROM activity_logs WHERE roll_number = ?', [rollNumber]);
        res.json({
            success: true,
            violationCount: count ? count.count : 0,
            shouldTerminate: count && count.count >= 3
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==================== Log Violation (Anti-Cheat) ====================
router.post('/log-violation', (req, res) => {
    try {
        const { rollNumber, eventType, details, examId, terminate } = req.body;

        // Log the violation
        dbRun('INSERT INTO activity_logs (roll_number, event_type, details) VALUES (?, ?, ?)',
            [rollNumber, eventType, details || '']);

        // Count total violations for this student
        const count = dbGet('SELECT COUNT(*) as count FROM activity_logs WHERE roll_number = ? AND event_type IN (?, ?, ?, ?, ?, ?, ?, ?)',
            [rollNumber, 'FOCUS_LOST', 'TAB_SWITCH', 'SCREENSHOT_ATTEMPT', 'RESTRICTED_KEY', 'RIGHT_CLICK', 'COPY_ATTEMPT', 'PASTE_ATTEMPT', 'FORCE_END']);

        const violationCount = count ? count.count : 0;
        const shouldTerminate = terminate || violationCount >= 3;

        if (shouldTerminate) {
            // Block the student from re-logging in
            dbRun('INSERT OR IGNORE INTO students (roll_number) VALUES (?)', [rollNumber]);
            dbRun('UPDATE students SET is_blocked = 1 WHERE roll_number = ?', [rollNumber]);

            // Mark exam as completed if examId provided
            if (examId) {
                dbRun('UPDATE student_exams SET status = ?, remaining_time_seconds = 0 WHERE roll_number = ? AND exam_id = ?',
                    ['completed', rollNumber, examId]);
            }

            // Also mark legacy assignments as submitted
            dbRun('UPDATE student_questions SET is_submitted = 1 WHERE roll_number = ? AND is_submitted = 0',
                [rollNumber]);

            // Log the termination
            dbRun('INSERT INTO activity_logs (roll_number, event_type, details) VALUES (?, ?, ?)',
                [rollNumber, 'EXAM_TERMINATED', `Exam auto-terminated due to: ${eventType} - ${details}. Student blocked.`]);
        }

        res.json({
            success: true,
            violationCount,
            shouldTerminate,
            terminated: shouldTerminate
        });
    } catch (error) {
        console.error('Log violation error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ==================== Check Exam Status ====================
router.get('/exam-status/:rollNumber', (req, res) => {
    try {
        const { rollNumber } = req.params;

        // Check v2.5 exam
        const studentExam = dbGet(`
            SELECT se.*, e.name as exam_name
            FROM student_exams se
            LEFT JOIN exams e ON se.exam_id = e.id
            WHERE se.roll_number = ?
            ORDER BY se.created_at DESC LIMIT 1
        `, [rollNumber]);

        if (studentExam) {
            return res.json({
                hasExam: true,
                examMode: 'v2.5',
                isSubmitted: studentExam.status === 'completed' || studentExam.status === 'submitted',
                exam: studentExam
            });
        }

        // Legacy check
        const assignment = dbGet(`
            SELECT sq.*, q.title
            FROM student_questions sq
            JOIN questions q ON sq.question_id = q.id
            WHERE sq.roll_number = ?
            ORDER BY sq.assigned_at DESC LIMIT 1
        `, [rollNumber]);

        if (!assignment) {
            return res.json({ hasExam: false });
        }

        const submission = dbGet('SELECT * FROM submissions WHERE roll_number = ? AND question_id = ?',
            [rollNumber, assignment.question_id]);

        res.json({
            hasExam: true,
            examMode: 'legacy',
            isSubmitted: assignment.is_submitted === 1,
            submission: submission || null
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
