# ExamPro — Offline Secure Coding Examination System

ExamPro (`offline-exam-compiler`) is a desktop-based, offline-ready coding examination and proctoring platform built for college computer labs. Powered by **Electron**, **Express**, and **AES-256-encrypted SQLite (`sql.js`)**, it combines a locked-down student coding IDE with local multi-language code compilation, real-time anti-cheat enforcement, plagiarism detection, and an administrative management dashboard.

---

## Table of Contents

- [Features](#features)
  - [Student Examination Environment](#student-examination-environment)
  - [Anti-Cheat & Kiosk Security](#anti-cheat--kiosk-security)
  - [Admin Dashboard & Management](#admin-dashboard--management)
  - [Plagiarism Detection & Marksheets](#plagiarism-detection--marksheets)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Installation & Running](#installation--running)
- [Default Credentials & Configuration](#default-credentials--configuration)
- [API Reference](#api-reference)
- [Database Architecture](#database-architecture)
- [Security & GitHub Upload Notes](#security--github-upload-notes)
- [License](#license)

---

## Features

### Student Examination Environment
- **Offline Multi-Language Compiler (`server/utils/compiler.js`)**:
  - Supports **C** (`gcc`), **C++** (`g++`), **Python** (`python` / `python3` / `py`), and **Java** (`javac` / `java`).
  - Compiles and executes student code in isolated per-student temporary sandbox directories (`<os.tmpdir()>/exam-sandbox/<rollNumber>`).
  - Enforces execution timeouts (`TLE`), detects memory errors (`MLE`), runtime errors (`RE`), compilation errors (`CE`), accepted (`AC`), and wrong answers (`WA`).
- **Integrated Code Editor (`public/student.html`, `public/js/student.js`)**:
  - Built-in **Monaco Editor** with language switching, adjustable font size, keyboard shortcuts, and custom/sample `stdin` execution (`Run` before `Submit`).
  - *(Note: `student.html` and the HTML pages reference Monaco Editor and Google Fonts from CDN; for strictly air-gapped labs with zero internet access, bundle Monaco Editor and fonts locally in `public/`.)*
- **Multi-Section & Multi-Question Exams**:
  - Supports structured exams (`exams` → `exam_sections` → `exam_section_questions`) as well as legacy single-question assignments (`student_questions`).
  - Question palette with status indicators (`not_visited`, `not_answered`, `answered`, `marked_for_review`).
- **Timer & Crash-Safe Auto-Save**:
  - Supports **Global Timer** and **Per-Question Timer** modes.
  - Auto-saves code, selected language, and remaining time every **10 seconds** (`/api/student/auto-save` & `/api/student/save-time`).
- **Weighted & Complexity Test Cases**:
  - Evaluates visible and hidden test cases with per-case weights (`weight`), optional time-complexity enforcement (`is_time_complexity_test`, `time_limit_ms`), and normalized whitespace fallback matching.

### Anti-Cheat & Kiosk Security
- **Electron Kiosk Lockdown (`main.js`, `preload.js`)**:
  - Enforces fullscreen kiosk mode and `alwaysOnTop` (`screen-saver` level) during active student exams.
  - Disables DevTools (`devTools: false`), denies new window popups, and blocks navigation outside `localhost:3000`.
  - Registers global shortcut blocks for `Alt+Tab`, `Alt+F4`, `Ctrl/Cmd+W/Q/R/T/N/L/D/H/J/K/U/P/S`, `Ctrl/Cmd+Shift+I`, `Ctrl/Cmd+Shift+Escape`, `F11`, `F12`, `PrintScreen`, `Ctrl/Cmd+Shift+S`, and `Super` combinations.
- **Real-Time Violation Detection (`public/js/student.js`)**:
  - Monitors window focus loss (`blur`), tab/visibility changes (`visibilitychange`), restricted key presses, right-click outside the editor, copy/paste outside the editor, and screenshot shortcuts.
  - Captures desktop violation screenshots via Electron `desktopCapturer` and stores them in `database/screenshots/`.
- **Malpractice Session Pause & Resume (`/api/student/lock-malpractice`)**:
  - Automatically pauses the exam on malpractice detection, saves all current question code and remaining timer seconds, locks the session (`malpractice_locked`), and prevents re-login until an admin reactivates the student.
- **Device & Session Controls**:
  - **Single-Device Session Lock**: Binds active exam sessions to the device's MAC address (`session_mac`) and prevents concurrent logins from other devices or standard web browsers.
  - **MAC Address Allowlist (`allowed_devices`)**: Optional hardware-level lab PC registration.
  - **Exam Window Enforcement (`exam_window`)**: Restricts student logins to configured start and end timestamps.
  - **Windows Lockdown Mode (`lockdown-mode` IPC)**: Optional process killer for browsers, editors, and messaging apps (`chrome.exe`, `firefox.exe`, `msedge.exe`, `notepad.exe`, `code.exe`, `slack.exe`, `discord.exe`, `teams.exe`) plus admin master-password exit (`exit-with-password`).
- **Crash Recovery (`student_resume_requests`)**:
  - Detects interrupted sessions (`in_progress` / `crashed`) and routes subsequent resume attempts through an admin approval queue.

### Admin Dashboard & Management
- **Dashboard Overview (`public/admin.html`, `public/js/admin.js`)**:
  - Real-time counts for questions, submissions, students, registered devices, violations, flagged plagiarism pairs, active exams, and active students.
- **Exam & Question Management**:
  - Create/edit/delete exams, configure duration and timer mode, create difficulty-based sections, attach questions, toggle active status, and assign exams to roll-number lists or ranges (e.g., prefix + start–end).
  - Full CRUD for coding questions and visible/hidden/time-complexity test cases.
- **Student Management (`server/routes/studentMgmt.js`)**:
  - Add/edit/delete students, bulk import via CSV, block/unblock, restrict access, reactivate malpractice-locked sessions (preserving saved code & timer), reset exam attempts, inspect submission/violation history, and approve/deny resume requests.
- **Live Monitor (`/api/admin/live-monitor`)**:
  - Tracks active, submitted, disconnected, and not-started students with color-coded risk badges, violation counts, answered counts, and last-save timestamps.
- **Logs, Audit Trail & Backups**:
  - Views for activity logs, admin audit trail (`admin_audit`), USB change logs (`usb_logs`), network change logs (`network_logs`), and violation screenshots.
  - Encrypted database backups (`database/backups/`) triggered automatically on submissions and manually from the dashboard.

### Plagiarism Detection & Marksheets
- **Multi-Stage Plagiarism Engine (`server/utils/plagiarism.js`)**:
  - Strips language-specific comments (`C`, `C++`, `Java`, `Python`).
  - Normalizes string literals and variable/function identifiers (`V1`, `V2`, ...) while preserving language keywords.
  - Computes a weighted similarity score combining **Jaccard token similarity (20%)**, **3-gram token similarity (40%)**, and **4-gram normalized structural similarity (40%)**, flagging pairs at `>= 60%` by default.
  - Provides line-by-line structural matching for side-by-side comparison (`/api/admin/plagiarism/:id/compare`).
- **Marksheets & CSV Exports (`server/utils/marksheet.js`, `server/utils/export.js`)**:
  - Generates ranked exam marksheets with section-wise scores, percentages, violation counts, and plagiarism flags.
  - Exports Excel-compatible CSV files to `exports/` for marksheets, submissions, activity logs, plagiarism reports, and admin audit trails.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Desktop Shell** | Electron (`^40.4.1`) |
| **Backend Server** | Node.js, Express (`^4.21.0`), CORS (`^2.8.5`) |
| **Database** | SQLite via `sql.js` (`^1.11.0`) with AES-256-CBC file encryption |
| **Frontend UI** | Vanilla HTML5, CSS3, JavaScript, Monaco Editor (`0.45.0`) |
| **Reporting / Utils** | `csv-writer` (`^1.6.0`), `uuid` (`^11.0.0`), Node `crypto` & `child_process` |

---

## Project Structure

```text
Offline Code Compiler/
├── main.js                     # Electron main process, kiosk window, global shortcuts & IPC
├── preload.js                  # Context-isolated preload bridge (window.electronAPI)
├── package.json                # Project metadata, scripts, and dependencies
├── package-lock.json           # Locked dependency tree
├── .gitignore                  # Excludes node_modules, database/, exports/, logs, etc.
├── .gitattributes              # Cross-platform line ending normalization
├── LICENSE                     # MIT License
├── README.md                   # Project documentation
├── public/                     # Frontend assets served by Express
│   ├── login.html              # Unified Student & Admin login page
│   ├── student.html            # Student coding IDE & exam interface
│   ├── admin.html              # Admin management dashboard
│   ├── css/
│   │   └── style.css           # Application styles
│   └── js/
│       ├── login.js            # Login & role routing logic
│       ├── student.js          # Exam timer, Monaco IDE, auto-save & anti-cheat client
│       └── admin.js            # Admin dashboard controls & API integration
└── server/                     # Express backend & utilities
    ├── server.js               # Server entry point (default port 3000)
    ├── database/
    │   └── init.js             # AES-256 encrypted SQLite (sql.js) schema, migrations & seed data
    ├── routes/
    │   ├── auth.js             # Admin/student login, MAC check, exam window & resume checks
    │   ├── admin.js            # Questions, test cases, devices, monitor, marksheet, exports & stats
    │   ├── exam.js             # Exams, sections, question mapping & roll-range assignment
    │   ├── student.js          # Run, submit, submit-exam, auto-save, lock-malpractice & violations
    │   └── studentMgmt.js      # Student CRUD, CSV import, reactivate, block/restrict & resume requests
    └── utils/
        ├── anticheat.js        # Network interface & Windows USB monitoring utilities
        ├── backup.js           # Timestamped encrypted database backups
        ├── compiler.js         # Offline C, C++, Python, Java sandboxed compiler & runner
        ├── export.js           # CSV export helpers (submissions, logs, plagiarism, audit)
        ├── mac.js              # Local network interface MAC address detection
        ├── marksheet.js        # Ranked marksheet & individual student report generator
        └── plagiarism.js       # Identifier-normalized & n-gram plagiarism analyzer
```

*(Runtime directories `database/`, `database/backups/`, `database/screenshots/`, and `exports/` are automatically created on startup and excluded from Git via `.gitignore`.)*

---

## Prerequisites

1. **Node.js** (v18+ recommended; verified with Node `v26.2.0` and npm `11.13.0`)
2. **Local Compilers / Runtimes** available on the system `PATH` for the languages you plan to allow:
   - **C**: `gcc` (e.g., MinGW-w64 on Windows, GCC on Linux/macOS)
   - **C++**: `g++`
   - **Python**: `python` or `python3` (the compiler also checks standard Windows Python installation directories)
   - **Java**: `javac` and `java` (JDK; student entry class must be `Main`)

---

## Installation & Running

1. **Clone the repository**
   ```bash
   git clone <your-repository-url>
   cd "Offline Code Compiler"
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Start the full Electron desktop application** *(recommended for exams)*
   ```bash
   npm start
   ```
   This launches the Express server on `http://localhost:3000` and opens the Electron kiosk-capable client.

4. **Or start only the Express backend server** *(for admin/API access on port `3000`)*
   ```bash
   npm run server
   ```
   > **Note:** Student logins during an active `in_progress` session enforce Electron MAC validation (`session_mac`) and reject plain browser access.

---

## Default Credentials & Configuration

> **Important Security Notice:** Change all default credentials and hardcoded constants before deploying in a live exam environment.

| Setting | Default Value | Location |
| --- | --- | --- |
| **Default Admin Login** | `admin` / `admin123` | `server/database/init.js` (seeded if `admins` table is empty) |
| **Admin Master Exit Password** | `admin@exit2025` | `ADMIN_MASTER_PASSWORD` in `main.js` |
| **Server Port** | `3000` | `SERVER_PORT` in `main.js`, `PORT` in `server/server.js` |
| **Student Email Domain** | `@gitam.in` | `GITAM_EMAIL_DOMAIN` in `server/routes/studentMgmt.js`, `server/routes/auth.js`, and `public/js/admin.js` |
| **Plagiarism Threshold** | `60%` | `runPlagiarismCheck(submissions, threshold = 60)` in `server/utils/plagiarism.js` |
| **DB Encryption Key** | Auto-generated 256-bit hex key | `database/.encryption.key` (auto-created on first launch) |

On first startup, `server/database/init.js` also seeds **2 sample coding questions** (*Add Two Numbers* and *Maximum of Two Numbers*) with test cases so you can test compilation and grading immediately.

---

## API Reference

### Authentication (`/api/auth`)
- `POST /api/auth/admin-login` — Authenticate admin (`username`, `password`)
- `POST /api/auth/student-login` — Authenticate student (`rollNumber`), validate enrollment/device/window, and load exam or trigger resume workflow
- `GET /api/auth/resume-status/:rollNumber` — Poll pending/approved resume request status
- `GET /api/auth/mac-address` — Retrieve primary detected MAC address

### Student Exam Operations (`/api/student`)
- `POST /api/student/run` — Compile and execute code with optional custom `input`
- `GET /api/student/sample-input/:questionId` — Fetch sample input from test cases
- `POST /api/student/auto-save` — Save current code & language draft
- `POST /api/student/answer-status` — Update question status / `markedForReview` flag
- `POST /api/student/save-time` — Persist remaining exam timer seconds
- `POST /api/student/submit` — Evaluate and submit a single question against all test cases
- `POST /api/student/submit-exam` — Evaluate unsubmitted saved answers and complete the exam
- `POST /api/student/lock-malpractice` — Pause exam on violation while preserving code & remaining time
- `POST /api/student/activity-log` — Record student activity event
- `POST /api/student/log-violation` — Log anti-cheat violation
- `GET /api/student/exam-status/:rollNumber` — Retrieve current exam status

### Admin Operations (`/api/admin`)
- **Questions & Test Cases**: `GET/POST /api/admin/questions`, `PUT/DELETE /api/admin/questions/:id`, `GET /api/admin/test-cases/:questionId`, `POST /api/admin/test-cases`, `DELETE /api/admin/test-cases/:id`
- **Exams & Sections (`/api/admin/exams`)**: `GET/POST /api/admin/exams`, `GET/PUT/DELETE /api/admin/exams/:id`, `POST /api/admin/exams/:id/toggle-active`, `POST /api/admin/exams/:id/sections`, `DELETE /api/admin/exams/sections/:sectionId`, `POST/DELETE /api/admin/exams/sections/:sectionId/questions`, `POST /api/admin/exams/:id/assign`
- **Students (`/api/admin/students`)**: `GET/POST /api/admin/students`, `PUT /api/admin/students/:rollNumber/edit`, `DELETE /api/admin/students/:rollNumber`, `PUT /api/admin/students/:rollNumber/block`, `PUT /api/admin/students/:rollNumber/restrict`, `PUT /api/admin/students/:rollNumber/reactivate`, `POST /api/admin/students/import-csv`, `POST /api/admin/students/:rollNumber/reset`, `GET /api/admin/students/:rollNumber/history`, `GET /api/admin/students/resume-requests`, `POST /api/admin/students/resume-requests/:id/approve|deny`
- **Monitoring, Devices & Windows**: `GET /api/admin/stats`, `GET /api/admin/live-monitor`, `GET/POST/DELETE /api/admin/devices`, `POST /api/admin/devices/register-current`, `GET /api/admin/current-mac`, `GET/POST /api/admin/exam-window`
- **Plagiarism, Marksheets, Logs & Exports**: `POST /api/admin/plagiarism/run`, `GET /api/admin/plagiarism`, `GET /api/admin/plagiarism/:id/compare`, `GET /api/admin/marksheet/:examId`, `GET /api/admin/marksheet/:examId/export`, `GET /api/admin/marksheet/:examId/student/:rollNumber`, `GET /api/admin/submissions`, `GET /api/admin/activity-logs`, `GET /api/admin/usb-logs`, `GET /api/admin/network-logs`, `GET /api/admin/screenshots`, `GET /api/admin/audit`, `GET /api/admin/export/:type`, `POST /api/admin/backup`, `POST /api/admin/reset-assignments`

---

## Database Architecture

The SQLite database (`database/exam.db`) is stored encrypted on disk using **AES-256-CBC** with a key stored in `database/.encryption.key`. Core tables initialized in `server/database/init.js` include:

- `admins`, `admin_audit`
- `students`, `allowed_devices`, `exam_window`
- `questions`, `test_cases`, `student_questions`
- `exams`, `exam_sections`, `exam_section_questions`, `student_exams`, `student_answers`
- `submissions`, `plagiarism_reports`
- `activity_logs`, `violation_screenshots`, `usb_logs`, `network_logs`, `student_resume_requests`

---

## Security & GitHub Upload Notes

Before pushing this repository to GitHub:
1. **Never commit runtime folders**: `.gitignore` automatically ignores `node_modules/`, `database/` (`exam.db`, `.encryption.key`, `backups/`, `screenshots/`), and `exports/`.
2. **Use Git CLI or GitHub Desktop** (rather than dragging the entire folder into GitHub's web uploader) so `.gitignore` is respected and sensitive local test data is not uploaded.
3. **Update default secrets** (`admin123`, `admin@exit2025`, and `@gitam.in` domain rules if deploying at another institution).

---

## License

Licensed under the [MIT License](LICENSE).
