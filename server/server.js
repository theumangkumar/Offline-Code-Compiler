const express = require('express');
const cors = require('cors');
const path = require('path');
const { initDatabase } = require('./database/init');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Serve static files from public directory
app.use(express.static(path.join(__dirname, '..', 'public')));

// Serve screenshots directory
app.use('/screenshots', express.static(path.join(__dirname, '..', 'database', 'screenshots')));

// Serve exports directory
app.use('/exports', express.static(path.join(__dirname, '..', 'exports')));

// Root route
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'login.html'));
});

// Initialize database and start server
initDatabase().then(() => {
    // Load routes
    const authRoutes = require('./routes/auth');
    const adminRoutes = require('./routes/admin');
    const studentRoutes = require('./routes/student');
    const examRoutes = require('./routes/exam');
    const studentMgmtRoutes = require('./routes/studentMgmt');

    // Register routes
    app.use('/api/auth', authRoutes);
    app.use('/api/admin', adminRoutes);
    app.use('/api/student', studentRoutes);
    app.use('/api/admin/exams', examRoutes);
    app.use('/api/admin/students', studentMgmtRoutes);

    app.listen(PORT, () => {
        console.log(`🚀 Exam Server v2.5 running at http://localhost:${PORT}`);
        if (process.send) {
            process.send('server-ready');
        }
    });
}).catch(err => {
    console.error('Failed to initialize database:', err);
    process.exit(1);
});
