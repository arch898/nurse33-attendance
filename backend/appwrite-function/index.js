import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const TABLES = {
  students: 'Studens', sessions: 'Sessions', attendance: 'Attendance',
  staff: 'Staff', invitations: 'Envitaion',
};
const JSON_HEADERS = { 'Content-Type': 'application/json' };

export default async ({ req, res, log, error }) => {
  const headers = corsHeaders();
  if ((req.method || 'GET').toUpperCase() === 'OPTIONS') return res.send('', 204, headers);
  try {
    const method = (req.method || 'GET').toUpperCase();
    const path = String(req.path || '/').replace(/\/+$/, '') || '/';
    const body = req.bodyJson && typeof req.bodyJson === 'object' ? req.bodyJson : {};
    const action = String(body.action || '').trim();
    if (method === 'GET' && ['/', '/health'].includes(path)) {
      return res.json({ ok: true, service: 'NURSE33-API', mode: 'diagnostic-v5', message: 'Function is running.' }, 200, headers);
    }
    if (method === 'GET' && path === '/diagnostics') {
      const report = await diagnose();
      return res.json(report, report.ok ? 200 : 503, headers);
    }
    if (method !== 'POST') return res.json({ ok: false, error: 'Method not allowed', allowed: ['GET /health', 'GET /diagnostics', 'POST /'] }, 405, headers);
    const cfg = config();
    if (!action) return res.json({ ok: false, error: 'Missing action' }, 400, headers);

    // Student QR issuance: the ID/name must match the approved roster.
    if (action === 'student.issueQr') {
      const studentId = clean(body.studentId, 50);
      const fullName = clean(body.fullName, 150);
      if (!studentId || !fullName) return res.json({ ok: false, error: 'studentId and fullName are required' }, 400, headers);
      const student = await findOne(cfg, TABLES.students, 'student_id', studentId);
      if (!student || normalize(student.full_name) !== normalize(fullName)) {
        return res.json({ ok: false, error: 'Student ID/name does not match the approved roster' }, 403, headers);
      }
      const now = Math.floor(Date.now() / 1000);
      const payload = { v: 1, sid: studentId, iat: now, exp: now + 45, nonce: randomBytes(16).toString('base64url') };
      const token = signToken(payload, cfg.qrSecret);
      return res.json({ ok: true, token, expiresAt: new Date(payload.exp * 1000).toISOString(), refreshAfterSeconds: 20 }, 200, headers);
    }

    // All remaining actions require a real Appwrite user JWT and a staff record.
    const auth = await requireStaff(req, cfg);
    if (!auth.ok) return res.json({ ok: false, error: auth.error }, auth.status, headers);
    const { userId, role, staff, user } = auth;
    const writeAllowed = role === 'supervisor';

    // Authenticated staff profile: role and status are always server-controlled.
    if (action === 'auth.me') {
      return res.json({ ok: true, user: {
        userId, fullName: staff.full_name || '', email: user.email || staff.email || '',
        role: staff.role, status: staff.status,
        profileComplete: Boolean(String(staff.full_name || '').trim()),
      } }, 200, headers);
    }

    if (action === 'staff.profile.update') {
      const fullName = clean(body.fullName, 150);
      if (fullName.length < 3) return res.json({ ok: false, error: 'اكتب الاسم الكامل (3 أحرف على الأقل).' }, 400, headers);
      const updated = await patchRow(cfg, TABLES.staff, staff.$id, {
        full_name: fullName,
        email: clean(user.email || staff.email, 150),
      });
      return res.json({ ok: true, user: {
        userId, fullName: updated.full_name, email: user.email || updated.email,
        role: updated.role, status: updated.status, profileComplete: true,
      } }, 200, headers);
    }

    if (action === 'session.start') {
      if (!writeAllowed) return forbidden(res, headers);
      const sessionName = clean(body.sessionName, 150);
      if (!sessionName) return res.json({ ok: false, error: 'sessionName is required' }, 400, headers);
      const active = await listRows(cfg, TABLES.sessions, [queryEqual('status', 'active')], 100);
      for (const s of active) await patchRow(cfg, TABLES.sessions, s.$id, { status: 'ended', ended_at: new Date().toISOString() });
      const created = await createRow(cfg, TABLES.sessions, {
        session_name: sessionName, status: 'active', started_at: new Date().toISOString(),
        ended_at: null, created_by: userId,
      });
      return res.json({ ok: true, session: publicSession(created) }, 201, headers);
    }

    if (action === 'session.end') {
      if (!writeAllowed) return forbidden(res, headers);
      const sessionId = clean(body.sessionId, 50);
      if (!sessionId) return res.json({ ok: false, error: 'sessionId is required' }, 400, headers);
      const session = await getRow(cfg, TABLES.sessions, sessionId);
      if (!session) return res.json({ ok: false, error: 'Session not found' }, 404, headers);
      const updated = await patchRow(cfg, TABLES.sessions, sessionId, { status: 'ended', ended_at: new Date().toISOString() });
      return res.json({ ok: true, session: publicSession(updated) }, 200, headers);
    }

    if (action === 'attendance.scan') {
      if (!writeAllowed) return forbidden(res, headers);
      const token = clean(body.token, 3000);
      const payload = verifyToken(token, cfg.qrSecret);
      if (!payload) return res.json({ ok: false, error: 'Invalid or expired QR token' }, 401, headers);
      const student = await findOne(cfg, TABLES.students, 'student_id', payload.sid);
      if (!student) return res.json({ ok: false, error: 'Student is not on the approved roster' }, 404, headers);
      const active = await listRows(cfg, TABLES.sessions, [queryEqual('status', 'active')], 10);
      const session = active[0];
      if (!session) return res.json({ ok: false, error: 'No active attendance session' }, 409, headers);
      const existing = await listRows(cfg, TABLES.attendance, [queryEqual('student_id', payload.sid), queryEqual('session_id', session.$id)], 1);
      if (existing.length) return res.json({ ok: true, duplicate: true, message: 'Attendance already recorded for this session' }, 200, headers);
      try {
        const record = await createRow(cfg, TABLES.attendance, {
          student_id: payload.sid, session_id: session.$id,
          scanned_at: new Date().toISOString(), status: 'present',
        });
        return res.json({ ok: true, duplicate: false, attendance: { id: record.$id, studentId: payload.sid, fullName: student.full_name, sessionId: session.$id, scannedAt: record.scanned_at, status: record.status } }, 201, headers);
      } catch (e) {
        // A composite unique index also protects against simultaneous duplicate scans.
        const again = await listRows(cfg, TABLES.attendance, [queryEqual('student_id', payload.sid), queryEqual('session_id', session.$id)], 1).catch(() => []);
        if (again.length) return res.json({ ok: true, duplicate: true, message: 'Attendance already recorded for this session' }, 200, headers);
        throw e;
      }
    }

    if (action === 'attendance.list') {
      const sessionId = clean(body.sessionId, 50);
      const queries = sessionId ? [queryEqual('session_id', sessionId)] : [];
      const rows = await listRows(cfg, TABLES.attendance, queries, 500);
      const enriched = await Promise.all(rows.map(async (r) => {
        const student = await findOne(cfg, TABLES.students, 'student_id', r.student_id).catch(() => null);
        return { id: r.$id, studentId: r.student_id, fullName: student?.full_name || '', sessionId: r.session_id, scannedAt: r.scanned_at, status: r.status };
      }));
      return res.json({ ok: true, records: enriched }, 200, headers);
    }

    if (action === 'students.list') {
      const rows = await listRows(cfg, TABLES.students, [], 500);
      return res.json({ ok: true, students: rows.map(s => ({ studentId: s.student_id, fullName: s.full_name })) }, 200, headers);
    }

    if (action === 'sessions.list') {
      const rows = await listRows(cfg, TABLES.sessions, [], 100);
      return res.json({ ok: true, sessions: rows.map(publicSession) }, 200, headers);
    }

    if (action === 'attendance.update') {
      if (!writeAllowed) return forbidden(res, headers);
      const id = clean(body.attendanceId, 50);
      const status = clean(body.status, 20);
      if (!id || !['present', 'late', 'absent'].includes(status)) return res.json({ ok: false, error: 'Valid attendanceId and status are required' }, 400, headers);
      const row = await patchRow(cfg, TABLES.attendance, id, { status });
      return res.json({ ok: true, attendance: { id: row.$id, status: row.status } }, 200, headers);
    }

    return res.json({ ok: false, error: 'Unknown action' }, 404, headers);
  } catch (e) {
    const status = Number(e?.status || 500);
    const incident = randomBytes(6).toString('hex');
    error(JSON.stringify({ incident, message: e?.message || 'unknown', status, stack: e?.stack || null }));
    return res.json({ ok: false, error: 'Request failed', incident, upstreamStatus: status, diagnostic: safeDiagnosticMessage(e?.message || '') }, status >= 400 && status < 600 ? status : 500, headers);
  }
};

function config() {
  const c = {
    endpoint: process.env.NURSE33_ENDPOINT?.replace(/\/+$/, ''),
    project: process.env.NURSE33_PROJECT_ID,
    database: process.env.NURSE33_DATABASE_ID,
    key: process.env.NURSE33_API_KEY,
    qrSecret: process.env.NURSE33_QR_SECRET,
  };
  const missing = Object.entries(c).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) throw Object.assign(new Error(`Missing function environment variables: ${missing.join(', ')}`), { status: 500 });
  return c;
}
function corsHeaders() { return { ...JSON_HEADERS, 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Appwrite-JWT', 'Cache-Control': 'no-store' }; }
function clean(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }
function normalize(v) { return String(v || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase(); }
function queryEqual(key, value) { return JSON.stringify({ method: 'equal', attribute: key, values: [value] }); }
function url(cfg, path) { return `${cfg.endpoint}${path}`; }
async function api(cfg, path, method = 'GET', body, jwt) {
  const h = { 'X-Appwrite-Project': cfg.project, 'X-Appwrite-Key': cfg.key, 'Content-Type': 'application/json' };
  if (jwt) { delete h['X-Appwrite-Key']; h['X-Appwrite-JWT'] = jwt; }
  const r = await fetch(url(cfg, path), { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(12000) });
  const text = await r.text(); let data = {}; try { data = text ? JSON.parse(text) : {}; } catch {}
  if (!r.ok) throw Object.assign(new Error(data.message || `Appwrite request failed (${r.status})`), { status: r.status });
  return data;
}
function tablePath(cfg, table) { return `/tablesdb/${encodeURIComponent(cfg.database)}/tables/${encodeURIComponent(table)}`; }
async function listRows(cfg, table, queries = [], limit = 100) {
  const params = new URLSearchParams(); params.set('limit', String(limit));
  for (const q of queries) params.append('queries[]', q);
  const d = await api(cfg, `${tablePath(cfg, table)}/rows?${params.toString()}`);
  return d.rows || [];
}
async function findOne(cfg, table, field, value) { return (await listRows(cfg, table, [queryEqual(field, value)], 1))[0] || null; }
async function getRow(cfg, table, id) { try { return await api(cfg, `${tablePath(cfg, table)}/rows/${encodeURIComponent(id)}`); } catch (e) { if (e.status === 404) return null; throw e; } }
async function createRow(cfg, table, data) { return api(cfg, `${tablePath(cfg, table)}/rows`, 'POST', { rowId: 'unique()', data, permissions: [] }); }
async function patchRow(cfg, table, id, data) { return api(cfg, `${tablePath(cfg, table)}/rows/${encodeURIComponent(id)}`, 'PATCH', { data }); }
async function requireStaff(req, cfg) {
  const jwt = req.headers?.['x-appwrite-jwt'] || req.headers?.['X-Appwrite-JWT'];
  if (!jwt) return { ok: false, status: 401, error: 'Appwrite user session JWT is required' };
  let user;
  try { user = await api(cfg, '/account', 'GET', undefined, jwt); }
  catch { return { ok: false, status: 401, error: 'Invalid or expired user session' }; }
  const staff = await findOne(cfg, TABLES.staff, 'user_id', user.$id);
  if (!staff || staff.status !== 'active' || !['supervisor', 'viewer'].includes(staff.role)) return { ok: false, status: 403, error: 'This account is not an active NURSE 33 staff member' };
  return { ok: true, userId: user.$id, role: staff.role, staff, user };
}
function forbidden(res, headers) { return res.json({ ok: false, error: 'Read-only role: supervisor permission required' }, 403, headers); }
function publicSession(s) { return { id: s.$id, name: s.session_name, status: s.status, startedAt: s.started_at, endedAt: s.ended_at || null, createdBy: s.created_by }; }
function signToken(payload, secret) { const p = Buffer.from(JSON.stringify(payload)).toString('base64url'); const sig = createHmac('sha256', secret).update(p).digest('base64url'); return `${p}.${sig}`; }
function verifyToken(token, secret) {
  if (!token || token.length > 3000) return null;
  const [p, sig, extra] = token.split('.'); if (!p || !sig || extra) return null;
  const expected = createHmac('sha256', secret).update(p).digest(); let actual;
  try { actual = Buffer.from(sig, 'base64url'); } catch { return null; }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try { const x = JSON.parse(Buffer.from(p, 'base64url').toString()); const now = Math.floor(Date.now() / 1000); if (x.v !== 1 || !x.sid || !x.nonce || !Number.isInteger(x.exp) || x.exp < now || x.iat > now + 15 || x.exp - x.iat > 60) return null; return x; } catch { return null; }
}


async function diagnose() {
  const names = ['NURSE33_ENDPOINT','NURSE33_PROJECT_ID','NURSE33_DATABASE_ID','NURSE33_API_KEY','NURSE33_QR_SECRET'];
  const env = Object.fromEntries(names.map(n => [n, Boolean(process.env[n])]));
  const missing = names.filter(n => !env[n]);
  const report = { ok: false, service: 'NURSE33-API', mode: 'read-only-diagnostics', environment: env, databaseConnected: false, tables: [] };
  if (missing.length) { report.error = 'Missing required function environment variables'; report.missing = missing; return report; }
  const cfg = { endpoint: process.env.NURSE33_ENDPOINT.replace(/\/+$/, ''), project: process.env.NURSE33_PROJECT_ID, database: process.env.NURSE33_DATABASE_ID, key: process.env.NURSE33_API_KEY };
  try {
    await api(cfg, `/tablesdb/${encodeURIComponent(cfg.database)}`);
    report.databaseConnected = true;
  } catch (e) {
    report.error = 'Database request failed'; report.databaseStatus = e.status || 0; report.databaseMessage = safeDiagnosticMessage(e.message); return report;
  }
  for (const [name, id] of Object.entries(TABLES)) {
    try {
      await api(cfg, `/tablesdb/${encodeURIComponent(cfg.database)}/tables/${encodeURIComponent(id)}`);
      report.tables.push({ table: name, id, accessible: true, status: 200 });
    } catch (e) {
      report.tables.push({ table: name, id, accessible: false, status: e.status || 0, message: safeDiagnosticMessage(e.message) });
    }
  }
  report.ok = report.databaseConnected && report.tables.every(t => t.accessible);
  return report;
}
function safeDiagnosticMessage(message) {
  return String(message || 'Unknown error').replace(/(x-appwrite-key|authorization|api[_ -]?key|secret)[^,; ]*/ig, '[redacted]').slice(0, 240);
}
