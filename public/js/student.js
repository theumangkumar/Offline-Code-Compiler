const API = 'http://localhost:3000/api';

// ==================== State ====================
let examData = null;
let rollNumber = '';
let allQuestions = [];          // Flat array of all questions across sections
let sectionStartIndex = [];     // [sectionIdx] => first question index in allQuestions
let currentQuestionIndex = 0;
let isFirstLoad = true;           // Prevents loadQuestion(0) from overwriting restored saved code
let questionStates = {};        // { qIdx: { status, code, language, markedForReview } }
let timerInterval = null;
let autoSaveInterval = null;
let remainingSeconds = 0;
let isSubmitting = false;
let isLegacyMode = false;
let examTerminated = false;

// Monaco editor instance
let monacoEditor = null;
let monacoEditorFontSize = 14;
let monacoReady = false;

// ==================== Language map for Monaco ====================
const LANGUAGE_MAP = {
    'Python': 'python',
    'C': 'c',
    'C++': 'cpp',
    'Java': 'java'
};

// ==================== Monaco Init ====================
function initMonacoEditor() {
    return new Promise((resolve) => {
        require(['vs/editor/editor.main'], function () {
            // Register keyword completions for all supported languages
            registerKeywordCompletions();

            monacoEditor = monaco.editor.create(document.getElementById('monaco-editor'), {
                value: '',
                language: 'python',
                theme: 'vs-dark',
                fontSize: monacoEditorFontSize,
                fontFamily: "'JetBrains Mono', 'Courier New', monospace",
                lineNumbers: 'on',
                minimap: { enabled: false },
                automaticLayout: true,
                tabSize: 4,
                insertSpaces: true,
                wordWrap: 'on',
                scrollBeyondLastLine: false,
                suggest: { showWords: true },
                quickSuggestions: true,
                suggestOnTriggerCharacters: true,
                acceptSuggestionOnEnter: 'on',
                autoIndent: 'full',
                formatOnType: true,
                scrollbar: {
                    vertical: 'auto',
                    horizontal: 'auto'
                }
            });

            monacoReady = true;
            window.monacoEditor = monacoEditor; // expose for inline resize handlers in HTML
            document.getElementById('editor-font-size').textContent = `Font: ${monacoEditorFontSize}px`;
            console.log('[ExamPro] Monaco editor initialized');

            // Apply initial editor/output split now that Monaco is ready and container has its size
            if (window.applyInitialEditorSplit) {
                requestAnimationFrame(window.applyInitialEditorSplit);
            }

            resolve();
        });
    });
}

function registerKeywordCompletions() {
    const keywords = {
        python: [
            'print', 'input', 'len', 'range', 'int', 'str', 'float', 'list', 'dict', 'set', 'tuple',
            'for', 'while', 'if', 'elif', 'else', 'def', 'class', 'return', 'import', 'from', 'as',
            'try', 'except', 'finally', 'with', 'pass', 'break', 'continue', 'lambda', 'yield',
            'in', 'not', 'and', 'or', 'is', 'None', 'True', 'False', 'sorted', 'reversed', 'enumerate',
            'zip', 'map', 'filter', 'max', 'min', 'sum', 'abs', 'round', 'open', 'append', 'split',
            'join', 'strip', 'replace', 'upper', 'lower', 'format', 'type', 'isinstance'
        ],
        c: [
            'int', 'float', 'double', 'char', 'void', 'long', 'short', 'unsigned', 'signed',
            'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'return',
            'printf', 'scanf', 'malloc', 'free', 'sizeof', 'NULL', 'include', 'define', 'struct',
            'typedef', 'const', 'static', 'extern', 'main', 'goto', 'enum', 'union',
            'stdout', 'stdin', 'stderr', 'endl', 'fgets', 'puts', 'putchar', 'getchar'
        ],
        cpp: [
            'int', 'float', 'double', 'char', 'void', 'long', 'short', 'bool', 'string',
            'cout', 'cin', 'endl', 'vector', 'map', 'set', 'pair', 'queue', 'stack', 'deque',
            'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'return',
            'class', 'struct', 'namespace', 'using', 'std', 'include', 'public', 'private', 'protected',
            'new', 'delete', 'this', 'virtual', 'override', 'const', 'static', 'auto', 'nullptr',
            'push_back', 'pop_back', 'size', 'begin', 'end', 'sort', 'reverse', 'find', 'insert',
            'min', 'max', 'abs', 'sqrt', 'pow', 'printf', 'scanf', 'getline', 'stoi', 'to_string'
        ],
        java: [
            'int', 'float', 'double', 'char', 'boolean', 'byte', 'short', 'long', 'void', 'String',
            'System', 'out', 'println', 'print', 'Scanner', 'next', 'nextInt', 'nextLine', 'nextDouble',
            'class', 'public', 'private', 'protected', 'static', 'final', 'abstract', 'interface',
            'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'return',
            'new', 'this', 'super', 'extends', 'implements', 'throws', 'try', 'catch', 'finally',
            'ArrayList', 'HashMap', 'HashSet', 'Arrays', 'Collections', 'Math', 'Integer', 'String',
            'import', 'package', 'null', 'true', 'false', 'main', 'args', 'length', 'size',
            'add', 'get', 'put', 'contains', 'remove', 'sort', 'substring', 'charAt', 'indexOf'
        ]
    };

    for (const [lang, words] of Object.entries(keywords)) {
        monaco.languages.registerCompletionItemProvider(lang, {
            provideCompletionItems: (model, position) => {
                const wordInfo = model.getWordUntilPosition(position);
                const range = {
                    startLineNumber: position.lineNumber,
                    endLineNumber: position.lineNumber,
                    startColumn: wordInfo.startColumn,
                    endColumn: wordInfo.endColumn
                };
                const suggestions = words.map(word => ({
                    label: word,
                    kind: monaco.languages.CompletionItemKind.Keyword,
                    insertText: word,
                    range
                }));
                return { suggestions };
            }
        });
    }
}

function setEditorLanguage(lang) {
    if (!monacoEditor) return;
    const monacoLang = LANGUAGE_MAP[lang] || 'python';
    const model = monacoEditor.getModel();
    if (model) {
        monaco.editor.setModelLanguage(model, monacoLang);
    }
}

function getEditorValue() {
    if (monacoEditor) return monacoEditor.getValue();
    return '';
}

function setEditorValue(code) {
    if (monacoEditor) {
        monacoEditor.setValue(code || '');
    }
}

function increaseFontSize() {
    if (!monacoEditor) return;
    monacoEditorFontSize = Math.min(monacoEditorFontSize + 2, 28);
    monacoEditor.updateOptions({ fontSize: monacoEditorFontSize });
    document.getElementById('editor-font-size').textContent = `Font: ${monacoEditorFontSize}px`;
}

function decreaseFontSize() {
    if (!monacoEditor) return;
    monacoEditorFontSize = Math.max(monacoEditorFontSize - 2, 10);
    monacoEditor.updateOptions({ fontSize: monacoEditorFontSize });
    document.getElementById('editor-font-size').textContent = `Font: ${monacoEditorFontSize}px`;
}

// ==================== Init ====================
document.addEventListener('DOMContentLoaded', async () => {
    rollNumber = sessionStorage.getItem('rollNumber');
    if (!rollNumber) { window.location.href = '/login.html'; return; }

    // Init Monaco first
    try {
        await initMonacoEditor();
    } catch (e) {
        console.error('[ExamPro] Monaco failed to load:', e);
        // Fallback: show error but continue
    }

    const storedData = sessionStorage.getItem('examData');
    if (storedData) {
        examData = JSON.parse(storedData);
        initExam();
    } else {
        document.getElementById('current-question-description').textContent = 'No exam data found. Please login again.';
        setTimeout(() => { window.location.href = '/login.html'; }, 3000);
    }
});

function initExam() {
    document.getElementById('student-roll').textContent = rollNumber;

    if (examData.examMode === 'legacy') {
        isLegacyMode = true;
        initLegacy();
        return;
    }

    // v2.5 multi-question mode
    const exam = examData.exam;
    document.getElementById('exam-title').textContent = exam.name || 'Coding Exam';

    // Build flat question list from sections
    allQuestions = [];
    sectionStartIndex = [];

    let sectionsData = examData.sections || exam.sections || [];
    console.log('[ExamPro] Raw sections:', JSON.stringify(sectionsData).substring(0, 300));
    console.log('[ExamPro] Section count:', sectionsData.length);

    // Normalize sections
    let normalizedSections = [];
    try {
        normalizedSections = sectionsData.map((s, idx) => {
            if (s.section && s.questions) {
                // Format A: {section: {id,name,...}, questions: [...]}
                return {
                    id: s.section.id,
                    name: s.section.name || `Section ${idx + 1}`,
                    difficulty: s.section.difficulty,
                    num_questions: s.section.num_questions,
                    questions: s.questions || []
                };
            }
            if (s.id !== undefined && s.questions) {
                // Format B: {id, name, questions: [...]}
                return s;
            }
            return {
                id: s.id || idx,
                name: s.name || `Section ${idx + 1}`,
                difficulty: s.difficulty || 'medium',
                questions: s.questions || []
            };
        });
    } catch (e) {
        console.error('[ExamPro] Error normalizing sections:', e);
        normalizedSections = [];
    }

    // Store normalized sections back
    exam.sections = normalizedSections;

    // Build flat question list with section tracking
    for (let sIdx = 0; sIdx < normalizedSections.length; sIdx++) {
        const section = normalizedSections[sIdx];
        sectionStartIndex[sIdx] = allQuestions.length;
        const qs = section.questions || [];
        console.log(`[ExamPro] Section "${section.name}" (id=${section.id}): ${qs.length} questions`);
        for (const q of qs) {
            allQuestions.push({ ...q, sectionName: section.name, sectionId: section.id, sectionIndex: sIdx });
        }
    }

    console.log('[ExamPro] Total questions loaded:', allQuestions.length);

    if (allQuestions.length === 0) {
        document.getElementById('current-question-description').textContent =
            'No questions found for this exam. Please contact the administrator.\n\nDebug info: ' + sectionsData.length + ' section(s) returned from server.';
        remainingSeconds = examData.remainingTimeSeconds || (exam.durationMinutes * 60) || 3600;
        if (remainingSeconds > 0) startTimer();
        setupAntiCheat();
        return;
    }

    // Initialize question states
    for (let i = 0; i < allQuestions.length; i++) {
        questionStates[i] = {
            status: 'not-visited',
            code: '',
            language: 'Python',
            markedForReview: false
        };
    }

    // Restore saved answers from server
    if (examData.savedAnswers && examData.savedAnswers.length > 0) {
        for (const sa of examData.savedAnswers) {
            const qIdx = allQuestions.findIndex(q => q.id === sa.question_id);
            if (qIdx >= 0) {
                questionStates[qIdx].code = sa.code || '';
                questionStates[qIdx].language = sa.language || 'Python';
                if (sa.status === 'answered') {
                    questionStates[qIdx].status = 'answered';
                } else if (sa.code && sa.code.trim()) {
                    questionStates[qIdx].status = 'not-answered';
                }
            }
        }
    }

    // Build navigation
    buildSectionNav();
    buildQuestionPalette();

    // Timer
    remainingSeconds = examData.remainingTimeSeconds || (exam.durationMinutes * 60) || (exam.duration_minutes * 60) || 3600;
    if (isNaN(remainingSeconds) || remainingSeconds <= 0) remainingSeconds = 3600;
    startTimer();

    // Auto-save every 10 seconds
    startAutoSave();

    // Load first question
    loadQuestion(0);

    // Setup anti-cheat
    setupAntiCheat();

    // Enable kiosk AFTER exam is fully loaded (prevents window-minimize on first login)
    setTimeout(() => {
        if (window.electronAPI && window.electronAPI.enableKiosk) {
            window.electronAPI.enableKiosk();
        }
        if (window.electronAPI && window.electronAPI.setExamActive) {
            window.electronAPI.setExamActive(true);
        }
    }, 500);
}

// ==================== Section & Palette ====================
function buildSectionNav() {
    const sections = examData.exam.sections || [];
    const nav = document.getElementById('section-nav');
    if (sections.length <= 1) {
        nav.innerHTML = '';
        return;
    }
    let html = '';
    sections.forEach((s, i) => {
        html += `<button class="section-btn ${i === 0 ? 'active' : ''}" data-section-index="${i}" onclick="switchSection(${i})">${s.name}</button>`;
    });
    nav.innerHTML = html;
}

function switchSection(sectionIdx) {
    document.querySelectorAll('.section-btn').forEach((b, i) => {
        b.classList.toggle('active', i === sectionIdx);
    });
    buildQuestionPalette();
    // Load first question of this section using flat index tracking
    const firstQ = sectionStartIndex[sectionIdx];
    if (firstQ !== undefined && firstQ < allQuestions.length) {
        loadQuestion(firstQ);
    }
}

function buildQuestionPalette() {
    const palette = document.getElementById('question-palette');
    let html = '<h4>Questions</h4><div class="palette-grid">';
    allQuestions.forEach((q, i) => {
        const state = questionStates[i] || { status: 'not-visited', markedForReview: false };
        let cls = state.status;
        if (state.markedForReview) cls = 'review';
        if (i === currentQuestionIndex) cls += ' current';
        html += `<button class="palette-btn ${cls}" onclick="loadQuestion(${i})" title="${q.title || 'Q' + (i + 1)}">${i + 1}</button>`;
    });
    html += '</div>';
    palette.innerHTML = html;
}

// ==================== Question Loading ====================
function loadQuestion(index) {
    if (index < 0 || index >= allQuestions.length) return;

    // Save current question state before switching
    // Skip on first load to avoid overwriting restored saved code with empty editor
    if (!isFirstLoad && currentQuestionIndex !== undefined && questionStates[currentQuestionIndex] !== undefined) {
        const code = getEditorValue();
        const lang = document.getElementById('language-select').value;
        questionStates[currentQuestionIndex].code = code;
        questionStates[currentQuestionIndex].language = lang;

        // Mark as not-answered if visited but not answered
        if (questionStates[currentQuestionIndex].status === 'not-visited') {
            questionStates[currentQuestionIndex].status = 'not-answered';
        }
    }
    isFirstLoad = false;

    currentQuestionIndex = index;
    const q = allQuestions[index];

    document.getElementById('current-question-title').textContent = `Q${index + 1}: ${q.title}`;
    document.getElementById('current-question-description').textContent = q.description || 'No description available.';
    document.getElementById('question-difficulty').textContent = q.difficulty || 'medium';
    document.getElementById('question-difficulty').className = `badge badge-${q.difficulty || 'medium'}`;
    document.getElementById('question-marks').textContent = `${q.max_marks || 100} marks`;
    document.getElementById('question-test-cases').textContent = `${q.test_case_count || 0} test cases`;
    document.getElementById('question-counter').textContent = `Question ${index + 1} of ${allQuestions.length}`;

    // Restore code & language
    const state = questionStates[index];
    setEditorValue(state.code || '');
    document.getElementById('language-select').value = state.language || 'Python';
    setEditorLanguage(state.language || 'Python');

    // Setup language options based on allowed languages
    const langSelect = document.getElementById('language-select');
    if (q.allowed_language) {
        const allowed = q.allowed_language.split(',').map(l => l.trim());
        Array.from(langSelect.options).forEach(opt => {
            opt.disabled = !allowed.some(a => a.toLowerCase() === opt.value.toLowerCase());
        });
        // Auto-select first allowed if current is disabled
        const currentOpt = langSelect.options[langSelect.selectedIndex];
        if (currentOpt && currentOpt.disabled) {
            const firstAllowed = Array.from(langSelect.options).find(o => !o.disabled);
            if (firstAllowed) {
                langSelect.value = firstAllowed.value;
                setEditorLanguage(firstAllowed.value);
                questionStates[index].language = firstAllowed.value;
            }
        }
    }

    // Clear output when switching questions
    setOutput('', 'neutral');

    // Update section nav highlight
    const sectionIdx = q.sectionIndex;
    document.querySelectorAll('.section-btn').forEach((b, i) => {
        b.classList.toggle('active', i === sectionIdx);
    });

    buildQuestionPalette();

    // Focus editor
    if (monacoEditor) {
        setTimeout(() => monacoEditor.focus(), 100);
    }
}

function prevQuestion() {
    if (currentQuestionIndex > 0) loadQuestion(currentQuestionIndex - 1);
}

function nextQuestion() {
    if (currentQuestionIndex < allQuestions.length - 1) loadQuestion(currentQuestionIndex + 1);
}

function markForReview() {
    questionStates[currentQuestionIndex].markedForReview = !questionStates[currentQuestionIndex].markedForReview;
    buildQuestionPalette();
    showToast(questionStates[currentQuestionIndex].markedForReview ? 'Marked for review' : 'Review mark removed');
}

// ==================== Language Change ====================
function onLanguageChange() {
    const lang = document.getElementById('language-select').value;
    questionStates[currentQuestionIndex].language = lang;
    setEditorLanguage(lang);
}

// ==================== Output Helpers ====================
function setOutput(text, type = 'neutral') {
    const el = document.getElementById('output-area');
    el.textContent = text || '';
    el.className = type === 'error' ? 'error' : (type === 'success' ? 'success' : '');

    // Toggle empty state for CSS placeholder + dot grid
    if (!text || !text.trim()) {
        el.setAttribute('data-empty', 'true');
        el.textContent = ''; // ensure truly empty for :not(:empty) selector
    } else {
        el.removeAttribute('data-empty');
    }

    // Wire status dot in new UI
    const dot = document.getElementById('output-status-dot');
    if (dot) {
        dot.className = 'output-status-dot';
        if (type === 'error') dot.classList.add('error');
        else if (type === 'success') dot.classList.add('success');
        else if (text && text.includes('⏳')) dot.classList.add('running');
    }
}

function clearOutput() {
    setOutput('', 'neutral');
}

// ==================== Run Code ====================
async function runCode() {
    const code = getEditorValue();
    const language = document.getElementById('language-select').value;

    if (!code.trim()) {
        showToast('Write some code first!', 'error');
        return;
    }

    // Get the current question ID so we can fetch sample input
    const q = (allQuestions && currentQuestionIndex !== undefined) ? allQuestions[currentQuestionIndex] : null;
    const questionId = q ? q.id : null;

    // If user typed custom input in the input modal, use that.
    // Otherwise, auto-fetch the first sample test case from the server
    // so code that calls input() / scanf / Scanner doesn't immediately fail.
    const customInputEl = document.getElementById('custom-input');
    const customInput = customInputEl ? customInputEl.value.trim() : '';

    let stdinInput = customInput; // user override takes priority
    let usingAutoInput = false;

    if (!stdinInput && questionId) {
        setOutput('⏳ Fetching sample input...', 'neutral');
        try {
            const si = await fetch(`${API}/student/sample-input/${questionId}`);
            const siData = await si.json();
            if (siData.input) {
                stdinInput = siData.input;
                usingAutoInput = true;
            }
        } catch (_) { /* ignore — run with empty input */ }
    }

    setOutput('⏳ Compiling and running...', 'neutral');

    try {
        const res = await fetch(`${API}/student/run`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rollNumber, code, language, input: stdinInput })
        });
        const data = await res.json();

        if (data.error) {
            setOutput('❌ Server Error: ' + data.error, 'error');
            return;
        }

        // Prepend a banner if we auto-injected test case input
        if (usingAutoInput) {
            data._sampleInputUsed = stdinInput;
        }

        formatAndShowOutput(data, false);
    } catch (e) {
        setOutput('❌ Connection error. Is the server running?', 'error');
    }
}

async function runWithInput() {
    const code = getEditorValue();
    const language = document.getElementById('language-select').value;
    const customInput = document.getElementById('custom-input').value;

    if (!code.trim()) { showToast('Write some code first!', 'error'); return; }

    setOutput('⏳ Running with custom input...', 'neutral');
    closeInputModal();

    try {
        const res = await fetch(`${API}/student/run`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rollNumber, code, language, input: customInput })
        });
        const data = await res.json();
        formatAndShowOutput(data, false);
    } catch (e) {
        setOutput('❌ Connection error.', 'error');
    }
}

function formatAndShowOutput(data, isSubmit) {
    let lines = [];
    let hasError = false;

    // Banner when sample test case input was auto-used
    if (!isSubmit && data._sampleInputUsed) {
        lines.push('📋 Auto Input (Sample Test Case):');
        lines.push('─'.repeat(44));
        lines.push(data._sampleInputUsed.trim());
        lines.push('');
        lines.push('📤 Output:');
        lines.push('─'.repeat(44));
    }

    // Compiler error
    if (data.compilerError && data.compilerError.trim()) {
        hasError = true;
        lines.push('❌ Compilation Error:');
        lines.push('─'.repeat(44));
        lines.push(data.compilerError.trim());
        lines.push('');
    }

    // Runtime error
    if (data.runtimeError && data.runtimeError.trim()) {
        hasError = true;
        lines.push('⚠️  Runtime Error:');
        lines.push('─'.repeat(44));
        lines.push(data.runtimeError.trim());
        lines.push('');

        // Bug 5 fix: helpful hint for EOFError (input() called without stdin)
        const rtErr = data.runtimeError.toLowerCase();
        if (rtErr.includes('eoferror') || rtErr.includes('eof when reading')) {
            lines.push('💡 Hint: Your code reads from stdin (input()/scanf/Scanner) but no input was');
            lines.push('   provided. Click the ⌨ Input button to supply test data before running.');
            lines.push('');
        }
    }

    // Output
    if (data.output && data.output.trim()) {
        if (isSubmit) {
            lines.push('📋 Test Results:');
            lines.push('─'.repeat(44));
            lines.push(data.output.trim());
        } else if (!data._sampleInputUsed) {
            // Only add header if we didn't already add it above
            lines.push('📤 Output:');
            lines.push('─'.repeat(44));
            lines.push(data.output.trim());
        } else {
            lines.push(data.output.trim());
        }
    }

    // Score info (submit only)
    if (isSubmit && data.totalTestCases !== undefined) {
        lines.push('');
        lines.push('─'.repeat(44));
        lines.push(`📊 Score: ${data.score || 0}  |  Passed: ${data.passedTestCases}/${data.totalTestCases}`);
        if (data.executionTime) lines.push(`⏱  Execution time: ${data.executionTime}ms`);

        // Detailed per-test-case results
        if (data.detailedScores && data.detailedScores.length > 0) {
            lines.push('');
            lines.push('Test Case Details:');
            for (const r of data.detailedScores) {
                const mark = `${r.passed ? r.marks : 0}/${r.weight} marks`;
                if (r.hidden) {
                    lines.push(`  ${r.passed ? '✅' : '❌'} Test ${r.testCase}: ${r.status} [hidden] (${mark})`);
                } else {
                    lines.push(`  ${r.passed ? '✅' : '❌'} Test ${r.testCase}: ${r.status} (${mark})`);
                }
                if (r.executionTime) lines.push(`     ⏱ ${r.executionTime}ms`);
            }
        }
    }

    if (lines.length === 0) {
        lines.push(isSubmit ? '✅ Submitted (no output or empty program)' : '(No output generated)');
    }

    const outputText = lines.join('\n');
    setOutput(outputText, hasError ? 'error' : (isSubmit && data.score > 0 ? 'success' : 'neutral'));
}

function openInputModal() {
    document.getElementById('input-modal').classList.remove('hidden');
}

function closeInputModal() {
    document.getElementById('input-modal').classList.add('hidden');
}

// ==================== Submit Question Answer ====================
async function submitQuestion() {
    const code = getEditorValue();
    const language = document.getElementById('language-select').value;

    if (!code.trim()) { showToast('Write code before submitting!', 'error'); return; }

    const q = allQuestions[currentQuestionIndex];
    if (!q) { showToast('No question loaded!', 'error'); return; }

    setOutput('⏳ Submitting and evaluating...', 'neutral');
    showToast('Evaluating your solution...', 'info');

    try {
        const res = await fetch(`${API}/student/submit`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                rollNumber,
                examId: examData.exam.id,
                sectionId: q.sectionId || 0,
                questionId: q.id,
                code,
                language
            })
        });

        const data = await res.json();

        if (!res.ok || data.error) {
            const errMsg = data.error || `Server error (HTTP ${res.status})`;
            setOutput('❌ Submission Error:\n' + errMsg, 'error');
            showToast('Submission failed: ' + errMsg, 'error');
            return;
        }

        // Update question state to answered
        questionStates[currentQuestionIndex].status = 'answered';
        questionStates[currentQuestionIndex].code = code;
        questionStates[currentQuestionIndex].language = language;
        buildQuestionPalette();

        // Normalize already-submitted response — server returns { submission: {...} } shape
        let displayData = data;
        if (data.alreadySubmitted && data.submission) {
            const sub = data.submission;
            displayData = {
                output: sub.output || '',
                compilerError: sub.compiler_error || '',
                runtimeError: sub.runtime_error || '',
                score: sub.score || 0,
                totalTestCases: sub.total_test_cases || 0,
                passedTestCases: sub.passed_test_cases || 0,
                detailedScores: typeof sub.detailed_scores === 'string'
                    ? JSON.parse(sub.detailed_scores || '[]')
                    : (sub.detailed_scores || []),
                executionTime: sub.execution_time_ms || 0
            };
        }

        // Show test-case results in output panel
        formatAndShowOutput(displayData, true);

        const scoreMsg = displayData.totalTestCases > 0
            ? `Score: ${displayData.score} | ${displayData.passedTestCases}/${displayData.totalTestCases} passed`
            : 'Submitted successfully';
        showToast(`✅ ${scoreMsg}`);

    } catch (e) {
        console.error('[Submit] Fetch error:', e);
        setOutput('❌ Network error during submission.\n' + e.message, 'error');
        showToast('Submission failed — network error', 'error');
    }
}

// ==================== Submit Full Exam ====================
function submitExam(skipConfirm = false) {
    if (isSubmitting) return;

    if (!skipConfirm) {
        showSubmitConfirmDialog();
        return;
    }

    isSubmitting = true;
    doSubmitExam();
}

async function doSubmitExam() {
    // Save current question's editor state locally
    if (allQuestions.length > 0 && questionStates[currentQuestionIndex]) {
        questionStates[currentQuestionIndex].code = getEditorValue();
        questionStates[currentQuestionIndex].language = document.getElementById('language-select').value;
    }

    // Flush ALL questions' code to the server before submitting
    // (auto-save only saves the current question, so other questions may be missing)
    try {
        const savePromises = [];
        for (let i = 0; i < allQuestions.length; i++) {
            const q = allQuestions[i];
            const state = questionStates[i];
            if (!state || !state.code || !state.code.trim()) continue;

            savePromises.push(
                fetch(`${API}/student/auto-save`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        rollNumber,
                        examId: examData.exam.id,
                        sectionId: q.sectionId || 0,
                        questionId: q.id,
                        code: state.code,
                        language: state.language || 'Python'
                    })
                }).catch(e => console.warn(`[Submit] Failed to save Q${i + 1}:`, e.message))
            );
        }
        await Promise.all(savePromises);
    } catch (e) {
        console.warn('[Submit] Bulk save failed:', e.message);
    }

    try {
        const res = await fetch(`${API}/student/submit-exam`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                rollNumber,
                examId: examData.exam.id,
                remainingTime: remainingSeconds
            })
        });
        const data = await res.json();

        clearInterval(timerInterval);
        clearInterval(autoSaveInterval);

        if (window.electronAPI && window.electronAPI.setExamActive) {
            window.electronAPI.setExamActive(false);
        }

        showExamResults(data);
    } catch (e) {
        showToast('Submission failed! Please try again.', 'error');
        isSubmitting = false;
    }
}

function showSubmitConfirmDialog() {
    if (window.electronAPI && window.electronAPI.disableBlurDetection) {
        window.electronAPI.disableBlurDetection();
    }

    let modal = document.getElementById('submit-confirm-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'submit-confirm-modal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-content" style="text-align:center;max-width:420px;">
                <h3 style="margin-bottom:12px;">Submit Exam?</h3>
                <p style="color:var(--text-muted);margin-bottom:20px;">Are you sure you want to submit the entire exam? You cannot go back.</p>
                <div style="display:flex;gap:12px;justify-content:center;">
                    <button class="btn btn-secondary" id="submit-cancel-btn">Cancel</button>
                    <button class="btn btn-warning" id="submit-confirm-btn">Submit Exam</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    modal.classList.remove('hidden');

    document.getElementById('submit-cancel-btn').onclick = () => {
        modal.classList.add('hidden');
        if (window.electronAPI && window.electronAPI.enableBlurDetection) {
            window.electronAPI.enableBlurDetection();
        }
    };

    document.getElementById('submit-confirm-btn').onclick = () => {
        modal.classList.add('hidden');
        if (window.electronAPI && window.electronAPI.enableBlurDetection) {
            window.electronAPI.enableBlurDetection();
        }
        submitExam(true);
    };
}

function showExamResults(data) {
    // Bug 1 fix: Populate the new beautiful results overlay and redirect after countdown
    const score = data.totalScore || 0;
    const max = data.totalMaxMarks || 0;
    const pct = data.percentage !== undefined ? data.percentage : (max > 0 ? Math.round((score / max) * 10000) / 100 : 0);

    // Trophy based on score
    const trophy = pct >= 80 ? '🏆' : pct >= 50 ? '🎯' : '📝';
    const trophyEl = document.getElementById('results-trophy');
    if (trophyEl) trophyEl.textContent = trophy;

    // Score
    const scoreEl = document.getElementById('results-score');
    if (scoreEl) scoreEl.textContent = score;

    // Percentage
    const pctEl = document.getElementById('results-pct');
    if (pctEl) pctEl.textContent = max > 0 ? `${pct}%  (${score} / ${max})` : `Score: ${score}`;

    // Per-question breakdown
    const tableContainer = document.getElementById('results-table-container');
    if (tableContainer && data.questionResults && data.questionResults.length > 0) {
        let html = '<table class="results-table">';
        html += '<thead><tr><th>Question</th><th>Score</th><th>Max</th></tr></thead><tbody>';
        for (const r of data.questionResults) {
            html += `<tr><td>Q#${r.questionId}</td><td>${r.score}</td><td>${r.total}</td></tr>`;
        }
        html += '</tbody></table>';
        tableContainer.innerHTML = html;
    }

    document.getElementById('results-overlay').classList.remove('hidden');

    // Countdown redirect (8 seconds)
    let countdown = 8;
    const countEl = document.getElementById('redirect-countdown');
    const redirectTimer = setInterval(() => {
        countdown--;
        if (countEl) countEl.textContent = countdown;
        if (countdown <= 0) {
            clearInterval(redirectTimer);
            returnToLogin();
        }
    }, 1000);
}

function returnToLogin() {
    clearInterval(timerInterval);
    clearInterval(autoSaveInterval);
    sessionStorage.clear();
    if (window.electronAPI && window.electronAPI.disableKiosk) {
        window.electronAPI.disableKiosk();
    }
    if (window.electronAPI && window.electronAPI.setExamActive) {
        window.electronAPI.setExamActive(false);
    }
    window.location.href = '/login.html';
}

// ==================== Timer ====================
function startTimer() {
    if (isNaN(remainingSeconds) || remainingSeconds <= 0) {
        const exam = examData.exam || {};
        remainingSeconds = (exam.durationMinutes || exam.duration_minutes || 60) * 60;
        if (isNaN(remainingSeconds) || remainingSeconds <= 0) remainingSeconds = 3600;
    }
    updateTimerDisplay();
    timerInterval = setInterval(() => {
        remainingSeconds--;
        updateTimerDisplay();
        if (remainingSeconds <= 0) {
            clearInterval(timerInterval);
            clearInterval(autoSaveInterval);
            showToast('⏰ Time is up! Auto-submitting...');
            submitExam(true);
        }
    }, 1000);
}

function updateTimerDisplay() {
    const h = Math.floor(remainingSeconds / 3600);
    const m = Math.floor((remainingSeconds % 3600) / 60);
    const s = remainingSeconds % 60;
    const display = `${pad(h)}:${pad(m)}:${pad(s)}`;
    document.getElementById('timer').textContent = display;

    if (remainingSeconds < 300) {
        document.getElementById('timer').style.color = 'var(--danger)';
    } else if (remainingSeconds < 600) {
        document.getElementById('timer').style.color = 'var(--warning)';
    }
}

function pad(n) { return String(n).padStart(2, '0'); }

// ==================== Auto-Save (every 10 seconds) ====================
function startAutoSave() {
    const indicator = document.getElementById('auto-save-indicator');
    indicator.textContent = '💾 Auto-save: On';
    indicator.classList.add('auto-save-active');

    // Initial save after 5 seconds
    setTimeout(doAutoSave, 5000);

    // Then every 10 seconds
    autoSaveInterval = setInterval(doAutoSave, 10000);
}

async function doAutoSave() {
    if (!examData || !examData.exam || isSubmitting || examTerminated) return;

    // Capture current editor state
    if (questionStates[currentQuestionIndex] !== undefined) {
        questionStates[currentQuestionIndex].code = getEditorValue();
        questionStates[currentQuestionIndex].language = document.getElementById('language-select').value;
    }

    // Save ALL questions that have code, not just the current one
    try {
        const savePromises = [];
        for (let i = 0; i < allQuestions.length; i++) {
            const q = allQuestions[i];
            const state = questionStates[i];
            if (!state || !state.code || !state.code.trim()) continue;

            savePromises.push(
                fetch(`${API}/student/auto-save`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        rollNumber,
                        examId: examData.exam.id,
                        sectionId: q.sectionId || 0,
                        questionId: q.id,
                        code: state.code,
                        language: state.language || 'Python'
                    })
                }).catch(e => console.warn(`[AutoSave] Q${i + 1} failed:`, e.message))
            );
        }
        const results = await Promise.all(savePromises);
        const indicator = document.getElementById('auto-save-indicator');
        if (indicator) {
            const t = new Date();
            indicator.textContent = `💾 Saved ${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
        }
    } catch (e) {
        // Silent fail for auto-save
        console.warn('[AutoSave] Failed:', e.message);
    }

    // Sync remaining time for crash recovery
    try {
        await fetch(`${API}/student/save-time`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                rollNumber,
                examId: examData.exam.id,
                remainingSeconds
            })
        });
    } catch (e) {
        // Silent fail
    }
}

// ==================== Anti-Cheat ====================
function setupAntiCheat() {
    if (window.electronAPI) {
        window.electronAPI.onFocusLost(() => {
            forceEndExam('FOCUS_LOST', 'Window focus was lost — possible window switch');
        });

        window.electronAPI.onRestrictedKey((key) => {
            logViolation('RESTRICTED_KEY', `Pressed: ${key}`);
        });

        if (window.electronAPI.onForceEndExam) {
            window.electronAPI.onForceEndExam(() => {
                forceEndExam('FORCE_END', 'Exam terminated by system — cheating detected');
            });
        }
    }

    // Block PrintScreen
    document.addEventListener('keydown', (e) => {
        if (e.key === 'PrintScreen' || e.code === 'PrintScreen') {
            e.preventDefault();
            forceEndExam('SCREENSHOT_ATTEMPT', 'Attempted to take screenshot via PrintScreen');
        }
        if (e.ctrlKey && e.shiftKey && e.key === 'S') {
            e.preventDefault();
            forceEndExam('SCREENSHOT_ATTEMPT', 'Attempted snipping tool shortcut');
        }
    }, true);

    // Right-click outside editor
    document.addEventListener('contextmenu', (e) => {
        if (!e.target.closest('#monaco-editor')) {
            e.preventDefault();
            logViolation('RIGHT_CLICK', 'Right-click outside editor');
        }
    });

    // Visibility change
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            forceEndExam('TAB_SWITCH', 'Switched to another tab or window');
        }
    });

    // Block copy outside editor
    document.addEventListener('copy', (e) => {
        if (!e.target.closest('#monaco-editor')) {
            e.preventDefault();
            logViolation('COPY_ATTEMPT', 'Attempted to copy content outside editor');
        }
    });

    document.addEventListener('paste', (e) => {
        if (!e.target.closest('#monaco-editor')) {
            e.preventDefault();
            logViolation('PASTE_ATTEMPT', 'Attempted to paste content outside editor');
        }
    });
}

async function forceEndExam(eventType, details) {
    if (examTerminated || isSubmitting) return;
    examTerminated = true;

    // 1. Stop timer immediately
    clearInterval(timerInterval);
    clearInterval(autoSaveInterval);

    // 2. Snapshot current editor into in-memory state BEFORE any DOM replacement
    if (allQuestions.length > 0 && questionStates[currentQuestionIndex] !== undefined) {
        questionStates[currentQuestionIndex].code = getEditorValue();
        const langEl = document.getElementById('language-select');
        if (langEl) questionStates[currentQuestionIndex].language = langEl.value;
    }

    // 3. Show lock screen immediately — student sees feedback right away
    showPausedScreen(eventType);

    // 4. Screenshot (backend, non-blocking)
    if (window.electronAPI && window.electronAPI.captureScreenshot) {
        try { await window.electronAPI.captureScreenshot(rollNumber, eventType); } catch (e) { }
    }

    const examId = examData && examData.exam ? examData.exam.id : null;

    // 5. Batch-save ALL question codes to DB so nothing is lost
    if (examId && allQuestions.length > 0) {
        try {
            await Promise.all(allQuestions.map((q, i) => {
                const state = questionStates[i] || {};
                const code = state.code || '';
                if (!code.trim()) return Promise.resolve();
                return fetch(`${API}/student/auto-save`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        rollNumber, examId,
                        sectionId: q.sectionId || 0,
                        questionId: q.id,
                        code,
                        language: state.language || 'Python'
                    })
                }).catch(() => { });
            }));
        } catch (e) { /* silent */ }
    }

    // 6. Lock exam: persist remaining time + set malpractice_locked status
    const currentQ = allQuestions[currentQuestionIndex];
    const savedCode = (questionStates[currentQuestionIndex] || {}).code || '';
    const savedLang = (questionStates[currentQuestionIndex] || {}).language || 'Python';
    try {
        await fetch(`${API}/student/lock-malpractice`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                rollNumber, examId,
                reason: `${eventType}: ${details}`,
                remainingSeconds,
                questionId: currentQ ? currentQ.id : null,
                code: savedCode,
                language: savedLang,
                sectionId: currentQ ? (currentQ.sectionId || 0) : 0
            })
        });
    } catch (e) {
        console.warn('[Malpractice] lock API failed:', e.message);
    }

    if (window.electronAPI && window.electronAPI.setExamActive) {
        window.electronAPI.setExamActive(false);
    }
}

function showPausedScreen(eventType) {
    document.body.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:center;height:100vh;background:#0a0a0f;color:#f0b429;font-family:Inter,sans-serif;text-align:center;">
            <div style="max-width:500px;">
                <h1 style="font-size:42px;margin-bottom:16px">&#x23F8; Exam Paused</h1>
                <p style="font-size:17px;color:#ccc;margin-bottom:8px">A malpractice event was detected.</p>
                <p style="font-size:13px;color:#888;background:#111;padding:8px 14px;border-radius:6px;margin-bottom:20px">${eventType.replace(/_/g, ' ')}</p>
                <p style="font-size:15px;color:#aaa;margin-bottom:20px">
                    Your <strong style="color:#f0b429">code and remaining time have been saved</strong>.<br>
                    Contact your administrator to reactivate your session.<br>
                    You will resume from exactly where you left off.
                </p>
                <p style="font-size:13px;color:#555">Redirecting to login in 5 seconds&hellip;</p>
                <p style="font-size:11px;color:#333;margin-top:24px">Roll: ${rollNumber}</p>
            </div>
        </div>
    `;
    setTimeout(() => {
        sessionStorage.clear();
        if (window.electronAPI && window.electronAPI.disableKiosk) {
            window.electronAPI.disableKiosk();
        }
        window.location.href = '/login.html';
    }, 8000);
}

async function logViolation(eventType, details) {
    // Zero-tolerance: every violation immediately ends the exam
    forceEndExam(eventType, details);
}

// ==================== Legacy Mode ====================
function initLegacy() {
    const q = examData.question;
    document.getElementById('exam-title').textContent = q.title;

    allQuestions = [q];
    questionStates[0] = {
        status: 'not-visited',
        code: examData.savedCode || '',
        language: examData.savedLanguage || 'Python',
        markedForReview: false
    };

    document.querySelector('.exam-sidebar').style.display = 'none';
    sectionStartIndex = [0];

    remainingSeconds = q.duration_minutes * 60;
    startTimer();
    startAutoSave();
    loadQuestion(0);
    setupAntiCheat();

    if (window.electronAPI && window.electronAPI.enableKiosk) {
        setTimeout(() => window.electronAPI.enableKiosk(), 500);
    }
    if (window.electronAPI && window.electronAPI.setExamActive) {
        setTimeout(() => window.electronAPI.setExamActive(true), 500);
    }
}

// ==================== Toast ====================
function showToast(msg, type = 'success') {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.className = `toast ${type}`;
    toast.classList.remove('hidden');
    setTimeout(() => {
        toast.classList.add('hidden');
    }, 3000);
}
