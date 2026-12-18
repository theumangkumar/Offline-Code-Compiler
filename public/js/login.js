const API = 'http://localhost:3000/api';

function switchTab(tab) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.login-form').forEach(f => f.classList.remove('active'));

    if (tab === 'admin') {
        document.querySelectorAll('.tab-btn')[1].classList.add('active');
        document.getElementById('admin-form').classList.add('active');
    } else {
        document.querySelectorAll('.tab-btn')[0].classList.add('active');
        document.getElementById('student-form').classList.add('active');
    }
}

async function studentLogin() {
    const rollNumber = document.getElementById('roll-number').value.trim();
    if (!rollNumber) {
        showError('student-error', 'Please enter your roll number');
        return;
    }

    try {
        const res = await fetch(`${API}/auth/student-login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rollNumber })
        });

        const data = await res.json();

        if (!res.ok) {
            showError('student-error', data.error || 'Login failed');
            return;
        }

        if (data.success) {
            // Store session data
            sessionStorage.setItem('rollNumber', rollNumber);
            sessionStorage.setItem('examData', JSON.stringify(data));

            // DO NOT call enableKiosk() here — it causes a window blur during navigation
            // Kiosk is enabled in student.js AFTER the exam UI is fully initialized

            window.location.href = '/student.html';
        }
    } catch (error) {
        showError('student-error', 'Connection error. Please try again.');
    }
}

async function adminLogin() {
    const username = document.getElementById('admin-username').value.trim();
    const password = document.getElementById('admin-password').value.trim();

    if (!username || !password) {
        showError('admin-error', 'Please fill in all fields');
        return;
    }

    try {
        const res = await fetch(`${API}/auth/admin-login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });

        const data = await res.json();

        if (!res.ok) {
            showError('admin-error', data.error || 'Login failed');
            return;
        }

        if (data.success) {
            sessionStorage.setItem('adminToken', data.token);
            sessionStorage.setItem('adminUsername', username);

            // Disable kiosk for admin
            if (window.electronAPI) {
                window.electronAPI.disableKiosk();
            }

            window.location.href = '/admin.html';
        }
    } catch (error) {
        showError('admin-error', 'Connection error. Please try again.');
    }
}

function showError(id, msg) {
    const el = document.getElementById(id);
    el.textContent = msg;
    el.classList.remove('hidden');
    setTimeout(() => el.classList.add('hidden'), 5000);
}

// Handle Enter key
document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        if (document.getElementById('student-form').classList.contains('active')) {
            studentLogin();
        } else {
            adminLogin();
        }
    }
});
