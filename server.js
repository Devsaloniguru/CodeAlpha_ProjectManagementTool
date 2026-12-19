const express = require('express');
const http = require('http');
const cors = require('cors');
const path = require('path');
const { Server } = require('socket.io');
const db = require('./db');
const { hashPassword, verifyPassword, signToken, verifyToken, requireAuth } = require('./auth');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const PORT = process.env.PORT || 3003;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const VALID_STATUSES = ['todo', 'in_progress', 'in_review', 'done'];
const STATUS_LABELS = { todo: 'To Do', in_progress: 'In Progress', in_review: 'In Review', done: 'Done' };
const AVATAR_COLORS = ['#0f766e', '#6366f1', '#d97706', '#e11d48', '#0284c7', '#7c3aed'];

// Socket.io auth & rooms
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  const user = verifyToken(token);
  if (!user) return next(new Error('Unauthorized socket connection'));
  socket.user = user;
  next();
});

io.on('connection', (socket) => {
  socket.join(`user:${socket.user.id}`);
  socket.on('join:project', (projectId) => {
    const pid = Number(projectId);
    const member = db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(pid, socket.user.id);
    if (member) socket.join(`project:${pid}`);
  });
  socket.on('leave:project', (projectId) => {
    socket.leave(`project:${Number(projectId)}`);
  });
});

function isMember(projectId, userId) {
  return !!db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId);
}

function notifyProjectMembers(projectId, actorId, message, specificUserId = null) {
  const members = db.prepare('SELECT user_id FROM project_members WHERE project_id = ?').all(projectId);
  const targets = specificUserId ? [specificUserId] : members.map((m) => m.user_id);
  const insertNotif = db.prepare('INSERT INTO notifications (user_id, project_id, message) VALUES (?, ?, ?)');
  for (const uid of targets) {
    if (uid === actorId) continue;
    const info = insertNotif.run(uid, projectId, message);
    const notif = db.prepare('SELECT * FROM notifications WHERE id = ?').get(Number(info.lastInsertRowid));
    io.to(`user:${uid}`).emit('notification', notif);
  }
}

function getTaskFull(taskId) {
  const task = db
    .prepare(`
      SELECT t.*, u.name AS assignee_name, u.avatar_color AS assignee_color, u.email AS assignee_email,
             (SELECT COUNT(*) FROM comments c WHERE c.task_id = t.id) AS comments_count
      FROM tasks t
      LEFT JOIN users u ON u.id = t.assignee_id
      WHERE t.id = ?
    `)
    .get(taskId);
  return task;
}

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'CodeAlpha_ProjectManagementTool' }));

// ---------- Auth ----------
app.post('/api/auth/register', (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password || String(password).length < 6) {
    return res.status(400).json({ error: 'Name, email, and password (min 6 chars) are required.' });
  }
  const cleanEmail = String(email).trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail)) {
    return res.status(409).json({ error: 'Email already registered.' });
  }
  const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
  const info = db
    .prepare('INSERT INTO users (name, email, password_hash, avatar_color) VALUES (?, ?, ?, ?)')
    .run(String(name).trim(), cleanEmail, hashPassword(String(password)), color);
  const user = db.prepare('SELECT id, name, email, avatar_color FROM users WHERE id = ?').get(Number(info.lastInsertRowid));
  const token = signToken({ id: user.id, name: user.name, email: user.email });
  res.status(201).json({ user, token });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim().toLowerCase());
  if (!row || !verifyPassword(String(password || ''), row.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  const user = { id: row.id, name: row.name, email: row.email, avatar_color: row.avatar_color };
  res.json({ user, token: signToken({ id: user.id, name: user.name, email: user.email }) });
});

app.get('/api/users', requireAuth, (_req, res) => {
  const users = db.prepare('SELECT id, name, email, avatar_color FROM users ORDER BY name ASC').all();
  res.json({ users });
});

// ---------- Projects ----------
app.get('/api/projects', requireAuth, (req, res) => {
  const projects = db
    .prepare(`
      SELECT p.*, pm.role,
             (SELECT COUNT(*) FROM project_members m WHERE m.project_id = p.id) AS members_count,
             (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS tasks_count,
             (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'done') AS done_count
      FROM projects p
      JOIN project_members pm ON pm.project_id = p.id
      WHERE pm.user_id = ?
      ORDER BY p.id DESC
    `)
    .all(req.user.id);
  res.json({ projects });
});

app.post('/api/projects', requireAuth, (req, res) => {
  const { name, description, accent_color } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'Project name is required.' });
  }
  const info = db
    .prepare('INSERT INTO projects (name, description, accent_color, owner_id) VALUES (?, ?, ?, ?)')
    .run(String(name).trim(), String(description || '').trim(), String(accent_color || '#0f766e'), req.user.id);
  const pid = Number(info.lastInsertRowid);
  db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)').run(pid, req.user.id, 'owner');
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(pid);
  res.status(201).json({ project });
});

app.get('/api/projects/:id', requireAuth, (req, res) => {
  const pid = Number(req.params.id);
  if (!isMember(pid, req.user.id)) return res.status(403).json({ error: 'Access denied to this project.' });

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(pid);
  if (!project) return res.status(404).json({ error: 'Project not found.' });

  const members = db
    .prepare(`
      SELECT u.id, u.name, u.email, u.avatar_color, pm.role
      FROM project_members pm JOIN users u ON u.id = pm.user_id
      WHERE pm.project_id = ? ORDER BY pm.role DESC, u.name ASC
    `)
    .all(pid);

  const tasks = db
    .prepare(`
      SELECT t.*, u.name AS assignee_name, u.avatar_color AS assignee_color, u.email AS assignee_email,
             (SELECT COUNT(*) FROM comments c WHERE c.task_id = t.id) AS comments_count
      FROM tasks t
      LEFT JOIN users u ON u.id = t.assignee_id
      WHERE t.project_id = ?
      ORDER BY t.position ASC, t.id DESC
    `)
    .all(pid);

  res.json({ project, members, tasks });
});

app.post('/api/projects/:id/members', requireAuth, (req, res) => {
  const pid = Number(req.params.id);
  if (!isMember(pid, req.user.id)) return res.status(403).json({ error: 'Access denied.' });
  const email = String(req.body?.email || '').trim().toLowerCase();
  const target = db.prepare('SELECT id, name, email, avatar_color FROM users WHERE email = ?').get(email);
  if (!target) return res.status(404).json({ error: 'No registered user found with that email.' });
  if (isMember(pid, target.id)) return res.status(409).json({ error: 'User is already a member of this project.' });

  db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)').run(pid, target.id, 'member');
  const project = db.prepare('SELECT name FROM projects WHERE id = ?').get(pid);
  notifyProjectMembers(pid, req.user.id, `${req.user.name} added you to project "${project.name}"`, target.id);
  io.to(`project:${pid}`).emit('member:added', { ...target, role: 'member' });
  res.status(201).json({ member: { ...target, role: 'member' } });
});

// ---------- Tasks ----------
app.post('/api/projects/:id/tasks', requireAuth, (req, res) => {
  const pid = Number(req.params.id);
  if (!isMember(pid, req.user.id)) return res.status(403).json({ error: 'Access denied.' });
  const { title, description, status = 'todo', priority = 'medium', label = '', due_date = '', assignee_id = null } = req.body || {};
  if (!title || !String(title).trim()) return res.status(400).json({ error: 'Task title is required.' });
  const safeStatus = VALID_STATUSES.includes(status) ? status : 'todo';
  const safePriority = ['low', 'medium', 'high'].includes(priority) ? priority : 'medium';

  const info = db
    .prepare(`
      INSERT INTO tasks (project_id, title, description, status, priority, label, due_date, assignee_id, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(pid, String(title).trim(), String(description || '').trim(), safeStatus, safePriority, String(label || '').trim(), String(due_date || ''), assignee_id ? Number(assignee_id) : null, req.user.id);

  const task = getTaskFull(Number(info.lastInsertRowid));
  io.to(`project:${pid}`).emit('task:created', task);
  notifyProjectMembers(pid, req.user.id, `${req.user.name} created task "${task.title}"`);
  if (task.assignee_id && task.assignee_id !== req.user.id) {
    notifyProjectMembers(pid, req.user.id, `${req.user.name} assigned "${task.title}" to you`, task.assignee_id);
  }
  res.status(201).json({ task });
});

app.put('/api/tasks/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const prev = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  if (!prev) return res.status(404).json({ error: 'Task not found.' });
  if (!isMember(prev.project_id, req.user.id)) return res.status(403).json({ error: 'Access denied.' });

  const { title, description, status, priority, label, due_date, assignee_id } = req.body || {};
  const nextStatus = status && VALID_STATUSES.includes(status) ? status : prev.status;
  const nextPriority = priority && ['low', 'medium', 'high'].includes(priority) ? priority : prev.priority;
  const nextAssignee = assignee_id === '' || assignee_id === null ? (assignee_id === undefined ? prev.assignee_id : null) : Number(assignee_id);

  db.prepare(`
    UPDATE tasks SET title = ?, description = ?, status = ?, priority = ?, label = ?, due_date = ?, assignee_id = ?
    WHERE id = ?
  `).run(
    title !== undefined ? String(title).trim() : prev.title,
    description !== undefined ? String(description).trim() : prev.description,
    nextStatus,
    nextPriority,
    label !== undefined ? String(label).trim() : prev.label,
    due_date !== undefined ? String(due_date) : prev.due_date,
    nextAssignee,
    id
  );

  const task = getTaskFull(id);
  io.to(`project:${prev.project_id}`).emit('task:updated', task);
  if (nextStatus !== prev.status) {
    notifyProjectMembers(prev.project_id, req.user.id, `${req.user.name} moved "${task.title}" to ${STATUS_LABELS[nextStatus]}`);
  }
  if (nextAssignee && nextAssignee !== prev.assignee_id) {
    notifyProjectMembers(prev.project_id, req.user.id, `${req.user.name} assigned "${task.title}" to you`, nextAssignee);
  }
  res.json({ task });
});

app.delete('/api/tasks/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const task = db.prepare('SELECT id, project_id, title FROM tasks WHERE id = ?').get(id);
  if (!task) return res.status(404).json({ error: 'Task not found.' });
  if (!isMember(task.project_id, req.user.id)) return res.status(403).json({ error: 'Access denied.' });
  db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
  io.to(`project:${task.project_id}`).emit('task:deleted', { id });
  res.json({ deleted: true });
});

// ---------- Task Comments ----------
app.get('/api/tasks/:id/comments', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const task = db.prepare('SELECT project_id FROM tasks WHERE id = ?').get(id);
  if (!task) return res.status(404).json({ error: 'Task not found.' });
  if (!isMember(task.project_id, req.user.id)) return res.status(403).json({ error: 'Access denied.' });

  const comments = db
    .prepare(`
      SELECT c.*, u.name AS author_name, u.avatar_color
      FROM comments c JOIN users u ON u.id = c.user_id
      WHERE c.task_id = ? ORDER BY c.id ASC
    `)
    .all(id);
  res.json({ comments });
});

app.post('/api/tasks/:id/comments', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const content = String(req.body?.content || '').trim();
  if (!content) return res.status(400).json({ error: 'Comment cannot be empty.' });
  const task = db.prepare('SELECT id, project_id, title FROM tasks WHERE id = ?').get(id);
  if (!task) return res.status(404).json({ error: 'Task not found.' });
  if (!isMember(task.project_id, req.user.id)) return res.status(403).json({ error: 'Access denied.' });

  const info = db.prepare('INSERT INTO comments (task_id, user_id, content) VALUES (?, ?, ?)').run(id, req.user.id, content);
  const comment = db
    .prepare('SELECT c.*, u.name AS author_name, u.avatar_color FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?')
    .get(Number(info.lastInsertRowid));

  io.to(`project:${task.project_id}`).emit('comment:added', { task_id: id, comment });
  notifyProjectMembers(task.project_id, req.user.id, `${req.user.name} commented on "${task.title}"`);
  res.status(201).json({ comment });
});

// ---------- Notifications ----------
app.get('/api/notifications', requireAuth, (req, res) => {
  const notifications = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 25')
    .all(req.user.id);
  res.json({ notifications });
});

app.post('/api/notifications/read-all', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true });
});

server.listen(PORT, () => {
  console.log(`CodeAlpha Project Management Tool running at http://localhost:${PORT}`);
});
