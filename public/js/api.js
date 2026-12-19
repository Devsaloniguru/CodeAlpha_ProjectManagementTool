const PM = {
  socket: null,
  getToken() { return localStorage.getItem('ca_pm_token'); },
  getUser() { try { return JSON.parse(localStorage.getItem('ca_pm_user') || 'null'); } catch { return null; } },
  setSession(user, token) { localStorage.setItem('ca_pm_token', token); localStorage.setItem('ca_pm_user', JSON.stringify(user)); },
  clearSession() { localStorage.removeItem('ca_pm_token'); localStorage.removeItem('ca_pm_user'); },
  requireLogin() { if (!this.getToken()) { location.href = '/auth.html'; return false; } return true; },
  async request(url, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (this.getToken()) headers.Authorization = `Bearer ${this.getToken()}`;
    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { this.clearSession(); location.href = '/auth.html'; throw new Error('Session expired'); }
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  },
  esc(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  },
  initials(n) { return String(n || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase(); },
  toast(msg, type = 'info') {
    let w = document.querySelector('.toast-container');
    if (!w) { w = document.createElement('div'); w.className = 'toast-container'; document.body.appendChild(w); }
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    w.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  },
  connectSocket(onNotif) {
    if (!window.io || !this.getToken()) return null;
    if (this.socket) return this.socket;
    this.socket = io({ auth: { token: this.getToken() } });
    this.socket.on('notification', (n) => {
      this.toast(`🔔 ${n.message}`, 'success');
      if (onNotif) onNotif(n);
      this.refreshNotifCount();
    });
    return this.socket;
  },
  async refreshNotifCount() {
    const badge = document.getElementById('notif-badge');
    if (!badge || !this.getToken()) return;
    try {
      const { notifications } = await this.request('/api/notifications');
      const unread = notifications.filter((n) => !n.is_read).length;
      badge.textContent = unread;
      badge.style.display = unread > 0 ? 'grid' : 'none';
      return notifications;
    } catch { return []; }
  },
  renderNavbar() {
    const user = this.getUser();
    const h = document.getElementById('site-header');
    if (!h) return;
    h.className = 'navbar';
    h.innerHTML = `
      <div class="container nav-inner">
        <a href="/index.html" class="brand"><span class="brand-mark">T</span><span>TaskFlow Boards</span></a>
        <div class="nav-right">
          ${
            user
              ? `<span class="live-dot">Live</span>
                 <button class="notif-btn" id="notif-toggle" title="Notifications">🔔<span class="notif-badge" id="notif-badge" style="display:none">0</span></button>
                 <div class="avatar" style="background:${this.esc(user.avatar_color)}" title="${this.esc(user.name)}">${this.initials(user.name)}</div>
                 <button class="btn btn-light btn-sm" id="logout-btn">Logout</button>`
              : `<a href="/auth.html" class="btn btn-primary btn-sm">Login</a>`
          }
        </div>
      </div>`;
    if (user) {
      document.getElementById('logout-btn').onclick = () => { this.clearSession(); location.href = '/auth.html'; };
      document.getElementById('notif-toggle').onclick = async () => {
        const existing = document.getElementById('notif-dd');
        if (existing) { existing.remove(); return; }
        const list = (await this.refreshNotifCount()) || [];
        const dd = document.createElement('div');
        dd.id = 'notif-dd';
        dd.className = 'notif-dropdown';
        dd.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <strong>Notifications</strong>
            <button class="btn btn-outline btn-sm" id="mark-read-btn">Mark all read</button>
          </div>
          ${list.length ? list.map((n) => `<div class="notif-item ${n.is_read ? '' : 'unread'}">${this.esc(n.message)}</div>`).join('') : '<p style="color:var(--muted); font-size:0.84rem;">No notifications yet.</p>'}
        `;
        document.body.appendChild(dd);
        document.getElementById('mark-read-btn').onclick = async () => {
          await this.request('/api/notifications/read-all', { method: 'POST' });
          dd.remove();
          this.refreshNotifCount();
        };
      };
      this.refreshNotifCount();
    }
  },
};
