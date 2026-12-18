const API = 'http://localhost:3000/api';
const adminUsername = sessionStorage.getItem('adminUsername') || 'admin';
let liveMonitorInterval = null;

// ==================== Section Navigation ====================
function showSection(name) {
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById('section-' + name)?.classList.add('active');
  document.querySelector(`[data-section="${name}"]`)?.classList.add('active');

  // Cleanup live monitor if navigating away
  if (name !== 'live-monitor' && liveMonitorInterval) {
    clearInterval(liveMonitorInterval);
    liveMonitorInterval = null;
  }

  // Load data based on section
  switch (name) {
    case 'dashboard': loadStats(); break;
    case 'exams': loadExams(); break;
    case 'questions': loadQuestions(); break;
    case 'test-cases': loadTestCaseSection(); break;
    case 'students': loadStudents(); break;
    case 'live-monitor': startLiveMonitor(); break;
    case 'submissions': loadSubmissions(); break;
    case 'plagiarism': loadPlagiarismReports(); break;
    case 'marksheet': loadExamSelect('marksheet-exam-select'); break;
    case 'devices': loadDevices(); break;
    case 'exam-window': loadExamWindow(); break;
    case 'logs': loadLogs(); break;
    case 'audit': loadAudit(); break;
  }
}

// ==================== Dashboard Stats ====================
async function loadStats() {
  try {
    const res = await fetch(`${API}/admin/stats`);
    const stats = await res.json();
    document.getElementById('stats-grid').innerHTML = `
            <div class="stat-card"><div class="stat-value">${stats.questions}</div><div class="stat-label">Questions</div></div>
            <div class="stat-card"><div class="stat-value">${stats.exams}</div><div class="stat-label">Exams</div></div>
            <div class="stat-card"><div class="stat-value">${stats.activeExams}</div><div class="stat-label">Active Exams</div></div>
            <div class="stat-card"><div class="stat-value">${stats.students}</div><div class="stat-label">Students</div></div>
            <div class="stat-card"><div class="stat-value">${stats.activeStudents}</div><div class="stat-label">Active Now</div></div>
            <div class="stat-card"><div class="stat-value">${stats.submissions}</div><div class="stat-label">Submissions</div></div>
            <div class="stat-card"><div class="stat-value">${stats.violations}</div><div class="stat-label">Violations</div></div>
            <div class="stat-card"><div class="stat-value">${stats.flaggedPlagiarism}</div><div class="stat-label">Plagiarism Flags</div></div>
            <div class="stat-card"><div class="stat-value">${stats.devices}</div><div class="stat-label">Devices</div></div>
        `;
  } catch (e) { showToast('Failed to load stats', 'error'); }
}

// ==================== Exams ====================
async function loadExams() {
  try {
    const res = await fetch(`${API}/admin/exams`);
    const exams = await res.json();
    let html = '<table><thead><tr><th>Name</th><th>Duration</th><th>Timer</th><th>Sections</th><th>Students</th><th>Status</th><th>Actions</th></tr></thead><tbody>';
    for (const e of exams) {
      html += `<tr>
                <td>${e.name}</td>
                <td>${e.duration_minutes} min</td>
                <td>${e.timer_mode}</td>
                <td>${e.section_count}</td>
                <td>${e.student_count}</td>
                <td><span class="badge ${e.is_active ? 'badge-success' : 'badge-secondary'}">${e.is_active ? 'Active' : 'Inactive'}</span></td>
                <td>
                    <button class="btn btn-sm btn-secondary" onclick="viewExamDetail(${e.id})">Details</button>
                    <button class="btn btn-sm btn-secondary" onclick="toggleExamActive(${e.id})">${e.is_active ? 'Deactivate' : 'Activate'}</button>
                    <button class="btn btn-sm btn-secondary" onclick="openAssignModal(${e.id})">Assign</button>
                    <button class="btn btn-sm btn-danger" onclick="deleteExam(${e.id})">Delete</button>
                </tr>`;
    }
    html += '</tbody></table>';
    if (exams.length === 0) html = '<p class="text-muted">No exams created yet.</p>';
    document.getElementById('exams-list').innerHTML = html;
  } catch (e) { showToast('Failed to load exams', 'error'); }
}

async function createExam() {
  const name = document.getElementById('exam-name').value.trim();
  const duration = parseInt(document.getElementById('exam-duration').value) || 60;
  const timerMode = document.getElementById('exam-timer-mode').value;
  const perQTime = parseInt(document.getElementById('exam-per-q-time').value) || 15;
  const desc = document.getElementById('exam-description').value.trim();

  if (!name) { showToast('Exam name is required', 'error'); return; }

  try {
    const res = await fetch(`${API}/admin/exams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, description: desc, duration_minutes: duration, timer_mode: timerMode, per_question_time_minutes: perQTime, adminUsername })
    });
    const data = await res.json();
    if (data.success) {
      showToast('Exam created successfully!');
      document.getElementById('exam-name').value = '';
      document.getElementById('exam-description').value = '';
      loadExams();
    }
  } catch (e) { showToast('Failed to create exam', 'error'); }
}

async function viewExamDetail(examId) {
  try {
    const res = await fetch(`${API}/admin/exams/${examId}`);
    const exam = await res.json();
    const qRes = await fetch(`${API}/admin/questions`);
    const allQuestions = await qRes.json();

    let html = `<h3>${exam.name}</h3><p>${exam.description || ''}</p>
        <p><strong>Duration:</strong> ${exam.duration_minutes} min | <strong>Timer:</strong> ${exam.timer_mode}</p>`;

    // Sections
    html += '<h4 class="mt-3">Sections</h4>';
    for (const s of exam.sections) {
      html += `<div class="card mt-2" style="padding:14px">
                <div style="display:flex;justify-content:space-between;align-items:center">
                    <div><strong>${s.name}</strong> <span class="badge badge-${s.difficulty}">${s.difficulty}</span></div>
                    <button class="btn btn-sm btn-danger" onclick="deleteSection(${s.id},${examId})">Delete</button>
                </div>
                <div class="mt-2">`;

      if (s.questions.length > 0) {
        html += '<table><thead><tr><th>Title</th><th>Difficulty</th><th>Marks</th><th>Tests</th><th>Actions</th></tr></thead><tbody>';
        for (const q of s.questions) {
          html += `<tr><td>${q.title}</td><td><span class="badge badge-${q.difficulty}">${q.difficulty}</span></td><td>${q.max_marks}</td><td>${q.test_case_count}</td><td><button class="btn btn-sm btn-danger" onclick="removeQuestionFromSection(${s.id},${q.id},${examId})">Remove</button></td></tr>`;
        }
        html += '</tbody></table>';
      } else {
        html += '<p class="text-muted">No questions added to this section.</p>';
      }

      // Add question to section dropdown
      html += `<div class="form-group mt-2"><select id="add-q-section-${s.id}">`;
      for (const q of allQuestions) {
        html += `<option value="${q.id}">${q.title} (${q.difficulty})</option>`;
      }
      html += `</select>
                <button class="btn btn-sm btn-primary mt-2" onclick="addQuestionToSection(${s.id},${examId})">Add Question</button>
            </div></div></div>`;
    }

    // Add section form
    html += `<div class="card mt-3" style="padding:14px">
            <h4>Add Section</h4>
            <div class="form-grid">
                <div class="form-group"><label>Section Name</label><input type="text" id="new-section-name" placeholder="e.g. Easy Coding"></div>
                <div class="form-group"><label>Difficulty</label><select id="new-section-diff"><option value="easy">Easy</option><option value="medium" selected>Medium</option><option value="hard">Hard</option></select></div>
                <div class="form-group"><label>Num Questions</label><input type="number" id="new-section-num" value="1"></div>
            </div>
            <button class="btn btn-primary mt-2" onclick="addSection(${examId})">Add Section</button>
        </div>`;

    document.getElementById('exam-detail-content').innerHTML = html;
    document.getElementById('exam-detail-modal').classList.remove('hidden');
  } catch (e) { showToast('Failed to load exam details', 'error'); }
}

async function addSection(examId) {
  const name = document.getElementById('new-section-name').value.trim();
  const difficulty = document.getElementById('new-section-diff').value;
  const num = parseInt(document.getElementById('new-section-num').value);
  if (!name) { showToast('Section name required', 'error'); return; }
  await fetch(`${API}/admin/exams/${examId}/sections`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, difficulty, num_questions: num })
  });
  showToast('Section added!');
  viewExamDetail(examId);
}

async function deleteSection(sectionId, examId) {
  await fetch(`${API}/admin/exams/sections/${sectionId}`, { method: 'DELETE' });
  showToast('Section deleted');
  viewExamDetail(examId);
}

async function addQuestionToSection(sectionId, examId) {
  const qId = document.getElementById(`add-q-section-${sectionId}`).value;
  await fetch(`${API}/admin/exams/sections/${sectionId}/questions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question_id: qId })
  });
  showToast('Question added to section!');
  viewExamDetail(examId);
}

async function removeQuestionFromSection(sectionId, questionId, examId) {
  await fetch(`${API}/admin/exams/sections/${sectionId}/questions/${questionId}`, { method: 'DELETE' });
  showToast('Question removed');
  viewExamDetail(examId);
}

async function toggleExamActive(examId) {
  await fetch(`${API}/admin/exams/${examId}/toggle-active`, { method: 'POST' });
  loadExams();
}

async function deleteExam(examId) {
  const ok = await showConfirmModal('Delete Exam', 'Delete this exam? This will remove all assignments.');
  if (!ok) return;
  await fetch(`${API}/admin/exams/${examId}`, { method: 'DELETE' });
  showToast('Exam deleted');
  loadExams();
}

function openAssignModal(examId) {
  document.getElementById('assign-exam-id').value = examId;
  document.getElementById('assign-exam-modal').classList.remove('hidden');
}

async function assignExam() {
  const examId = document.getElementById('assign-exam-id').value;
  const rollStart = document.getElementById('assign-roll-start').value.trim();
  const rollEnd = document.getElementById('assign-roll-end').value.trim();
  if (!rollStart || !rollEnd) { showToast('Fill in roll range', 'error'); return; }
  try {
    const res = await fetch(`${API}/admin/exams/${examId}/assign`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roll_start: rollStart, roll_end: rollEnd, adminUsername })
    });
    const data = await res.json();
    showToast(`Assigned to ${data.assigned} students!`);
    closeModal('assign-exam-modal');
    loadExams();
  } catch (e) { showToast('Assignment failed', 'error'); }
}

// ==================== Questions ====================
async function loadQuestions() {
  try {
    const res = await fetch(`${API}/admin/questions`);
    const questions = await res.json();
    let html = '<table><thead><tr><th>ID</th><th>Title</th><th>Difficulty</th><th>Marks</th><th>Languages</th><th>Tests</th><th>Actions</th></tr></thead><tbody>';
    for (const q of questions) {
      html += `<tr>
                <td>${q.id}</td>
                <td>${q.title}</td>
                <td><span class="badge badge-${q.difficulty}">${q.difficulty}</span></td>
                <td>${q.max_marks}</td>
                <td>${q.allowed_language}</td>
                <td>${q.test_case_count}</td>
                <td><button class="btn btn-sm btn-danger" onclick="deleteQuestion(${q.id})">Delete</button></td>
            </tr>`;
    }
    html += '</tbody></table>';
    if (questions.length === 0) html = '<p class="text-muted">No questions yet.</p>';
    document.getElementById('questions-list').innerHTML = html;
  } catch (e) { }
}

async function addQuestion() {
  const title = document.getElementById('q-title').value.trim();
  const desc = document.getElementById('q-description').value.trim();
  const lang = document.getElementById('q-language').value.trim();
  const dur = parseInt(document.getElementById('q-duration').value);
  const diff = document.getElementById('q-difficulty').value;
  const marks = parseInt(document.getElementById('q-max-marks').value);
  if (!title || !desc) { showToast('Title and description required', 'error'); return; }
  await fetch(`${API}/admin/questions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, description: desc, allowed_language: lang, duration_minutes: dur, difficulty: diff, max_marks: marks, adminUsername })
  });
  showToast('Question added!');
  document.getElementById('q-title').value = '';
  document.getElementById('q-description').value = '';
  loadQuestions();
}

async function deleteQuestion(id) {
  const ok = await showConfirmModal('Delete Question', 'Delete this question? This action cannot be undone.');
  if (!ok) return;
  await fetch(`${API}/admin/questions/${id}`, { method: 'DELETE' });
  showToast('Question deleted');
  loadQuestions();
}

// ==================== Test Cases ====================
async function loadTestCaseSection() {
  const qRes = await fetch(`${API}/admin/questions`);
  const questions = await qRes.json();
  const sel = document.getElementById('tc-question');
  sel.innerHTML = questions.map(q => `<option value="${q.id}">${q.title} (ID: ${q.id})</option>`).join('');
  loadAllTestCases(questions);
}

async function loadAllTestCases(questions) {
  let html = '';
  for (const q of questions) {
    const res = await fetch(`${API}/admin/test-cases/${q.id}`);
    const tcs = await res.json();
    if (tcs.length > 0) {
      html += `<h4 class="mt-3">${q.title}</h4><table><thead><tr><th>ID</th><th>Input</th><th>Expected</th><th>Hidden</th><th>Weight</th><th>TLE Test</th><th>Time Limit</th><th>Actions</th></tr></thead><tbody>`;
      for (const tc of tcs) {
        html += `<tr>
                    <td>${tc.id}</td>
                    <td><pre style="max-width:200px;overflow:auto;margin:0">${escHtml(tc.input)}</pre></td>
                    <td><pre style="max-width:200px;overflow:auto;margin:0">${escHtml(tc.expected_output)}</pre></td>
                    <td>${tc.is_hidden ? 'Yes' : 'No'}</td>
                    <td>${tc.weight}</td>
                    <td>${tc.is_time_complexity_test ? 'Yes' : 'No'}</td>
                    <td>${tc.time_limit_ms}ms</td>
                    <td><button class="btn btn-sm btn-danger" onclick="deleteTestCase(${tc.id})">Delete</button></td>
                </tr>`;
      }
      html += '</tbody></table>';
    }
  }
  if (!html) html = '<p class="text-muted">No test cases yet.</p>';
  document.getElementById('test-cases-list').innerHTML = html;
}

async function addTestCase() {
  const qId = document.getElementById('tc-question').value;
  const input = document.getElementById('tc-input').value;
  const output = document.getElementById('tc-output').value;
  const hidden = document.getElementById('tc-hidden').checked ? 1 : 0;
  const weight = parseInt(document.getElementById('tc-weight').value) || 10;
  const isTle = document.getElementById('tc-time-complexity').checked ? 1 : 0;
  const timeLimit = parseInt(document.getElementById('tc-time-limit').value) || 10000;
  if (!input && !output) { showToast('Input and output required', 'error'); return; }
  await fetch(`${API}/admin/test-cases`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question_id: qId, input, expected_output: output, is_hidden: hidden, weight, is_time_complexity_test: isTle, time_limit_ms: timeLimit, adminUsername })
  });
  showToast('Test case added!');
  document.getElementById('tc-input').value = '';
  document.getElementById('tc-output').value = '';
  loadTestCaseSection();
}

async function deleteTestCase(id) {
  await fetch(`${API}/admin/test-cases/${id}`, { method: 'DELETE' });
  showToast('Test case deleted');
  loadTestCaseSection();
}

// ==================== Students ====================
async function loadStudents() {
  try {
    const res = await fetch(`${API}/admin/students`);
    const students = await res.json();
    let html = '<table><thead><tr><th>Roll No</th><th>Name</th><th>Email</th><th>Status</th><th>Exams</th><th>Submissions</th><th>Violations</th><th>Actions</th></tr></thead><tbody>';
    for (const s of students) {
      const statusText = s.is_blocked
        ? (s.status === 'malpractice_locked' ? 'Malpractice Locked' : 'Blocked')
        : (s.status || 'active');
      const statusClass = s.is_blocked
        ? (s.status === 'malpractice_locked' ? 'badge-warning' : 'badge-danger')
        : (s.status === 'restricted' ? 'badge-warning' : 'badge-success');
      html += `<tr>
                <td>${s.roll_number}</td>
                <td>${s.name || '-'}</td>
                <td>${s.email || '-'}</td>
                <td><span class="badge ${statusClass}">${statusText}</span></td>
                <td>${s.exam_count || 0}</td>
                <td>${s.submission_count || 0}</td>
                <td>${s.violation_count || 0}</td>
                <td style="display:flex;gap:4px;flex-wrap:wrap">
                    <button class="btn btn-sm btn-secondary" onclick="openEditStudentModal('${s.roll_number}', '${(s.name || '').replace(/'/g, "\\'")}',' ${(s.email || '').replace(/'/g, "\\'")}')">Edit</button>
                    ${s.is_blocked
          ? `<button class="btn btn-sm btn-success" onclick="reactivateStudent('${s.roll_number}')">Reactivate</button>`
          : `<button class="btn btn-sm btn-warning" onclick="toggleBlock('${s.roll_number}', true)">Block</button>`
        }
                    ${(!s.is_blocked && s.status !== 'restricted')
          ? `<button class="btn btn-sm btn-secondary" onclick="restrictStudent('${s.roll_number}')">Restrict</button>`
          : ''
        }
                    <button class="btn btn-sm btn-danger" onclick="deleteStudent('${s.roll_number}')">Delete</button>
                </td>
            </tr>`;
    }
    html += '</tbody></table>';
    if (students.length === 0) html = '<p class="text-muted">No students yet. Add manually or import via CSV above.</p>';
    document.getElementById('students-list').innerHTML = html;
  } catch (e) { console.error('loadStudents error:', e); }

  loadResumeRequests();
}

async function addStudentManually() {
  const roll = document.getElementById('add-student-roll').value.trim();
  const name = document.getElementById('add-student-name').value.trim();
  const email = document.getElementById('add-student-email').value.trim();
  const errEl = document.getElementById('add-student-error');
  errEl.textContent = '';

  if (!roll) { errEl.textContent = 'Roll number is required'; return; }
  if (!email) { errEl.textContent = 'Email is required'; return; }
  if (!email.toLowerCase().endsWith('@gitam.in')) {
    errEl.textContent = 'Email must end with @gitam.in';
    return;
  }

  try {
    const res = await fetch(`${API}/admin/students`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rollNumber: roll, name, email, adminUsername })
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      errEl.textContent = data.error || 'Failed to add student';
      return;
    }
    showToast(`Student ${roll} added successfully!`);
    document.getElementById('add-student-roll').value = '';
    document.getElementById('add-student-name').value = '';
    document.getElementById('add-student-email').value = '';
    loadStudents();
  } catch (e) {
    errEl.textContent = 'Network error: ' + e.message;
  }
}

function openEditStudentModal(rollNumber, name, email) {
  document.getElementById('edit-student-roll-hidden').value = rollNumber;
  document.getElementById('edit-student-roll-display').value = rollNumber;
  document.getElementById('edit-student-name').value = (name || '').trim();
  document.getElementById('edit-student-email').value = (email || '').trim();
  document.getElementById('edit-student-error').textContent = '';
  document.getElementById('edit-student-modal').classList.remove('hidden');
}

async function saveStudentEdit() {
  const roll = document.getElementById('edit-student-roll-hidden').value;
  const name = document.getElementById('edit-student-name').value.trim();
  const email = document.getElementById('edit-student-email').value.trim();
  const errEl = document.getElementById('edit-student-error');
  errEl.textContent = '';

  if (email && !email.toLowerCase().endsWith('@gitam.in')) {
    errEl.textContent = 'Email must end with @gitam.in';
    return;
  }

  try {
    const res = await fetch(`${API}/admin/students/${roll}/edit`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, adminUsername })
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      errEl.textContent = data.error || 'Failed to save';
      return;
    }
    showToast('Student updated!');
    closeModal('edit-student-modal');
    loadStudents();
  } catch (e) {
    errEl.textContent = 'Network error: ' + e.message;
  }
}

async function deleteStudent(rollNumber) {
  const ok = await showConfirmModal('Delete Student', `Permanently delete student ${rollNumber}? This will remove all their exam data, submissions, and answers.`);
  if (!ok) return;
  try {
    const res = await fetch(`${API}/admin/students/${rollNumber}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminUsername })
    });
    const data = await res.json();
    if (data.success) {
      showToast(`Student ${rollNumber} deleted`);
      loadStudents();
    } else {
      showToast(data.error || 'Delete failed', 'error');
    }
  } catch (e) { showToast('Delete failed: ' + e.message, 'error'); }
}

async function restrictStudent(rollNumber) {
  const ok = await showConfirmModal('Restrict Student', `Restrict access for ${rollNumber}? They will not be able to log in.`);
  if (!ok) return;
  await fetch(`${API}/admin/students/${rollNumber}/restrict`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adminUsername })
  });
  showToast(`Student ${rollNumber} restricted`);
  loadStudents();
}

async function reactivateStudent(rollNumber) {
  const ok = await showConfirmModal('Reactivate Student', `Reactivate ${rollNumber}? Their exam will resume from where it was paused.`);
  if (!ok) return;
  try {
    const res = await fetch(`${API}/admin/students/${rollNumber}/reactivate`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminUsername })
    });
    const data = await res.json();
    showToast(data.message || `Student ${rollNumber} reactivated!`);
    loadStudents();
  } catch (e) { showToast('Reactivate failed', 'error'); }
}

async function importStudents() {
  const csvData = document.getElementById('csv-data').value.trim();
  if (!csvData) { showToast('Enter CSV data', 'error'); return; }
  try {
    const res = await fetch(`${API}/admin/students/import-csv`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csvData, adminUsername })
    });
    const data = await res.json();
    if (data.errors && data.errors.length > 0) {
      showToast(`Imported: ${data.imported}, Skipped: ${data.skipped}. Errors: ${data.errors.join('; ')}`, 'error');
    } else {
      showToast(`Imported: ${data.imported}, Skipped: ${data.skipped}`);
    }
    document.getElementById('csv-data').value = '';
    loadStudents();
  } catch (e) { showToast('Import failed', 'error'); }
}

async function toggleBlock(rollNumber, block) {
  await fetch(`${API}/admin/students/${rollNumber}/block`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ is_blocked: block, adminUsername })
  });
  showToast(block ? 'Student blocked' : 'Student unblocked');
  loadStudents();
}

async function resetStudent(rollNumber) {
  const ok = await showConfirmModal('Reset Student', `Reset all data for ${rollNumber}? This will clear all submissions, answers, and exam progress.`);
  if (!ok) return;
  await fetch(`${API}/admin/students/${rollNumber}/reset`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adminUsername })
  });
  showToast('Student reset');
  loadStudents();
}

async function loadResumeRequests() {
  try {
    const res = await fetch(`${API}/admin/students/resume-requests`);
    const requests = await res.json();
    const pending = requests.filter(r => r.status === 'pending');
    let html = '';
    if (pending.length > 0) {
      html = '<table><thead><tr><th>Roll Number</th><th>Student</th><th>Exam</th><th>Reason</th><th>Time</th><th>Actions</th></tr></thead><tbody>';
      for (const r of pending) {
        html += `<tr>
                    <td>${r.roll_number}</td>
                    <td>${r.student_name || r.roll_number}</td>
                    <td>${r.exam_name || 'N/A'}</td>
                    <td>${r.reason}</td>
                    <td>${new Date(r.created_at).toLocaleString()}</td>
                    <td>
                        <button class="btn btn-sm btn-success" onclick="approveResume(${r.id})">Approve</button>
                        <button class="btn btn-sm btn-danger" onclick="denyResume(${r.id})">Deny</button>
                    </td>
                </tr>`;
      }
      html += '</tbody></table>';
    } else {
      html = '<p class="text-muted">No pending resume requests.</p>';
    }
    document.getElementById('resume-requests-list').innerHTML = html;
  } catch (e) { }
}

async function approveResume(id) {
  await fetch(`${API}/admin/students/resume-requests/${id}/approve`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adminUsername })
  });
  showToast('Resume approved!');
  loadStudents();
}

async function denyResume(id) {
  await fetch(`${API}/admin/students/resume-requests/${id}/deny`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adminUsername })
  });
  showToast('Resume denied');
  loadStudents();
}

// ==================== Live Monitor ====================
async function startLiveMonitor() {
  await loadExamSelect('monitor-exam-filter');
  loadLiveMonitor();
  if (liveMonitorInterval) clearInterval(liveMonitorInterval);
  liveMonitorInterval = setInterval(loadLiveMonitor, 5000);
}

async function loadLiveMonitor() {
  try {
    const examId = document.getElementById('monitor-exam-filter')?.value || '';
    const url = examId ? `${API}/admin/live-monitor?exam_id=${examId}` : `${API}/admin/live-monitor`;
    const res = await fetch(url);
    const data = await res.json();

    // Summary
    document.getElementById('monitor-summary').innerHTML = `
            <div class="stat-card"><div class="stat-value">${data.summary.total}</div><div class="stat-label">Total</div></div>
            <div class="stat-card"><div class="stat-value" style="color:var(--success)">${data.summary.active}</div><div class="stat-label">Active</div></div>
            <div class="stat-card"><div class="stat-value" style="color:var(--accent)">${data.summary.submitted}</div><div class="stat-label">Submitted</div></div>
            <div class="stat-card"><div class="stat-value" style="color:var(--danger)">${data.summary.disconnected}</div><div class="stat-label">Disconnected</div></div>
            <div class="stat-card"><div class="stat-value" style="color:var(--text-muted)">${data.summary.notStarted}</div><div class="stat-label">Not Started</div></div>
        `;

    // Student cards
    let html = '';
    for (const s of data.students) {
      const timeRemaining = s.remaining_time_seconds > 0 ? `${Math.floor(s.remaining_time_seconds / 60)}m ${s.remaining_time_seconds % 60}s` : 'N/A';
      html += `<div class="monitor-card ${s.statusColor}">
                <div class="mc-header">
                    <h4>${s.student_name || s.roll_number}</h4>
                    <span class="badge badge-${s.status === 'in_progress' ? 'success' : s.status === 'completed' ? 'primary' : 'secondary'}">${s.status}</span>
                </div>
                <div class="mc-detail">
                    <div>Roll: ${s.roll_number}</div>
                    <div>Exam: ${s.exam_name || 'N/A'}</div>
                    <div>Remaining: ${timeRemaining}</div>
                    <div>Answered: ${s.answered_questions}/${s.total_questions}</div>
                    <div>Violations: ${s.violation_count}</div>
                    <div>Last Save: ${s.last_save ? new Date(s.last_save).toLocaleTimeString() : '-'}</div>
                    <div>Resumes: ${s.resume_count}</div>
                </div>
            </div>`;
    }
    if (data.students.length === 0) html = '<p class="text-muted">No students assigned yet.</p>';
    document.getElementById('monitor-students').innerHTML = html;
  } catch (e) { }
}

// ==================== Submissions ====================
async function loadSubmissions() {
  try {
    const res = await fetch(`${API}/admin/submissions`);
    const subs = await res.json();
    let html = '<table><thead><tr><th>Roll No</th><th>Question</th><th>Language</th><th>Score</th><th>Tests</th><th>Time</th><th>Status</th><th>Submitted</th></tr></thead><tbody>';
    for (const s of subs) {
      html += `<tr>
                <td>${s.roll_number}</td>
                <td>${s.question_title || 'Q#' + s.question_id}</td>
                <td>${s.language}</td>
                <td><strong>${s.score}</strong></td>
                <td>${s.passed_test_cases}/${s.total_test_cases}</td>
                <td>${s.execution_time_ms}ms</td>
                <td>${s.status}</td>
                <td>${new Date(s.submitted_at).toLocaleString()}</td>
            </tr>`;
    }
    html += '</tbody></table>';
    if (subs.length === 0) html = '<p class="text-muted">No submissions yet.</p>';
    document.getElementById('submissions-list').innerHTML = html;
  } catch (e) { }
}

// ==================== Plagiarism ====================
async function runPlagiarism() {
  showToast('Running plagiarism check...');
  try {
    const res = await fetch(`${API}/admin/plagiarism/run`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminUsername })
    });
    const data = await res.json();
    if (data.error) { showToast(data.error, 'error'); return; }
    showToast(`Done! ${data.flagged} flagged out of ${data.total} pairs`);
    loadPlagiarismReports();
  } catch (e) { showToast('Plagiarism check failed', 'error'); }
}

async function loadPlagiarismReports() {
  try {
    const res = await fetch(`${API}/admin/plagiarism`);
    const reports = await res.json();
    let html = '<table><thead><tr><th>Student 1</th><th>Student 2</th><th>Question</th><th>Similarity</th><th>Structural</th><th>Flagged</th><th>Actions</th></tr></thead><tbody>';
    for (const r of reports) {
      html += `<tr>
                <td>${r.roll_number_1}</td>
                <td>${r.roll_number_2}</td>
                <td>Q#${r.question_id}</td>
                <td><strong style="color:${r.similarity_score >= 70 ? 'var(--danger)' : r.similarity_score >= 50 ? 'var(--warning)' : 'var(--success)'}">${r.similarity_score}%</strong></td>
                <td>${r.normalized_similarity}%</td>
                <td>${r.flagged ? 'Yes' : 'No'}</td>
                <td><button class="btn btn-sm btn-secondary" onclick="showComparison(${r.id})">Compare</button></td>
            </tr>`;
    }
    html += '</tbody></table>';
    if (reports.length === 0) html = '<p class="text-muted">No plagiarism reports. Run a check first.</p>';
    document.getElementById('plagiarism-list').innerHTML = html;
  } catch (e) { }
}

async function showComparison(reportId) {
  try {
    const res = await fetch(`${API}/admin/plagiarism/${reportId}/compare`);
    const data = await res.json();

    const matchLineSet1 = new Set(data.matching_lines.map(m => m.line1));
    const matchLineSet2 = new Set(data.matching_lines.map(m => m.line2));

    let code1Html = data.code1_lines.map((line, i) => {
      const cls = matchLineSet1.has(i + 1) ? 'match-line' : '';
      return `<span class="${cls}">${i + 1}: ${escHtml(line)}\n</span>`;
    }).join('');

    let code2Html = data.code2_lines.map((line, i) => {
      const cls = matchLineSet2.has(i + 1) ? 'match-line' : '';
      return `<span class="${cls}">${i + 1}: ${escHtml(line)}\n</span>`;
    }).join('');

    document.getElementById('plagiarism-compare-content').innerHTML = `
            <div style="margin-bottom:12px">
                <span class="badge badge-danger">Similarity: ${data.similarity_score}%</span>
                <span class="badge badge-warning">Matching Lines: ${data.matching_lines.length}</span>
            </div>
            <div class="code-pane"><h4>${data.roll_number_1}</h4><pre>${code1Html}</pre></div>
            <div class="code-pane"><h4>${data.roll_number_2}</h4><pre>${code2Html}</pre></div>
        `;
    document.getElementById('plagiarism-compare-modal').classList.remove('hidden');
  } catch (e) { showToast('Failed to load comparison', 'error'); }
}

// ==================== Marksheet ====================
async function loadExamSelect(selectId) {
  try {
    const res = await fetch(`${API}/admin/exams`);
    const exams = await res.json();
    const sel = document.getElementById(selectId);
    if (!sel) return;
    const firstOpt = sel.querySelector('option');
    sel.innerHTML = '';
    if (firstOpt) sel.appendChild(firstOpt);
    for (const e of exams) {
      const opt = document.createElement('option');
      opt.value = e.id;
      opt.textContent = e.name;
      sel.appendChild(opt);
    }
  } catch (e) { }
}

async function loadMarksheet() {
  const examId = document.getElementById('marksheet-exam-select').value;
  if (!examId) { showToast('Select an exam', 'error'); return; }
  try {
    const res = await fetch(`${API}/admin/marksheet/${examId}`);
    const data = await res.json();

    let html = `<h3>${data.exam.name} — Marksheet</h3>`;
    html += '<table><thead><tr><th>Rank</th><th>Roll No</th><th>Name</th>';
    for (const sn of data.sections) html += `<th>${sn}</th>`;
    html += '<th>Total</th><th>%</th><th>Violations</th><th>Plagiarism</th><th>Status</th></tr></thead><tbody>';

    for (const r of data.results) {
      html += `<tr><td>${r.rank}</td><td>${r.roll_number}</td><td>${r.name || '-'}</td>`;
      for (const sn of data.sections) {
        const ss = r.section_scores[sn];
        html += `<td>${ss ? ss.score + '/' + ss.max : '-'}</td>`;
      }
      html += `<td><strong>${r.total_score}/${r.total_max_marks}</strong></td>
                <td>${r.percentage}%</td>
                <td>${r.violation_count}</td>
                <td>${r.plagiarism_flagged}</td>
                <td>${r.status}</td></tr>`;
    }
    html += '</tbody></table>';
    if (data.results.length === 0) html += '<p class="text-muted">No results for this exam.</p>';
    document.getElementById('marksheet-content').innerHTML = html;
  } catch (e) { showToast('Failed to load marksheet', 'error'); }
}

async function exportMarksheet() {
  const examId = document.getElementById('marksheet-exam-select').value;
  if (!examId) { showToast('Select an exam', 'error'); return; }
  window.open(`${API}/admin/marksheet/${examId}/export`, '_blank');
  showToast('Downloading marksheet CSV...');
}

// ==================== Devices ====================
async function loadDevices() {
  try {
    const res = await fetch(`${API}/admin/devices`);
    const devices = await res.json();
    let html = '<table><thead><tr><th>MAC Address</th><th>Device Name</th><th>Registered</th><th>Actions</th></tr></thead><tbody>';
    for (const d of devices) {
      html += `<tr><td>${d.mac_address}</td><td>${d.device_name || '-'}</td><td>${new Date(d.registered_at).toLocaleString()}</td><td><button class="btn btn-sm btn-danger" onclick="deleteDevice(${d.id})">Delete</button></td></tr>`;
    }
    html += '</tbody></table>';
    if (devices.length === 0) html = '<p class="text-muted">No devices registered.</p>';
    document.getElementById('devices-list').innerHTML = html;
  } catch (e) { }
}

async function addDevice() {
  const mac = document.getElementById('device-mac').value.trim();
  const name = document.getElementById('device-name').value.trim();
  if (!mac) { showToast('MAC address required', 'error'); return; }
  await fetch(`${API}/admin/devices`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mac_address: mac, device_name: name, adminUsername })
  });
  showToast('Device registered!');
  document.getElementById('device-mac').value = '';
  document.getElementById('device-name').value = '';
  loadDevices();
}

async function registerCurrentDevice() {
  await fetch(`${API}/admin/devices/register-current`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ device_name: 'This PC', adminUsername })
  });
  showToast('Current device registered!');
  loadDevices();
}

async function deleteDevice(id) {
  await fetch(`${API}/admin/devices/${id}`, { method: 'DELETE' });
  loadDevices();
}

// ==================== Exam Window ====================
async function loadExamWindow() {
  try {
    const res = await fetch(`${API}/admin/exam-window`);
    const window = await res.json();
    if (window) {
      document.getElementById('current-window').innerHTML = `
                <p><strong>Start:</strong> ${new Date(window.start_time).toLocaleString()}</p>
                <p><strong>End:</strong> ${new Date(window.end_time).toLocaleString()}</p>
                <p><strong>Status:</strong> <span class="badge badge-success">Active</span></p>
            `;
    } else {
      document.getElementById('current-window').innerHTML = '<p class="text-muted">No exam window set.</p>';
    }
  } catch (e) { }
}

async function setExamWindow() {
  const start = document.getElementById('window-start').value;
  const end = document.getElementById('window-end').value;
  if (!start || !end) { showToast('Set both start and end times', 'error'); return; }
  await fetch(`${API}/admin/exam-window`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ start_time: start, end_time: end, adminUsername })
  });
  showToast('Exam window set!');
  loadExamWindow();
}

// ==================== Logs ====================
async function loadLogs() {
  try {
    const res = await fetch(`${API}/admin/activity-logs`);
    const logs = await res.json();
    let html = '<table><thead><tr><th>Roll Number</th><th>Event</th><th>Details</th><th>Time</th></tr></thead><tbody>';
    for (const l of logs) {
      html += `<tr><td>${l.roll_number}</td><td><span class="badge badge-warning">${l.event_type}</span></td><td>${l.details || '-'}</td><td>${new Date(l.created_at).toLocaleString()}</td></tr>`;
    }
    html += '</tbody></table>';
    if (logs.length === 0) html = '<p class="text-muted">No activity logs yet.</p>';
    document.getElementById('logs-list').innerHTML = html;
  } catch (e) { }
}

// ==================== Audit ====================
async function loadAudit() {
  try {
    const res = await fetch(`${API}/admin/audit`);
    const audits = await res.json();
    let html = '<table><thead><tr><th>Admin</th><th>Action</th><th>Details</th><th>Time</th></tr></thead><tbody>';
    for (const a of audits) {
      html += `<tr><td>${a.admin_username}</td><td><span class="badge badge-primary">${a.action}</span></td><td>${a.details || '-'}</td><td>${new Date(a.created_at).toLocaleString()}</td></tr>`;
    }
    html += '</tbody></table>';
    if (audits.length === 0) html = '<p class="text-muted">No audit records.</p>';
    document.getElementById('audit-list').innerHTML = html;
  } catch (e) { }
}

// ==================== Exports ====================
function exportData(type) {
  window.open(`${API}/admin/export/${type}?adminUsername=${adminUsername}`, '_blank');
  showToast(`Downloading ${type}...`);
}

// ==================== Backup ====================
async function createBackup() {
  try {
    const res = await fetch(`${API}/admin/backup`, { method: 'POST' });
    const data = await res.json();
    showToast('Backup created successfully!');
  } catch (e) { showToast('Backup failed', 'error'); }
}

// ==================== Utilities ====================
function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

let kioskEnabled = true;

function toggleKiosk() {
  if (kioskEnabled) {
    if (window.electronAPI) window.electronAPI.disableKiosk();
    kioskEnabled = false;
    const btn = document.getElementById('kiosk-toggle-btn');
    btn.textContent = 'Enable Kiosk';
    btn.className = 'btn btn-sm btn-success';
    showToast('Kiosk mode disabled');
  } else {
    if (window.electronAPI) window.electronAPI.enableKiosk();
    kioskEnabled = true;
    const btn = document.getElementById('kiosk-toggle-btn');
    btn.textContent = 'Disable Kiosk';
    btn.className = 'btn btn-sm btn-warning';
    showToast('Kiosk mode enabled');
  }
}

function showConfirmModal(title, message) {
  return new Promise((resolve) => {
    const modal = document.getElementById('confirm-modal');
    document.getElementById('confirm-modal-title').textContent = title;
    document.getElementById('confirm-modal-message').textContent = message;
    modal.classList.remove('hidden');

    const okBtn = document.getElementById('confirm-modal-ok');
    const cancelBtn = document.getElementById('confirm-modal-cancel');

    function cleanup() {
      modal.classList.add('hidden');
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
    }

    function onOk() {
      cleanup();
      resolve(true);
    }

    function onCancel() {
      cleanup();
      resolve(false);
    }

    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
  });
}

function logout() {
  sessionStorage.clear();
  window.location.href = '/login.html';
}

function showToast(msg, type = 'success') {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.style.background = type === 'error' ? 'var(--danger)' : 'var(--bg-elevated)';
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 3000);
}

function escHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ==================== Init ====================
document.addEventListener('DOMContentLoaded', () => {
  if (!sessionStorage.getItem('adminToken')) {
    window.location.href = '/login.html';
    return;
  }
  loadStats();
});
