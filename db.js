const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword } = require('./auth');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'pm.db'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    avatar_color TEXT DEFAULT '#0f766e',
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    accent_color TEXT DEFAULT '#0f766e',
    owner_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS project_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    UNIQUE(project_id, user_id),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo',
    priority TEXT NOT NULL DEFAULT 'medium',
    label TEXT DEFAULT '',
    due_date TEXT DEFAULT '',
    assignee_id INTEGER,
    created_by INTEGER NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (assignee_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    project_id INTEGER,
    message TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

function seed() {
  if (db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt > 0) return;

  const insUser = db.prepare('INSERT INTO users (name, email, password_hash, avatar_color) VALUES (?, ?, ?, ?)');
  const u1 = Number(insUser.run('Aarav Sharma', 'demo@codealpha.tech', hashPassword('Demo@1234'), '#0f766e').lastInsertRowid);
  const u2 = Number(insUser.run('Meera Joshi', 'meera@codealpha.tech', hashPassword('Demo@1234'), '#6366f1').lastInsertRowid);
  const u3 = Number(insUser.run('Kabir Singh', 'kabir@codealpha.tech', hashPassword('Demo@1234'), '#d97706').lastInsertRowid);

  const p1 = Number(
    db
      .prepare('INSERT INTO projects (name, description, accent_color, owner_id) VALUES (?, ?, ?, ?)')
      .run('CodeAlpha Internship Launch', 'Plan, build, and ship all Full Stack Development tasks with team reviews.', '#0f766e', u1)
      .lastInsertRowid
  );
  const p2 = Number(
    db
      .prepare('INSERT INTO projects (name, description, accent_color, owner_id) VALUES (?, ?, ?, ?)')
      .run('Website Redesign Q1', 'Refresh landing page, performance audit, and mobile responsiveness.', '#4f46e5', u1)
      .lastInsertRowid
  );

  const insMem = db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)');
  insMem.run(p1, u1, 'owner');
  insMem.run(p1, u2, 'member');
  insMem.run(p1, u3, 'member');
  insMem.run(p2, u1, 'owner');
  insMem.run(p2, u2, 'member');

  const insTask = db.prepare(`
    INSERT INTO tasks (project_id, title, description, status, priority, label, due_date, assignee_id, created_by, position)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const t1 = Number(insTask.run(p1, 'Finalize database schema', 'Design normalized tables for users, projects, tasks, and comments.', 'done', 'high', 'Backend', '2026-12-22', u3, u1, 0).lastInsertRowid);
  const t2 = Number(insTask.run(p1, 'Build real-time WebSocket alerts', 'Emit Socket.io notifications whenever tasks are moved, assigned, or commented on.', 'in_progress', 'high', 'Feature', '2026-12-24', u1, u1, 0).lastInsertRowid);
  insTask.run(p1, 'Design Kanban drag-and-drop UI', 'Smooth HTML5 drag-and-drop across To Do, In Progress, Review, and Done columns.', 'in_review', 'medium', 'Frontend', '2026-12-25', u2, u1, 0);
  insTask.run(p1, 'Record LinkedIn demo video', 'Walk through all features and link GitHub repositories.', 'todo', 'medium', 'Submission', '2026-12-28', u1, u1, 0);
  insTask.run(p1, 'Write API documentation', 'Document REST endpoints and demo credentials in README.md.', 'todo', 'low', 'Docs', '2026-12-27', u2, u3, 1);

  insTask.run(p2, 'Audit Core Web Vitals', 'Measure LCP, CLS, and mobile navigation latency.', 'todo', 'medium', 'Perf', '2026-12-29', u2, u1, 0);
  insTask.run(p2, 'Hero section illustration refresh', 'Create crisp responsive SVG banners.', 'in_progress', 'high', 'Design', '2026-12-26', u1, u2, 0);

  db.prepare('INSERT INTO comments (task_id, user_id, content) VALUES (?, ?, ?)').run(t2, u2, 'Let us broadcast task:updated events per project room so only collaborators get notified!');
  db.prepare('INSERT INTO comments (task_id, user_id, content) VALUES (?, ?, ?)').run(t2, u3, 'Agreed — also store unread notifications in SQLite so they persist on refresh.');
  db.prepare('INSERT INTO comments (task_id, user_id, content) VALUES (?, ?, ?)').run(t1, u1, 'Schema verified with foreign key cascades enabled.');

  db.prepare('INSERT INTO notifications (user_id, project_id, message) VALUES (?, ?, ?)').run(u1, p1, 'Meera Joshi commented on "Build real-time WebSocket alerts"');
  db.prepare('INSERT INTO notifications (user_id, project_id, message) VALUES (?, ?, ?)').run(u1, p1, 'Kabir Singh completed "Finalize database schema"');
}

seed();

module.exports = db;
