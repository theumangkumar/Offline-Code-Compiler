const { exec, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const TEMP_DIR = path.join(os.tmpdir(), 'exam-compiler');
const SANDBOX_BASE = path.join(os.tmpdir(), 'exam-sandbox');

// Ensure dirs exist
if (!fs.existsSync(TEMP_DIR)) fs.mkdirSync(TEMP_DIR, { recursive: true });
if (!fs.existsSync(SANDBOX_BASE)) fs.mkdirSync(SANDBOX_BASE, { recursive: true });

// ==================== Python Detection ====================

let PYTHON_BIN = null;

function detectPython() {
    const isWindows = os.platform() === 'win32';
    const candidates = isWindows
        ? ['python', 'python3', 'py']
        : ['python3', 'python'];

    // Try using `where` / `which` to find Python
    const which = isWindows ? 'where' : 'which';

    for (const cmd of candidates) {
        try {
            const result = execSync(`${which} ${cmd}`, { timeout: 3000, stdio: ['pipe', 'pipe', 'pipe'] })
                .toString()
                .trim()
                .split('\n')[0]  // first result only
                .trim();

            if (result && fs.existsSync(result)) {
                // Verify it actually works
                execSync(`"${result}" --version`, { timeout: 3000, stdio: ['pipe', 'pipe', 'pipe'] });
                PYTHON_BIN = `"${result}"`;
                console.log(`[Compiler] Python detected at: ${result}`);
                return result;
            }
        } catch (e) {
            // Try next candidate
        }
    }

    // Windows fallback: check common install paths
    if (isWindows) {
        const winPaths = [
            path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python312', 'python.exe'),
            path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python311', 'python.exe'),
            path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python310', 'python.exe'),
            path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python39', 'python.exe'),
            path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python38', 'python.exe'),
            'C:\\Python312\\python.exe',
            'C:\\Python311\\python.exe',
            'C:\\Python310\\python.exe',
            'C:\\Python39\\python.exe',
            'C:\\Python38\\python.exe',
            path.join(process.env.APPDATA || '', '..', 'Local', 'Programs', 'Python', 'Python312', 'python.exe'),
        ];
        for (const p of winPaths) {
            if (fs.existsSync(p)) {
                PYTHON_BIN = `"${p}"`;
                console.log(`[Compiler] Python detected at fallback path: ${p}`);
                return p;
            }
        }
    }

    console.warn('[Compiler] WARNING: Python not found on system PATH or common locations. Python compilation will fail.');
    PYTHON_BIN = 'python'; // last resort — may fail
    return null;
}

// Run detection at module load time
detectPython();

// Inherit full environment for child processes (critical for Electron-spawned processes)
const EXEC_ENV = { ...process.env };

function generateId() {
    return Date.now().toString(36) + Math.random().toString(36).substring(2);
}

/**
 * Get or create a sandbox directory for a student
 */
function getSandboxDir(rollNumber) {
    const sanitized = (rollNumber || 'anon').replace(/[^a-zA-Z0-9_-]/g, '_');
    const dir = path.join(SANDBOX_BASE, sanitized);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return dir;
}

/**
 * Clean up sandbox directory for a student
 */
function cleanSandbox(rollNumber) {
    try {
        const dir = getSandboxDir(rollNumber);
        if (fs.existsSync(dir)) {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    } catch (e) { /* non-critical */ }
}

/**
 * Compile and run code with sandbox isolation, configurable timeout, and execution metrics
 * @returns {{ success, output, compilerError, runtimeError, status, executionTime }}
 *   status: 'AC' | 'WA' | 'CE' | 'RE' | 'TLE' | 'MLE'
 */
function compile(language, code, input = '', options = {}) {
    const timeoutMs = options.timeoutMs || 10000;
    const rollNumber = options.rollNumber || null;

    return new Promise((resolve) => {
        const id = generateId();
        const isWindows = os.platform() === 'win32';
        const workDir = rollNumber ? getSandboxDir(rollNumber) : TEMP_DIR;
        let fileName, compileCmd, runCmd, filePath, outPath;

        switch (language.toLowerCase()) {
            case 'python':
                fileName = `${id}.py`;
                filePath = path.join(workDir, fileName);
                fs.writeFileSync(filePath, code);

                if (!PYTHON_BIN) {
                    resolve({
                        success: false,
                        output: '',
                        compilerError: 'Python is not installed or not found on this system. Please install Python and ensure it is on the PATH.',
                        runtimeError: '',
                        status: 'CE',
                        executionTime: 0
                    });
                    return;
                }

                runCmd = `${PYTHON_BIN} "${filePath}"`;
                executeRun(runCmd, input, filePath, null, timeoutMs, resolve);
                return;

            case 'c':
                fileName = `${id}.c`;
                filePath = path.join(workDir, fileName);
                outPath = path.join(workDir, `${id}${isWindows ? '.exe' : '.out'}`);
                fs.writeFileSync(filePath, code);
                compileCmd = `gcc "${filePath}" -o "${outPath}" -lm`;
                runCmd = `"${outPath}"`;
                executeCompileAndRun(compileCmd, runCmd, input, filePath, outPath, timeoutMs, resolve);
                return;

            case 'c++':
            case 'cpp':
                fileName = `${id}.cpp`;
                filePath = path.join(workDir, fileName);
                outPath = path.join(workDir, `${id}${isWindows ? '.exe' : '.out'}`);
                fs.writeFileSync(filePath, code);
                compileCmd = `g++ "${filePath}" -o "${outPath}"`;
                runCmd = `"${outPath}"`;
                executeCompileAndRun(compileCmd, runCmd, input, filePath, outPath, timeoutMs, resolve);
                return;

            case 'java':
                fileName = 'Main.java';
                const javaDir = path.join(workDir, id);
                fs.mkdirSync(javaDir, { recursive: true });
                filePath = path.join(javaDir, fileName);
                outPath = javaDir;
                fs.writeFileSync(filePath, code);
                compileCmd = `javac "${filePath}"`;
                runCmd = `java -cp "${javaDir}" Main`;
                executeCompileAndRun(compileCmd, runCmd, input, filePath, outPath, timeoutMs, resolve, true);
                return;

            default:
                resolve({
                    success: false,
                    output: '',
                    compilerError: `Unsupported language: ${language}`,
                    runtimeError: '',
                    status: 'CE',
                    executionTime: 0
                });
        }
    });
}

function executeRun(runCmd, input, filePath, outPath, timeoutMs, resolve) {
    // Write input to a temp file and use shell redirection — much more reliable on Windows
    // than proc.stdin.write() which can lose data when exec() uses cmd.exe as intermediary
    let inputPath = null;
    if (input) {
        inputPath = filePath + '.in';
        fs.writeFileSync(inputPath, input);
        runCmd = `${runCmd} < "${inputPath}"`;
    }

    const startTime = Date.now();
    exec(runCmd, {
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024,
        env: EXEC_ENV
    }, (error, stdout, stderr) => {
        const executionTime = Date.now() - startTime;
        cleanupFiles(filePath, outPath, inputPath);

        if (error) {
            if (error.killed) {
                resolve({
                    success: false,
                    output: stdout || '',
                    compilerError: '',
                    runtimeError: `Time Limit Exceeded (${Math.round(timeoutMs / 1000)}s)`,
                    status: 'TLE',
                    executionTime
                });
            } else {
                const isMemory = (stderr || '').toLowerCase().includes('memory') ||
                    (stderr || '').toLowerCase().includes('out of memory') ||
                    (stderr || '').toLowerCase().includes('bad_alloc');
                resolve({
                    success: false,
                    output: stdout || '',
                    compilerError: '',
                    runtimeError: stderr || error.message,
                    status: isMemory ? 'MLE' : 'RE',
                    executionTime
                });
            }
        } else {
            resolve({
                success: true,
                output: stdout || '',
                compilerError: '',
                runtimeError: stderr || '',
                status: 'AC',
                executionTime
            });
        }
    });
}

function executeCompileAndRun(compileCmd, runCmd, input, filePath, outPath, timeoutMs, resolve, isJava = false) {
    exec(compileCmd, { timeout: 30000, env: EXEC_ENV }, (compileError, compileStdout, compileStderr) => {
        if (compileError) {
            cleanupFiles(filePath, outPath);
            resolve({
                success: false,
                output: '',
                compilerError: compileStderr || compileError.message,
                runtimeError: '',
                status: 'CE',
                executionTime: 0
            });
            return;
        }

        // Write input to a temp file and use shell redirection
        let inputPath = null;
        if (input) {
            inputPath = filePath + '.in';
            fs.writeFileSync(inputPath, input);
            runCmd = `${runCmd} < "${inputPath}"`;
        }

        const startTime = Date.now();
        exec(runCmd, {
            timeout: timeoutMs,
            maxBuffer: 1024 * 1024,
            env: EXEC_ENV
        }, (runError, runStdout, runStderr) => {
            const executionTime = Date.now() - startTime;
            cleanupFiles(filePath, outPath, inputPath);

            if (runError) {
                if (runError.killed) {
                    resolve({
                        success: false,
                        output: runStdout || '',
                        compilerError: '',
                        runtimeError: `Time Limit Exceeded (${Math.round(timeoutMs / 1000)}s)`,
                        status: 'TLE',
                        executionTime
                    });
                } else {
                    const isMemory = (runStderr || '').toLowerCase().includes('memory') ||
                        (runStderr || '').toLowerCase().includes('out of memory') ||
                        (runStderr || '').toLowerCase().includes('bad_alloc');
                    resolve({
                        success: false,
                        output: runStdout || '',
                        compilerError: '',
                        runtimeError: runStderr || runError.message,
                        status: isMemory ? 'MLE' : 'RE',
                        executionTime
                    });
                }
            } else {
                resolve({
                    success: true,
                    output: runStdout || '',
                    compilerError: '',
                    runtimeError: runStderr || '',
                    status: 'AC',
                    executionTime
                });
            }
        });
    });
}

function cleanupFiles(filePath, outPath, inputPath) {
    try {
        if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
        if (inputPath && fs.existsSync(inputPath)) fs.unlinkSync(inputPath);
        if (outPath) {
            if (fs.existsSync(outPath)) {
                const stat = fs.statSync(outPath);
                if (stat.isDirectory()) {
                    fs.rmSync(outPath, { recursive: true, force: true });
                } else {
                    fs.unlinkSync(outPath);
                }
            }
        }
    } catch (e) { /* non-critical */ }
}

module.exports = { compile, getSandboxDir, cleanSandbox, detectPython };
