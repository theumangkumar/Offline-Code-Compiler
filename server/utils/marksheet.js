/**
 * Marksheet Generation v2.5
 * Generate Excel-compatible CSV marksheets and individual reports
 */

const { createObjectCsvWriter } = require('csv-writer');
const path = require('path');
const fs = require('fs');
const { dbAll, dbGet } = require('../database/init');

const EXPORT_DIR = path.join(__dirname, '..', '..', 'exports');
if (!fs.existsSync(EXPORT_DIR)) fs.mkdirSync(EXPORT_DIR, { recursive: true });

/**
 * Generate complete marksheet for an exam
 */
function generateMarksheet(examId) {
    const exam = dbGet('SELECT * FROM exams WHERE id = ?', [examId]);
    if (!exam) return null;

    const sections = dbAll('SELECT * FROM exam_sections WHERE exam_id = ? ORDER BY sort_order', [examId]);
    const studentExams = dbAll('SELECT * FROM student_exams WHERE exam_id = ?', [examId]);

    const results = [];

    for (const se of studentExams) {
        const student = dbGet('SELECT * FROM students WHERE roll_number = ?', [se.roll_number]);
        const violations = dbGet('SELECT COUNT(*) as count FROM activity_logs WHERE roll_number = ?', [se.roll_number]);
        const plagiarismFlag = dbGet('SELECT COUNT(*) as count FROM plagiarism_reports WHERE (roll_number_1 = ? OR roll_number_2 = ?) AND flagged = 1',
            [se.roll_number, se.roll_number]);

        let totalScore = 0;
        let totalMaxMarks = 0;
        const sectionScores = {};

        for (const section of sections) {
            const questions = dbAll(`
        SELECT q.* FROM exam_section_questions esq
        JOIN questions q ON esq.question_id = q.id
        WHERE esq.section_id = ?
      `, [section.id]);

            let sectionScore = 0;
            let sectionMax = 0;

            for (const q of questions) {
                const submission = dbGet(
                    'SELECT * FROM submissions WHERE roll_number = ? AND question_id = ? AND exam_id = ? ORDER BY score DESC LIMIT 1',
                    [se.roll_number, q.id, examId]
                );

                const qMax = q.max_marks || 100;
                sectionMax += qMax;

                if (submission) {
                    // Calculate actual score from weighted test cases
                    let qScore = 0;
                    try {
                        const detailed = JSON.parse(submission.detailed_scores || '[]');
                        if (detailed.length > 0) {
                            qScore = detailed.reduce((sum, tc) => sum + (tc.passed ? tc.weight : 0), 0);
                        } else {
                            qScore = submission.score;
                        }
                    } catch (e) {
                        qScore = submission.score;
                    }
                    sectionScore += qScore;
                }
            }

            sectionScores[section.name] = { score: sectionScore, max: sectionMax };
            totalScore += sectionScore;
            totalMaxMarks += sectionMax;
        }

        results.push({
            roll_number: se.roll_number,
            name: student?.name || '',
            email: student?.email || '',
            total_score: totalScore,
            total_max_marks: totalMaxMarks,
            percentage: totalMaxMarks > 0 ? Math.round((totalScore / totalMaxMarks) * 10000) / 100 : 0,
            section_scores: sectionScores,
            violation_count: violations?.count || 0,
            plagiarism_flagged: (plagiarismFlag?.count || 0) > 0 ? 'Yes' : 'No',
            status: se.status
        });
    }

    // Sort by total score descending
    results.sort((a, b) => b.total_score - a.total_score);

    // Add rank
    results.forEach((r, i) => {
        r.rank = i + 1;
    });

    return {
        exam,
        sections: sections.map(s => s.name),
        results
    };
}

/**
 * Export marksheet as CSV (Excel-compatible)
 */
async function exportMarksheetCsv(examId) {
    const data = generateMarksheet(examId);
    if (!data) return null;

    const filePath = path.join(EXPORT_DIR, `marksheet_${data.exam.name.replace(/\s+/g, '_')}_${Date.now()}.csv`);

    // Build header
    const header = [
        { id: 'rank', title: 'Rank' },
        { id: 'roll_number', title: 'Roll Number' },
        { id: 'name', title: 'Name' },
        { id: 'email', title: 'Email' }
    ];

    // Add section columns
    for (const sectionName of data.sections) {
        header.push({ id: `section_${sectionName}`, title: `${sectionName} Score` });
    }

    header.push(
        { id: 'total_score', title: 'Total Score' },
        { id: 'total_max_marks', title: 'Max Marks' },
        { id: 'percentage', title: 'Percentage (%)' },
        { id: 'violation_count', title: 'Violations' },
        { id: 'plagiarism_flagged', title: 'Plagiarism Flag' },
        { id: 'status', title: 'Status' }
    );

    // Build records
    const records = data.results.map(r => {
        const record = {
            rank: r.rank,
            roll_number: r.roll_number,
            name: r.name,
            email: r.email,
            total_score: r.total_score,
            total_max_marks: r.total_max_marks,
            percentage: r.percentage,
            violation_count: r.violation_count,
            plagiarism_flagged: r.plagiarism_flagged,
            status: r.status
        };

        for (const sectionName of data.sections) {
            const ss = r.section_scores[sectionName];
            record[`section_${sectionName}`] = ss ? `${ss.score}/${ss.max}` : '0/0';
        }

        return record;
    });

    const writer = createObjectCsvWriter({ path: filePath, header });
    await writer.writeRecords(records);
    return filePath;
}

/**
 * Generate individual student performance report
 */
function getStudentReport(rollNumber, examId) {
    const student = dbGet('SELECT * FROM students WHERE roll_number = ?', [rollNumber]);
    const se = dbGet('SELECT * FROM student_exams WHERE roll_number = ? AND exam_id = ?', [rollNumber, examId]);
    if (!se) return null;

    const exam = dbGet('SELECT * FROM exams WHERE id = ?', [examId]);
    const sections = dbAll('SELECT * FROM exam_sections WHERE exam_id = ? ORDER BY sort_order', [examId]);

    const report = {
        student: { roll_number: rollNumber, name: student?.name || '', email: student?.email || '' },
        exam: { name: exam.name, duration: exam.duration_minutes },
        sections: [],
        totalScore: 0,
        totalMaxMarks: 0,
        violations: dbAll('SELECT * FROM activity_logs WHERE roll_number = ? ORDER BY created_at', [rollNumber]),
        plagiarismReports: dbAll('SELECT * FROM plagiarism_reports WHERE (roll_number_1 = ? OR roll_number_2 = ?) AND flagged = 1', [rollNumber, rollNumber])
    };

    for (const section of sections) {
        const questions = dbAll(`
      SELECT q.* FROM exam_section_questions esq
      JOIN questions q ON esq.question_id = q.id
      WHERE esq.section_id = ?
      ORDER BY esq.sort_order
    `, [section.id]);

        const sectionData = {
            name: section.name,
            difficulty: section.difficulty,
            questions: [],
            sectionScore: 0,
            sectionMax: 0
        };

        for (const q of questions) {
            const submission = dbGet(
                'SELECT * FROM submissions WHERE roll_number = ? AND question_id = ? AND exam_id = ?',
                [rollNumber, q.id, examId]
            );

            const qData = {
                title: q.title,
                maxMarks: q.max_marks || 100,
                score: 0,
                detailedScores: [],
                language: '',
                status: 'not_attempted'
            };

            if (submission) {
                qData.score = submission.score;
                qData.language = submission.language;
                qData.status = submission.status;
                try {
                    qData.detailedScores = JSON.parse(submission.detailed_scores || '[]');
                } catch (e) { }
            }

            sectionData.questions.push(qData);
            sectionData.sectionScore += qData.score;
            sectionData.sectionMax += qData.maxMarks;
        }

        report.sections.push(sectionData);
        report.totalScore += sectionData.sectionScore;
        report.totalMaxMarks += sectionData.sectionMax;
    }

    report.percentage = report.totalMaxMarks > 0 ? Math.round((report.totalScore / report.totalMaxMarks) * 10000) / 100 : 0;

    return report;
}

module.exports = { generateMarksheet, exportMarksheetCsv, getStudentReport };
