const crypto = require('crypto');

const SECRET = process.env.JWT_SECRET || 'codealpha-pm-dev-secret-change-in-prod';
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const kb = Buffer.from(keyHex, 'hex');
  const db = crypto.scryptSync(password, salt, 64);
  return kb.length === db.length && crypto.timingSafeEqual(kb, db);
}

function b64u(x) { return Buffer.from(x).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function b64uDec(x) { const p = x.replace(/-/g, '+').replace(/_/g, '/'); return Buffer.from(p + '='.repeat((4 - (p.length % 4)) % 4), 'base64').toString('utf8'); }

function signToken(payload) {
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const b = b64u(JSON.stringify({ ...payload, exp: Date.now() + TOKEN_TTL_MS }));
  const s = crypto.createHmac('sha256', SECRET).update(`${h}.${b}`).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${h}.${b}.${s}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, b, s] = parts;
  const exp = crypto.createHmac('sha256', SECRET).update(`${h}.${b}`).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const sb = Buffer.from(s), eb = Buffer.from(exp);
  if (sb.length !== eb.length || !crypto.timingSafeEqual(sb, eb)) return null;
  try {
    const data = JSON.parse(b64uDec(b));
    return data.exp && Date.now() <= data.exp ? data : null;
  } catch { return null; }
}

function requireAuth(req, res, next) {
  const auth = req.headers.authorization || '';
  const payload = verifyToken(auth.startsWith('Bearer ') ? auth.slice(7).trim() : null);
  if (!payload) return res.status(401).json({ error: 'Authentication required.' });
  req.user = payload;
  next();
}

module.exports = { hashPassword, verifyPassword, signToken, verifyToken, requireAuth };
