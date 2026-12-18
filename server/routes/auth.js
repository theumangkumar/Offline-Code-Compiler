const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { dbGet, dbAll, dbRun } = require('../database/init');
const { getMacAddress } = require('../utils/mac');

// Admin Login
router.post('/admin-login', (req, res) => {
    try {
        const { username, password } = req.body;

        if (!username || !password) {
            return res.status(400).json({ error: 'Username and password required' });
        }

        const hash = crypto.createHash('sha256').update(password).digest('hex');
        const admin = dbGet('SELECT * FROM admins WHERE username = ? AND password_hash = ?', [username, hash]);

        if (!admin) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        // Log admin login
        dbRun('INSERT INTO admin_audit (admin_username, action, details) VALUES (?, ?, ?)',
            [username, 'LOGIN', 'Admin logged in']);

        res.json({
            success: true,
            admin: { id: admin.id, username: admin.username },
            token: crypto.randomBytes(32).toString('hex')
        });
    } catch (error) {
        console.error('Admin login error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Student Login — v2.5 with exam support + crash resume
router.post('/student-login', (req, res) => {
    try {
        const { rollNumber } = req.body;

        if (!rollNumber) {
            return res.status(400).json({ error: 'Roll number required' });
        }

        // Check if student is blocked or restricted
        const student = dbGet('SELECT * FROM students WHERE roll_number = ?', [rollNumber]);
        if (student && student.is_blocked) {
            return res.status(403).json({ error: 'Your account has been blocked. Contact the administrator to reactivate.' });
        }
        if (student && student.status === 'restricted') {
            return res.status(403).json({ error: 'Your access has been restricted. Contact the administrator.' });
        }
        // Validate email format if student has an email on record
        if (student && student.email) {
            if (!student.email.toLowerCase().endsWith('@gitam.in')) {
                return res.status(403).json({ error: 'Invalid email on record. Contact the administrator to update your details.' });
            }
        }

        // Check MAC address
        const currentMac = getMacAddress();
        if (currentMac) {
            const allowedDevice = dbGet('SELECT * FROM allowed_devices WHERE mac_address = ?', [currentMac]);
            if (!allowedDevice) {
                const deviceCount = dbGet('SELECT COUNT(*) as count FROM allowed_devices');
                if (deviceCount && deviceCount.count > 0) {
                    return res.status(403).json({
                        error: 'This device is not registered for exams',
                        mac: currentMac
                    });
                }
            }
        }

        // Check exam window
        const examWindow = dbGet('SELECT * FROM exam_window WHERE is_active = 1 ORDER BY id DESC LIMIT 1');
        if (examWindow) {
            const now = new Date();
            const start = new Date(examWindow.start_time);
            const end = new Date(examWindow.end_time);

            if (now < start) {
                return res.status(403).json({ error: `Exam has not started yet. Start time: ${examWindow.start_time}` });
            }
            if (now > end) {
                return res.status(403).json({ error: `Exam time has ended. End time: ${examWindow.end_time}` });
            }
        }

        // ========== v2.5: Check for active exam assignment ==========

        // First check if student has a v2.5 exam assigned
        let studentExam = dbGet(`
            SELECT se.*, e.name as exam_name, e.duration_minutes, e.timer_mode, e.per_question_time_minutes
            FROM student_exams se
            JOIN exams e ON se.exam_id = e.id
            WHERE se.roll_number = ? AND se.status NOT IN ('submitted', 'completed')
            ORDER BY se.created_at DESC LIMIT 1
        `, [rollNumber]);

        if (studentExam) {
            // v2.5 exam flow
            const examId = studentExam.exam_id;

            // Block login when exam is paused due to malpractice
            if (studentExam.status === 'malpractice_locked') {
                return res.status(403).json({
                    error: 'Your exam session has been paused due to a malpractice violation. Please contact your administrator to reactivate your session.',
                    malpracticeLocked: true
                });
            }

            // Check if this is a resume (exam was started before)
            if (studentExam.status === 'in_progress' || studentExam.status === 'crashed') {

                // ===== SESSION LOCK: one device per student =====
                // If this exam is actively in_progress from a known session MAC,
                // block ANY login from a DIFFERENT device.
                if (studentExam.status === 'in_progress' && studentExam.session_mac) {
                    const sessionMac = studentExam.session_mac;
                    // currentMac is '' when not running inside Electron (browser access)
                    // block non-Electron browser access OR different device MAC
                    if (!currentMac || (sessionMac !== currentMac)) {
                        const msg = !currentMac
                            ? 'Access denied. This exam must be taken in the official ExamPro application, not in a browser.'
                            : 'You are already logged in from another device. Contact the administrator if this is incorrect.';
                        return res.status(403).json({ error: msg });
                    }
                }

                // This is a crash resume scenario
                if (!studentExam.resume_approved && studentExam.resume_count > 0) {
                    // Need admin approval for resume
                    // Create resume request if not already pending
                    const existingRequest = dbGet(
                        'SELECT * FROM student_resume_requests WHERE roll_number = ? AND exam_id = ? AND status = ?',
                        [rollNumber, examId, 'pending']
                    );
                    if (!existingRequest) {
                        dbRun('INSERT INTO student_resume_requests (roll_number, exam_id, reason) VALUES (?, ?, ?)',
                            [rollNumber, examId, 'crash_recovery']);
                    }
                    return res.status(403).json({
                        error: 'Your exam was interrupted. Resume request has been sent to admin. Please wait for approval.',
                        needsResume: true,
                        examId
                    });
                }

                // Resume approved or first resume — allow; stamp session MAC
                dbRun('UPDATE student_exams SET status = ?, resume_count = resume_count + 1, resume_approved = 0, last_activity = CURRENT_TIMESTAMP, session_mac = ?, session_started_at = CURRENT_TIMESTAMP WHERE id = ?',
                    ['in_progress', currentMac || '', studentExam.id]);
            } else if (studentExam.status === 'assigned' || studentExam.status === 'resuming') {
                // First time starting OR resume approved — stamp session MAC
                const now = new Date().toISOString();
                const remainingSeconds = studentExam.remaining_time_seconds || (studentExam.duration_minutes * 60);
                const endTime = new Date(Date.now() + remainingSeconds * 1000).toISOString();

                dbRun('UPDATE student_exams SET status = ?, exam_start_time = COALESCE(exam_start_time, ?), exam_end_time = ?, remaining_time_seconds = ?, last_activity = CURRENT_TIMESTAMP, session_mac = ?, session_started_at = CURRENT_TIMESTAMP WHERE id = ?',
                    ['in_progress', now, endTime, remainingSeconds, currentMac || '', studentExam.id]);

                studentExam.exam_start_time = studentExam.exam_start_time || now;
                studentExam.exam_end_time = endTime;
            }

            // Get exam structure
            const sections = dbAll('SELECT * FROM exam_sections WHERE exam_id = ? ORDER BY sort_order', [examId]);
            console.log(`[ExamPro Auth] Exam ${examId}: Found ${sections.length} sections`);
            const examQuestions = [];

            for (const section of sections) {
                const questions = dbAll(`
                    SELECT q.*, esq.sort_order as question_order
                    FROM exam_section_questions esq
                    JOIN questions q ON esq.question_id = q.id
                    WHERE esq.section_id = ?
                    ORDER BY esq.sort_order
                `, [section.id]);

                console.log(`[ExamPro Auth] Section "${section.name}" (ID: ${section.id}): Found ${questions.length} questions`);

                for (const q of questions) {
                    const tc = dbGet('SELECT COUNT(*) as count FROM test_cases WHERE question_id = ?', [q.id]);
                    q.test_case_count = tc ? tc.count : 0;
                }

                examQuestions.push({
                    section: {
                        id: section.id,
                        name: section.name,
                        difficulty: section.difficulty,
                        num_questions: section.num_questions
                    },
                    questions
                });
            }

            console.log(`[ExamPro Auth] Total examQuestions entries: ${examQuestions.length}`);
            if (examQuestions.length > 0) {
                console.log(`[ExamPro Auth] First section questions count: ${examQuestions[0].questions.length}`);
            }

            // Fallback: if no questions found via exam_section_questions, load ALL questions directly
            const totalQuestionsInSections = examQuestions.reduce((sum, s) => sum + s.questions.length, 0);
            if (totalQuestionsInSections === 0) {
                console.warn(`[ExamPro Auth] No questions found in sections! Loading all questions as fallback.`);
                const allQuestions = dbAll('SELECT * FROM questions ORDER BY id');
                console.log(`[ExamPro Auth] Fallback: Found ${allQuestions.length} total questions in DB`);

                if (allQuestions.length > 0) {
                    // Attach test case counts
                    for (const q of allQuestions) {
                        const tc = dbGet('SELECT COUNT(*) as count FROM test_cases WHERE question_id = ?', [q.id]);
                        q.test_case_count = tc ? tc.count : 0;
                    }

                    // If sections exist but have no questions, put all questions in the first section
                    if (examQuestions.length > 0) {
                        examQuestions[0].questions = allQuestions;
                    } else {
                        // No sections at all — create a default one
                        examQuestions.push({
                            section: {
                                id: 0,
                                name: 'General',
                                difficulty: 'medium',
                                num_questions: allQuestions.length
                            },
                            questions: allQuestions
                        });
                    }
                    console.log(`[ExamPro Auth] Fallback loaded ${allQuestions.length} questions into sections`);
                }
            }

            // Get saved answers (for resume)
            const savedAnswers = dbAll('SELECT * FROM student_answers WHERE roll_number = ? AND exam_id = ?',
                [rollNumber, examId]);

            // Update attempt count
            dbRun('INSERT OR IGNORE INTO students (roll_number) VALUES (?)', [rollNumber]);
            dbRun('UPDATE students SET attempt_count = attempt_count + 1 WHERE roll_number = ?', [rollNumber]);

            // Refresh studentExam data
            studentExam = dbGet('SELECT se.*, e.name as exam_name, e.duration_minutes, e.timer_mode, e.per_question_time_minutes FROM student_exams se JOIN exams e ON se.exam_id = e.id WHERE se.id = ?', [studentExam.id]);

            return res.json({
                success: true,
                rollNumber,
                examMode: 'v2.5',
                exam: {
                    id: examId,
                    name: studentExam.exam_name,
                    durationMinutes: studentExam.duration_minutes,
                    timerMode: studentExam.timer_mode,
                    perQuestionTimeMinutes: studentExam.per_question_time_minutes
                },
                sections: examQuestions,
                savedAnswers,
                remainingTimeSeconds: studentExam.remaining_time_seconds || (studentExam.duration_minutes * 60),
                examStartTime: studentExam.exam_start_time,
                examEndTime: studentExam.exam_end_time,
                isResume: studentExam.resume_count > 0
            });
        }

        // ========== Fallback: v1 legacy single-question flow ==========

        let assignment = dbGet(`
            SELECT sq.*, q.title, q.description, q.allowed_language, q.duration_minutes
            FROM student_questions sq
            JOIN questions q ON sq.question_id = q.id
            WHERE sq.roll_number = ? AND sq.is_submitted = 0
        `, [rollNumber]);

        if (!assignment) {
            const submitted = dbGet(`
                SELECT sq.*, q.title
                FROM student_questions sq
                JOIN questions q ON sq.question_id = q.id
                WHERE sq.roll_number = ? AND sq.is_submitted = 1
            `, [rollNumber]);
            if (submitted) {
                return res.status(403).json({ error: 'You have already submitted your exam.' });
            }

            // ---- ENROLLMENT GATE ----
            // Only students added to the students table by an admin are allowed.
            // If this roll number is completely unknown, deny login.
            const knownStudent = dbGet('SELECT * FROM students WHERE roll_number = ?', [rollNumber]);
            if (!knownStudent) {
                return res.status(403).json({
                    error: 'You are not enrolled for this exam. Please contact the administrator.'
                });
            }

            // Known student but no exam assigned yet
            return res.status(403).json({
                error: 'No exam has been assigned to you yet. Please contact the administrator.'
            });
        }

        const testCaseCount = dbGet('SELECT COUNT(*) as count FROM test_cases WHERE question_id = ?', [assignment.question_id]);

        // Check for saved code (auto-save restore)
        const savedAnswer = dbGet('SELECT * FROM student_answers WHERE roll_number = ? AND question_id = ?',
            [rollNumber, assignment.question_id]);

        res.json({
            success: true,
            rollNumber,
            examMode: 'legacy',
            question: {
                id: assignment.question_id,
                title: assignment.title,
                description: assignment.description,
                allowedLanguage: assignment.allowed_language,
                durationMinutes: assignment.duration_minutes,
                testCaseCount: testCaseCount ? testCaseCount.count : 0
            },
            examStartTime: assignment.exam_start_time,
            examEndTime: assignment.exam_end_time,
            savedCode: savedAnswer ? savedAnswer.code : null,
            savedLanguage: savedAnswer ? savedAnswer.language : null
        });
    } catch (error) {
        console.error('Student login error:', error);
        res.status(500).json({ error: 'Server error: ' + error.message });
    }
});

// Check resume status
router.get('/resume-status/:rollNumber', (req, res) => {
    try {
        const { rollNumber } = req.params;
        const request = dbGet(
            'SELECT * FROM student_resume_requests WHERE roll_number = ? AND status = ? ORDER BY created_at DESC LIMIT 1',
            [rollNumber, 'pending']
        );
        const approved = dbGet(
            'SELECT * FROM student_resume_requests WHERE roll_number = ? AND status = ? ORDER BY created_at DESC LIMIT 1',
            [rollNumber, 'approved']
        );
        res.json({
            pending: !!request,
            approved: !!approved,
            request: request || approved || null
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Get current MAC address
router.get('/mac-address', (req, res) => {
    const mac = getMacAddress();
    res.json({ mac });
});

module.exports = router;
