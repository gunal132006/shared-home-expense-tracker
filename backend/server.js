const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const db = require('./db');
const webpush = require('web-push');
const compression = require('compression');
const {
  createCorsOptions,
  constantTimeCompare,
  signAuthToken,
  verifyAuthToken,
  extractBearerToken,
  requireHouseholdAuth,
  pinLimiter,
} = require('./security');
require('dotenv').config();

// Configure web-push
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:homesplit@example.com',
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
}

const app = express();
const port = process.env.PORT || 5000;

// Render sits behind a single reverse proxy hop; required so express-rate-limit
// reads client IPs from X-Forwarded-For without throwing ERR_ERL_UNEXPECTED_X_FORWARDED_FOR.
app.set('trust proxy', 1);

// Security Middlewares
app.use(helmet());
app.use(compression());
app.use(cors(createCorsOptions()));
app.use((err, req, res, next) => {
  if (err && err.message === 'Origin not allowed by CORS') {
    return res.status(403).json({ error: 'Origin not allowed by CORS' });
  }
  return next(err);
});
app.use(express.json({ limit: '100kb' }));

// Rate Limiting
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 500, // Accommodate all 7 roommates sharing a household Wi-Fi IP
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/health' || req.originalUrl === '/api/health',
});
app.use('/api/', apiLimiter);

// Ensure financial and API responses are never served from stale HTTP caches
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  next();
});

// Health Check Endpoint (Required for Render)
app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Household PIN Auth Endpoints
app.get('/api/auth/status', (req, res) => {
  const pinConfigured = Boolean(process.env.HOUSEHOLD_PIN && process.env.HOUSEHOLD_PIN.trim());
  const token = extractBearerToken(req);
  const verified = pinConfigured && token ? verifyAuthToken(token).valid : false;
  res.json({
    authRequired: pinConfigured,
    authenticated: verified,
  });
});

app.post('/api/auth/verify', pinLimiter, (req, res) => {
  const configuredPin = process.env.HOUSEHOLD_PIN && process.env.HOUSEHOLD_PIN.trim();
  if (!configuredPin) {
    return res.status(503).json({
      error: 'Household PIN is not configured on the server.',
    });
  }

  const { pin } = req.body || {};
  if (!pin || typeof pin !== 'string' || !pin.trim()) {
    return res.status(400).json({ error: 'PIN is required.' });
  }

  if (!constantTimeCompare(pin.trim(), configuredPin)) {
    return res.status(401).json({ error: 'Incorrect Household PIN.' });
  }

  const signed = signAuthToken();
  if (!signed) {
    return res.status(500).json({ error: 'Failed to issue authentication token.' });
  }

  return res.json({
    success: true,
    token: signed.token,
    expiresAt: signed.expiresAt,
  });
});

// Original household members constant for verification and fallback
const ORIGINAL_HOUSEHOLD_MEMBERS = ['Gunal', 'Gopi', 'Sathish', 'Sekar', 'Vishnu', 'Kumar', 'Hemu'];

async function ensureMembersSeeded() {
  try {
    for (const name of ORIGINAL_HOUSEHOLD_MEMBERS) {
      await db.query(`
        INSERT INTO members (name, status, move_in_date)
        SELECT $1, 'active', '2024-01-01'::DATE
        WHERE NOT EXISTS (SELECT 1 FROM members WHERE LOWER(name) = LOWER($1));
      `, [name]);
    }
  } catch (err) {
    console.error('[MEMBERS] ensureMembersSeeded warning:', err.message);
  }
}

// Database Member Helper Functions
async function getAllMembers() {
  try {
    let result = await db.query(
      "SELECT id, name, status, move_in_date, move_out_date, created_at, updated_at FROM members ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, name ASC"
    );
    if (!result.rows || result.rows.length === 0) {
      await ensureMembersSeeded();
      result = await db.query(
        "SELECT id, name, status, move_in_date, move_out_date, created_at, updated_at FROM members ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, name ASC"
      );
    }
    return (result && result.rows && result.rows.length > 0)
      ? result.rows
      : ORIGINAL_HOUSEHOLD_MEMBERS.map((name, idx) => ({
          id: idx + 1,
          name,
          status: 'active',
          move_in_date: '2024-01-01',
          move_out_date: null
        }));
  } catch (error) {
    console.error('Error fetching all members from DB:', error);
    return ORIGINAL_HOUSEHOLD_MEMBERS.map((name, idx) => ({
      id: idx + 1,
      name,
      status: 'active',
      move_in_date: '2024-01-01',
      move_out_date: null
    }));
  }
}

async function getActiveMembers() {
  try {
    let result = await db.query(
      "SELECT id, name, status, move_in_date, move_out_date, created_at, updated_at FROM members WHERE status = 'active' ORDER BY name ASC"
    );
    if (!result.rows || result.rows.length === 0) {
      const all = await getAllMembers();
      const active = all.filter(m => m.status === 'active');
      if (active.length > 0) return active;
    }
    return (result && result.rows && result.rows.length > 0)
      ? result.rows
      : ORIGINAL_HOUSEHOLD_MEMBERS.map((name, idx) => ({
          id: idx + 1,
          name,
          status: 'active',
          move_in_date: '2024-01-01',
          move_out_date: null
        }));
  } catch (error) {
    console.error('Error fetching active members from DB:', error);
    return ORIGINAL_HOUSEHOLD_MEMBERS.map((name, idx) => ({
      id: idx + 1,
      name,
      status: 'active',
      move_in_date: '2024-01-01',
      move_out_date: null
    }));
  }
}

async function getArchivedMembers() {
  try {
    const result = await db.query(
      "SELECT id, name, status, move_in_date, move_out_date, created_at, updated_at FROM members WHERE status = 'archived' ORDER BY move_out_date DESC, name ASC"
    );
    return result.rows || [];
  } catch (error) {
    console.error('Error fetching archived members from DB:', error);
    return [];
  }
}

// Members API Endpoints (Protected)
app.get('/api/members', requireHouseholdAuth, async (req, res) => {
  try {
    const { status, format } = req.query;
    let members;
    if (status === 'active') {
      members = await getActiveMembers();
    } else if (status === 'archived') {
      members = await getArchivedMembers();
    } else {
      members = await getAllMembers();
    }

    if (format === 'names') {
      return res.json(members.map(m => m.name));
    }
    res.json(members);
  } catch (error) {
    console.error('Error fetching members:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.get('/api/members/active', requireHouseholdAuth, async (req, res) => {
  try {
    const { format } = req.query;
    const members = await getActiveMembers();
    if (format === 'names') {
      return res.json(members.map(m => m.name));
    }
    res.json(members);
  } catch (error) {
    console.error('Error fetching active members:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.get('/api/members/archived', requireHouseholdAuth, async (req, res) => {
  try {
    const members = await getArchivedMembers();
    res.json(members);
  } catch (error) {
    console.error('Error fetching archived members:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.post('/api/members', requireHouseholdAuth, async (req, res) => {
  const { name, move_in_date } = req.body;
  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'Member name is required' });
  }
  const cleanName = name.trim();
  if (cleanName.length > 100) {
    return res.status(400).json({ error: 'Member name must be 100 characters or fewer' });
  }

  try {
    // Check for duplicate name (case-insensitive)
    const existing = await db.query(
      "SELECT id, name, status FROM members WHERE LOWER(name) = LOWER($1)",
      [cleanName]
    );

    if (existing.rows.length > 0) {
      const match = existing.rows[0];
      if (match.status === 'active') {
        return res.status(400).json({ error: `An active member named "${cleanName}" already exists.` });
      } else {
        return res.status(400).json({ 
          error: `A former member named "${cleanName}" already exists. You can restore them from Former Members instead of creating a duplicate.` 
        });
      }
    }

    const moveIn = move_in_date ? new Date(move_in_date).toISOString().split('T')[0] : new Date().toISOString().split('T')[0];

    const result = await db.query(
      "INSERT INTO members (name, status, move_in_date) VALUES ($1, 'active', $2) RETURNING id, name, status, move_in_date, move_out_date, created_at, updated_at",
      [cleanName, moveIn]
    );

    res.status(201).json({ success: true, member: result.rows[0] });
  } catch (error) {
    console.error('Error creating member:', error);
    res.status(500).json({ error: 'Failed to create member' });
  }
});

app.put('/api/members/:id', requireHouseholdAuth, async (req, res) => {
  const { id } = req.params;
  const { name, move_in_date, move_out_date, status } = req.body;

  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'Member name is required' });
  }
  const cleanName = name.trim();

  try {
    const existing = await db.query("SELECT * FROM members WHERE id = $1", [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Member not found' });
    }
    const currentMember = existing.rows[0];

    // Check duplicate name on other members
    const dupCheck = await db.query(
      "SELECT id FROM members WHERE LOWER(name) = LOWER($1) AND id != $2",
      [cleanName, id]
    );
    if (dupCheck.rows.length > 0) {
      return res.status(400).json({ error: `Another member named "${cleanName}" already exists.` });
    }

    const newMoveIn = move_in_date !== undefined ? (move_in_date ? new Date(move_in_date).toISOString().split('T')[0] : null) : currentMember.move_in_date;
    const newMoveOut = move_out_date !== undefined ? (move_out_date ? new Date(move_out_date).toISOString().split('T')[0] : null) : currentMember.move_out_date;
    const newStatus = status || currentMember.status;

    // Update in transaction if name changed to synchronize expenses and subscriptions
    if (cleanName !== currentMember.name) {
      await db.query('BEGIN');
      try {
        const updateRes = await db.query(
          "UPDATE members SET name = $1, move_in_date = $2, move_out_date = $3, status = $4, updated_at = NOW() WHERE id = $5 RETURNING id, name, status, move_in_date, move_out_date, created_at, updated_at",
          [cleanName, newMoveIn, newMoveOut, newStatus, id]
        );
        await db.query(
          "UPDATE expenses SET member_name = $1 WHERE member_id = $2 OR member_name = $3",
          [cleanName, id, currentMember.name]
        );
        await db.query(
          "UPDATE push_subscriptions SET member_name = $1 WHERE member_name = $2",
          [cleanName, currentMember.name]
        );
        await db.query('COMMIT');
        return res.json({ success: true, member: updateRes.rows[0] });
      } catch (txErr) {
        await db.query('ROLLBACK');
        throw txErr;
      }
    } else {
      const updateRes = await db.query(
        "UPDATE members SET name = $1, move_in_date = $2, move_out_date = $3, status = $4, updated_at = NOW() WHERE id = $5 RETURNING id, name, status, move_in_date, move_out_date, created_at, updated_at",
        [cleanName, newMoveIn, newMoveOut, newStatus, id]
      );
      return res.json({ success: true, member: updateRes.rows[0] });
    }
  } catch (error) {
    console.error('Error updating member:', error);
    res.status(500).json({ error: 'Failed to update member' });
  }
});

const handleArchiveMember = async (req, res) => {
  const { id } = req.params;
  const { move_out_date } = req.body;

  const memberId = parseInt(id, 10);
  if (isNaN(memberId)) {
    return res.status(400).json({ error: 'Invalid member ID' });
  }

  try {
    const existing = await db.query("SELECT * FROM members WHERE id = $1", [memberId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Member not found' });
    }
    const member = existing.rows[0];

    if (member.status === 'archived') {
      return res.status(400).json({ error: 'Member is already archived' });
    }

    // Ensure at least one active member remains
    const activeCountRes = await db.query(
      "SELECT COUNT(*) FROM members WHERE status = 'active' AND id != $1",
      [memberId]
    );
    if (parseInt(activeCountRes.rows[0].count) < 1) {
      return res.status(400).json({ error: 'Cannot archive the only active household member' });
    }

    let moveOut;
    if (move_out_date) {
      const parsedDate = new Date(move_out_date);
      if (isNaN(parsedDate.getTime())) {
        return res.status(400).json({ error: 'Invalid move_out_date format. Expected YYYY-MM-DD.' });
      }
      moveOut = parsedDate.toISOString().split('T')[0];
    } else {
      moveOut = new Date().toISOString().split('T')[0];
    }

    const result = await db.query(
      "UPDATE members SET status = 'archived', move_out_date = $1, updated_at = NOW() WHERE id = $2 RETURNING id, name, status, move_in_date, move_out_date, created_at, updated_at",
      [moveOut, memberId]
    );

    res.json({ success: true, member: result.rows[0] });
  } catch (error) {
    console.error('Error archiving member:', error);
    res.status(500).json({ error: 'Failed to archive member: ' + error.message });
  }
};

const handleRestoreMember = async (req, res) => {
  const { id } = req.params;
  const memberId = parseInt(id, 10);
  if (isNaN(memberId)) {
    return res.status(400).json({ error: 'Invalid member ID' });
  }

  try {
    const existing = await db.query("SELECT * FROM members WHERE id = $1", [memberId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Member not found' });
    }
    const member = existing.rows[0];

    if (member.status === 'active') {
      return res.status(400).json({ error: 'Member is already active' });
    }

    // Check duplicate active name
    const dupCheck = await db.query(
      "SELECT id FROM members WHERE LOWER(name) = LOWER($1) AND status = 'active' AND id != $2",
      [member.name, memberId]
    );
    if (dupCheck.rows.length > 0) {
      return res.status(400).json({ error: `An active member named "${member.name}" already exists.` });
    }

    const result = await db.query(
      "UPDATE members SET status = 'active', move_out_date = NULL, updated_at = NOW() WHERE id = $1 RETURNING id, name, status, move_in_date, move_out_date, created_at, updated_at",
      [memberId]
    );

    res.json({ success: true, member: result.rows[0] });
  } catch (error) {
    console.error('Error restoring member:', error);
    res.status(500).json({ error: 'Failed to restore member: ' + error.message });
  }
};

// Register both PATCH and POST aliases for member archive and restore
app.patch('/api/members/:id/archive', requireHouseholdAuth, handleArchiveMember);
app.post('/api/members/:id/archive', requireHouseholdAuth, handleArchiveMember);
app.patch('/api/members/:id/restore', requireHouseholdAuth, handleRestoreMember);
app.post('/api/members/:id/restore', requireHouseholdAuth, handleRestoreMember);

// In-memory cache for static monthly_rent setting
let cachedRent = null;

async function getMonthlyRent() {
  if (cachedRent !== null) return cachedRent;
  try {
    const settingsRes = await db.query("SELECT * FROM settings WHERE setting_key = 'monthly_rent'");
    const rent = settingsRes.rows.length > 0 ? parseFloat(settingsRes.rows[0].setting_value) : 17380;
    cachedRent = rent;
    return rent;
  } catch (error) {
    console.error('Error fetching rent setting:', error);
    return 17380;
  }
}

// Settled Months Helper Functions (stored in settings table under 'settled_months')
function formatMonthKey(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

async function getSettledMonths() {
  try {
    const res = await db.query(
      "SELECT setting_key, setting_value FROM settings WHERE setting_key = $1",
      ['settled_months']
    );
    const row = res.rows && res.rows[0];
    if (!row || row.setting_key !== 'settled_months' || !row.setting_value) {
      return [];
    }
    const parsed = JSON.parse(row.setting_value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => typeof item === 'string' && /^\d{4}-\d{2}$/.test(item))
      .sort()
      .reverse();
  } catch (err) {
    console.error('Error fetching settled_months from DB:', err);
    return [];
  }
}

// Settings API
app.get('/api/settings', requireHouseholdAuth, async (req, res) => {
  try {
    const [rent, settledMonths] = await Promise.all([
      getMonthlyRent(),
      getSettledMonths(),
    ]);
    res.json({ monthly_rent: rent, settled_months: settledMonths });
  } catch (error) {
    console.error('Failed to fetch settings:', error);
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

// Settled Months API (Protected)
app.get('/api/settled-months', requireHouseholdAuth, async (req, res) => {
  try {
    const settledMonths = await getSettledMonths();
    res.json({ settledMonths });
  } catch (error) {
    console.error('Failed to fetch settled months:', error);
    res.status(500).json({ error: 'Failed to fetch settled months' });
  }
});

app.put('/api/settled-months', requireHouseholdAuth, async (req, res) => {
  const { month, year, settled } = req.body || {};
  const parsedMonth = parseInt(month, 10);
  const parsedYear = parseInt(year, 10);

  if (
    !Number.isInteger(parsedMonth) ||
    parsedMonth < 1 ||
    parsedMonth > 12 ||
    !Number.isInteger(parsedYear) ||
    parsedYear < 2000 ||
    parsedYear > 2100 ||
    typeof settled !== 'boolean'
  ) {
    return res.status(400).json({ error: 'Valid month (1-12), year (2000-2100), and boolean settled flag are required.' });
  }

  try {
    const key = formatMonthKey(parsedYear, parsedMonth);
    const current = await getSettledMonths();
    const nextSet = new Set(current);
    if (settled) {
      nextSet.add(key);
    } else {
      nextSet.delete(key);
    }
    const updatedList = Array.from(nextSet).sort().reverse();

    await db.query(
      "INSERT INTO settings (setting_key, setting_value) VALUES ('settled_months', $1) ON CONFLICT(setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value",
      [JSON.stringify(updatedList)]
    );

    res.json({ success: true, settledMonths: updatedList });
  } catch (error) {
    console.error('Failed to update settled months:', error);
    res.status(500).json({ error: 'Failed to update settled months' });
  }
});

app.put('/api/settings', requireHouseholdAuth, async (req, res) => {
  const { monthly_rent } = req.body || {};
  const parsedRent = Number(monthly_rent);
  if (monthly_rent === undefined || monthly_rent === null || monthly_rent === '' || !Number.isFinite(parsedRent) || parsedRent < 0 || parsedRent > 10000000) {
    return res.status(400).json({ error: 'Invalid rent amount. Must be a finite number >= 0.' });
  }
  try {
    await db.query(
      "INSERT INTO settings (setting_key, setting_value) VALUES ('monthly_rent', $1) ON CONFLICT(setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value",
      [parsedRent.toString()]
    );
    cachedRent = parsedRent;
    res.json({ success: true, monthly_rent: parsedRent });
  } catch (error) {
    console.error('Failed to update settings:', error);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

// Helper to validate expense payload
async function validateExpensePayload(body) {
  const { item_name, amount, member_name, purchase_date, notes } = body || {};

  if (!item_name || typeof item_name !== 'string' || !item_name.trim()) {
    return { error: 'Item name is required.' };
  }
  const cleanItemName = item_name.trim();
  if (cleanItemName.length > 255) {
    return { error: 'Item name must be 255 characters or fewer.' };
  }

  const parsedAmount = Number(amount);
  if (amount === undefined || amount === null || amount === '' || !Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 10000000) {
    return { error: 'Amount must be a finite number greater than 0.' };
  }

  if (!member_name || typeof member_name !== 'string' || !member_name.trim()) {
    return { error: 'Member name is required.' };
  }
  const cleanMemberName = member_name.trim();
  if (cleanMemberName.length > 100) {
    return { error: 'Member name must be 100 characters or fewer.' };
  }

  if (!purchase_date) {
    return { error: 'Purchase date is required.' };
  }
  const dateObj = new Date(purchase_date);
  if (isNaN(dateObj.getTime())) {
    return { error: 'Invalid purchase date.' };
  }

  const cleanNotes = notes === undefined || notes === null ? '' : String(notes).trim();
  if (cleanNotes.length > 1000) {
    return { error: 'Notes must be 1000 characters or fewer.' };
  }

  // Validate member reference against members table
  const allMembers = await getAllMembers();
  const matchedMember = allMembers.find(m => m.name.toLowerCase() === cleanMemberName.toLowerCase());
  if (!matchedMember) {
    return { error: `Unknown member "${cleanMemberName}".` };
  }

  return {
    cleanItemName,
    parsedAmount: Math.round(parsedAmount * 100) / 100,
    cleanMemberName: matchedMember.name,
    memberId: matchedMember.id || null,
    purchase_date,
    month: dateObj.getMonth() + 1,
    year: dateObj.getFullYear(),
    cleanNotes,
  };
}

// Frequent Items Helper & API (Protected)
function normalizeItemGroupKey(raw) {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s\-_.'’]+/g, '');
}

function deriveFrequentItems(expenses, limit = 5) {
  if (!Array.isArray(expenses) || expenses.length === 0) return [];
  const counts = new Map();
  for (const exp of expenses) {
    const raw = typeof exp?.item_name === 'string' ? exp.item_name.trim().replace(/\s+/g, ' ') : '';
    if (!raw) continue;
    const normalized = normalizeItemGroupKey(raw);
    if (!normalized) continue;
    const existing = counts.get(normalized);
    if (existing) {
      existing.count += 1;
      const expId = Number(exp.id) || 0;
      if (expId >= existing.latestId) {
        existing.latestId = expId;
        existing.label = raw;
      }
    } else {
      counts.set(normalized, {
        label: raw,
        count: 1,
        latestId: Number(exp.id) || 0,
      });
    }
  }
  return Array.from(counts.values())
    .sort((a, b) => b.count - a.count || b.latestId - a.latestId)
    .slice(0, limit)
    .map((entry) => entry.label);
}

app.get('/api/expenses/frequent-items', requireHouseholdAuth, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT id, item_name FROM expenses ORDER BY id DESC LIMIT 500'
    );
    const items = deriveFrequentItems(result.rows || [], 5);
    res.json({ items });
  } catch (error) {
    console.error('Failed to fetch frequent items:', error);
    res.status(500).json({ error: 'Failed to fetch frequent items' });
  }
});

// Expenses API
app.get('/api/expenses', requireHouseholdAuth, async (req, res) => {
  const { month, year, limit, offset } = req.query;

  let parsedMonth = null;
  let parsedYear = null;
  if (month !== undefined || year !== undefined) {
    parsedMonth = parseInt(month, 10);
    parsedYear = parseInt(year, 10);
    if (!Number.isInteger(parsedMonth) || parsedMonth < 1 || parsedMonth > 12 || !Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
      return res.status(400).json({ error: 'Invalid month or year parameter.' });
    }
  }

  let parsedLimit = null;
  if (limit !== undefined && limit !== '') {
    parsedLimit = parseInt(limit, 10);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 500) {
      return res.status(400).json({ error: 'Invalid limit parameter. Must be an integer between 1 and 500.' });
    }
  }

  let parsedOffset = null;
  if (offset !== undefined && offset !== '') {
    parsedOffset = parseInt(offset, 10);
    if (!Number.isInteger(parsedOffset) || parsedOffset < 0) {
      return res.status(400).json({ error: 'Invalid offset parameter. Must be a non-negative integer.' });
    }
  }

  try {
    const params = [];
    let sql = 'SELECT * FROM expenses';

    if (parsedMonth !== null && parsedYear !== null) {
      params.push(parsedMonth, parsedYear);
      sql += ` WHERE month = $1 AND year = $2`;
    }

    sql += ' ORDER BY purchase_date DESC';

    if (parsedLimit !== null) {
      params.push(parsedLimit);
      sql += ` LIMIT $${params.length}`;
    }
    if (parsedOffset !== null) {
      params.push(parsedOffset);
      sql += ` OFFSET $${params.length}`;
    }

    const result = await db.query(sql, params);
    res.json(result.rows);
  } catch (error) {
    console.error('Failed to fetch expenses:', error);
    res.status(500).json({ error: 'Failed to fetch expenses' });
  }
});

app.post('/api/expenses', requireHouseholdAuth, async (req, res) => {
  let cleanIdempotencyKey = null;
  if (req.body && req.body.idempotency_key !== undefined && req.body.idempotency_key !== null) {
    if (typeof req.body.idempotency_key !== 'string') {
      return res.status(400).json({ error: 'Invalid idempotency_key.' });
    }
    const trimmedKey = req.body.idempotency_key.trim();
    if (trimmedKey.length > 128) {
      return res.status(400).json({ error: 'idempotency_key must be 128 characters or fewer.' });
    }
    if (trimmedKey.length > 0) {
      cleanIdempotencyKey = trimmedKey;
    }
  }

  try {
    const validated = await validateExpensePayload(req.body);
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }

    if (cleanIdempotencyKey) {
      const existing = await db.query(
        'SELECT id, item_name, amount, member_name, member_id, purchase_date, notes, month, year FROM expenses WHERE idempotency_key = $1 LIMIT 1',
        [cleanIdempotencyKey]
      );
      if (existing.rows && existing.rows.length > 0) {
        return res.status(200).json({
          success: true,
          id: existing.rows[0].id,
          duplicate: true,
          expense: existing.rows[0],
        });
      }
    }

    const { cleanItemName, parsedAmount, cleanMemberName, memberId, purchase_date, month, year, cleanNotes } = validated;

    const result = await db.query(
      "INSERT INTO expenses (item_name, amount, member_name, member_id, purchase_date, notes, month, year, idempotency_key) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id",
      [cleanItemName, parsedAmount, cleanMemberName, memberId, purchase_date, cleanNotes, month, year, cleanIdempotencyKey]
    );

    // Send push notifications asynchronously
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
      db.query("SELECT subscription FROM push_subscriptions WHERE member_name != $1", [cleanMemberName])
        .then(subs => {
          const payload = JSON.stringify({
            title: 'HomeSplit',
            body: `${cleanMemberName} added ₹${parsedAmount.toLocaleString('en-IN', { maximumFractionDigits: 0 })} for ${cleanItemName}`
          });
          
          const uniqueEndpoints = new Set();
          let attemptCount = 0;

          subs.rows.forEach(row => {
            const sub = typeof row.subscription === 'string' ? JSON.parse(row.subscription) : row.subscription;
            if (!sub || !sub.endpoint) return;

            if (uniqueEndpoints.has(sub.endpoint)) {
              return;
            }
            uniqueEndpoints.add(sub.endpoint);
            attemptCount++;

            webpush.sendNotification(sub, payload).catch(error => {
              if (error.statusCode === 410 || error.statusCode === 404) {
                db.query("DELETE FROM push_subscriptions WHERE subscription->>'endpoint' = $1", [sub.endpoint])
                  .catch(console.error);
              }
            });
          });
          console.log(`[PUSH] Triggered notifications for ${attemptCount} unique devices.`);
        })
        .catch(err => console.error('Error fetching subscriptions:', err));
    }

    res.status(201).json({ success: true, id: result.rows[0].id });
  } catch (error) {
    if (error && error.code === '23505' && cleanIdempotencyKey) {
      try {
        const existing = await db.query(
          'SELECT id, item_name, amount, member_name, member_id, purchase_date, notes, month, year FROM expenses WHERE idempotency_key = $1 LIMIT 1',
          [cleanIdempotencyKey]
        );
        if (existing.rows && existing.rows.length > 0) {
          return res.status(200).json({
            success: true,
            id: existing.rows[0].id,
            duplicate: true,
            expense: existing.rows[0],
          });
        }
      } catch (lookupErr) {
        console.error('Failed idempotency lookup:', lookupErr);
      }
    }
    console.error('Failed to add expense:', error);
    res.status(500).json({ error: 'Failed to add expense' });
  }
});

function normalizeDateKey(val) {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toISOString().slice(0, 10);
}

app.put('/api/expenses/:id', requireHouseholdAuth, async (req, res) => {
  const expenseId = parseInt(req.params.id, 10);
  if (!Number.isInteger(expenseId) || expenseId <= 0) {
    return res.status(400).json({ error: 'Invalid expense ID.' });
  }

  try {
    const validated = await validateExpensePayload(req.body);
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }

    const existingRes = await db.query("SELECT * FROM expenses WHERE id = $1", [expenseId]);
    if (!existingRes.rows || existingRes.rows.length === 0) {
      return res.status(404).json({ error: 'Expense not found.' });
    }
    const before = existingRes.rows[0];

    const { cleanItemName, parsedAmount, cleanMemberName, memberId, purchase_date, month, year, cleanNotes } = validated;

    const result = await db.query(
      "UPDATE expenses SET item_name = $1, amount = $2, member_name = $3, member_id = $4, purchase_date = $5, notes = $6, month = $7, year = $8 WHERE id = $9 RETURNING *",
      [cleanItemName, parsedAmount, cleanMemberName, memberId, purchase_date, cleanNotes, month, year, expenseId]
    );

    if (!result.rows || result.rows.length === 0) {
      return res.status(404).json({ error: 'Expense not found.' });
    }

    const after = result.rows[0];
    const hasChanged =
      String(before.item_name || '') !== String(after.item_name || '') ||
      Math.abs(Number(before.amount) - Number(after.amount)) > 0.001 ||
      String(before.member_name || '') !== String(after.member_name || '') ||
      String(before.member_id ?? '') !== String(after.member_id ?? '') ||
      normalizeDateKey(before.purchase_date) !== normalizeDateKey(after.purchase_date) ||
      String(before.notes || '') !== String(after.notes || '');

    if (hasChanged) {
      try {
        await db.query(
          `INSERT INTO expense_edit_history (
            expense_id, before_item_name, after_item_name,
            before_amount, after_amount,
            before_member_id, after_member_id,
            before_member_name, after_member_name,
            before_purchase_date, after_purchase_date,
            before_notes, after_notes
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            expenseId,
            before.item_name,
            after.item_name,
            Number(before.amount),
            Number(after.amount),
            before.member_id ?? null,
            after.member_id ?? null,
            before.member_name,
            after.member_name,
            before.purchase_date,
            after.purchase_date,
            before.notes || '',
            after.notes || '',
          ]
        );
      } catch (historyErr) {
        console.warn('[EDIT HISTORY] Failed to log edit history:', historyErr.message);
      }
    }

    res.json({ success: true, expense: after });
  } catch (error) {
    console.error('Failed to update expense:', error);
    res.status(500).json({ error: 'Failed to update expense' });
  }
});

app.get('/api/expenses/:id/history', requireHouseholdAuth, async (req, res) => {
  const expenseId = parseInt(req.params.id, 10);
  if (!Number.isInteger(expenseId) || expenseId <= 0) {
    return res.status(400).json({ error: 'Invalid expense ID.' });
  }

  try {
    const result = await db.query(
      `SELECT id, expense_id, before_item_name, after_item_name,
              before_amount, after_amount,
              before_member_id, after_member_id,
              before_member_name, after_member_name,
              before_purchase_date, after_purchase_date,
              before_notes, after_notes, edited_at
       FROM expense_edit_history
       WHERE expense_id = $1
       ORDER BY edited_at DESC, id DESC`,
      [expenseId]
    );
    res.json(result.rows || []);
  } catch (error) {
    console.error('Failed to fetch expense edit history:', error);
    res.status(500).json({ error: 'Failed to fetch expense edit history' });
  }
});

app.delete('/api/expenses/:id', requireHouseholdAuth, async (req, res) => {
  const expenseId = parseInt(req.params.id, 10);
  if (!Number.isInteger(expenseId) || expenseId <= 0) {
    return res.status(400).json({ error: 'Invalid expense ID.' });
  }

  try {
    const result = await db.query("DELETE FROM expenses WHERE id = $1 RETURNING id", [expenseId]);
    if (!result.rows || result.rows.length === 0) {
      return res.status(404).json({ error: 'Expense not found.' });
    }
    res.json({ success: true });
  } catch (error) {
    console.error('Failed to delete expense:', error);
    res.status(500).json({ error: 'Failed to delete expense' });
  }
});

// Settlement API
app.get('/api/reports/settlement', requireHouseholdAuth, async (req, res) => {
  const { month, year } = req.query;
  const targetMonth = month ? parseInt(month, 10) : (new Date().getMonth() + 1);
  const targetYear = year ? parseInt(year, 10) : new Date().getFullYear();

  if (!Number.isInteger(targetMonth) || targetMonth < 1 || targetMonth > 12 || !Number.isInteger(targetYear) || targetYear < 2000 || targetYear > 2100) {
    return res.status(400).json({ error: 'Invalid month or year parameter.' });
  }

  try {
    // Fetch rent, expenses, and all members in parallel (derive activeMembers in memory to avoid duplicate DB query)
    const [rent, expensesRes, allMembers] = await Promise.all([
      getMonthlyRent(),
      db.query(
        "SELECT * FROM expenses WHERE month = $1 AND year = $2",
        [targetMonth, targetYear]
      ),
      getAllMembers(),
    ]);
    const activeMembers = allMembers.filter(m => m.status === 'active');
    const expenses = expensesRes.rows;

    const now = new Date();
    const isCurrentOrFuture = (targetYear > now.getFullYear()) || (targetYear === now.getFullYear() && targetMonth >= (now.getMonth() + 1));

    const monthStart = new Date(Date.UTC(targetYear, targetMonth - 1, 1));
    const monthEnd = new Date(Date.UTC(targetYear, targetMonth, 0, 23, 59, 59, 999));

    // Determine participating members roster for this month
    let roster;
    if (isCurrentOrFuture) {
      // Current household calculations: use the active household roster
      roster = activeMembers.map(m => m.name);
    } else {
      // Historical reports: include members active during that month
      roster = allMembers.filter(m => {
        const movedIn = m.move_in_date ? new Date(m.move_in_date) <= monthEnd : true;
        const movedOut = m.move_out_date ? new Date(m.move_out_date) >= monthStart : true;
        return movedIn && movedOut;
      }).map(m => m.name);
    }

    // Always ensure any member who recorded expenses in this month is accounted for
    expenses.forEach(exp => {
      if (!roster.includes(exp.member_name)) {
        roster.push(exp.member_name);
      }
    });

    if (roster.length === 0) {
      roster = activeMembers.length > 0 ? activeMembers.map(m => m.name) : ['House'];
    }

    let totalSharedExpense = 0;
    const memberSpending = {};
    roster.forEach(m => memberSpending[m] = 0);

    expenses.forEach(exp => {
      const amt = parseFloat(exp.amount);
      totalSharedExpense += amt;
      memberSpending[exp.member_name] = (memberSpending[exp.member_name] || 0) + amt;
    });

    // Separate Monthly Rent from Shared Expenses:
    // - Monthly Rent has no single recorded payer, so each active member owes rentPerPerson.
    // - Shared Expenses have actual payers, so sharedBalance = spent - sharedPerPerson sums to 0.
    const shareCount = isCurrentOrFuture ? Math.max(1, activeMembers.length) : Math.max(1, roster.length);
    const rentPerPerson = rent / shareCount;
    const sharedPerPerson = totalSharedExpense / shareCount;
    const totalHouseExpense = totalSharedExpense + rent;
    const perPersonShare = sharedPerPerson + rentPerPerson;

    const balances = roster.map(member => {
      const spent = memberSpending[member] || 0;
      const isActiveInSplit = isCurrentOrFuture ? activeMembers.some(m => m.name === member) : true;
      const sharedShare = isActiveInSplit ? sharedPerPerson : 0;
      const rentShare = isActiveInSplit ? rentPerPerson : 0;
      const share = sharedShare + rentShare;
      const sharedBalance = spent - sharedShare;
      const totalObligation = spent - share;

      return {
        member,
        spent,
        sharedShare,
        rentShare,
        share,
        sharedBalance,
        totalObligation,
        balance: sharedBalance,
        status: sharedBalance > 0.01 ? 'Receive' : (sharedBalance < -0.01 ? 'Pay' : 'Settled')
      };
    });

    // Generate peer-to-peer settlement suggestions strictly from shared expenses (zero-sum)
    let debtors = balances
      .filter(b => b.sharedBalance < -0.01)
      .map(b => ({ name: b.member, amount: Math.abs(b.sharedBalance) }));
    let creditors = balances
      .filter(b => b.sharedBalance > 0.01)
      .map(b => ({ name: b.member, amount: b.sharedBalance }));
    
    // Sort descending to settle largest debts first (minimizes transaction count)
    debtors.sort((a, b) => b.amount - a.amount);
    creditors.sort((a, b) => b.amount - a.amount);

    const suggestions = [];
    let i = 0, j = 0;

    while (i < debtors.length && j < creditors.length) {
      let debtor = debtors[i];
      let creditor = creditors[j];
      
      let amount = Math.min(debtor.amount, creditor.amount);
      
      suggestions.push({
        from: debtor.name,
        to: creditor.name,
        amount: Math.round(amount * 100) / 100
      });

      debtor.amount -= amount;
      creditor.amount -= amount;

      if (debtor.amount < 0.01) i++;
      if (creditor.amount < 0.01) j++;
    }

    res.json({
      totalSharedExpense,
      monthlyRent: rent,
      totalHouseExpense,
      perPersonShare,
      rentPerPerson,
      sharedPerPerson,
      shareCount,
      balances,
      suggestions
    });
  } catch (error) {
    console.error('Failed to generate settlement:', error);
    res.status(500).json({ error: 'Failed to generate settlement' });
  }
});

// Member Dashboard Stats API
app.get('/api/reports/dashboard/:memberId', requireHouseholdAuth, async (req, res) => {
  const memberId = req.params.memberId;
  const { month, year } = req.query;
  const targetMonth = month ? parseInt(month, 10) : (new Date().getMonth() + 1);
  const targetYear = year ? parseInt(year, 10) : new Date().getFullYear();

  if (!Number.isInteger(targetMonth) || targetMonth < 1 || targetMonth > 12 || !Number.isInteger(targetYear) || targetYear < 2000 || targetYear > 2100) {
    return res.status(400).json({ error: 'Invalid month or year parameter.' });
  }
  
  try {
    const [rent, expensesRes, allMembers] = await Promise.all([
      getMonthlyRent(),
      db.query(
        "SELECT * FROM expenses WHERE month = $1 AND year = $2 ORDER BY purchase_date DESC",
        [targetMonth, targetYear]
      ),
      getAllMembers(),
    ]);
    const activeMembers = allMembers.filter(m => m.status === 'active');
    const expenses = expensesRes.rows;

    const now = new Date();
    const isCurrentOrFuture = (targetYear > now.getFullYear()) || (targetYear === now.getFullYear() && targetMonth >= (now.getMonth() + 1));

    const monthStart = new Date(Date.UTC(targetYear, targetMonth - 1, 1));
    const monthEnd = new Date(Date.UTC(targetYear, targetMonth, 0, 23, 59, 59, 999));

    let roster;
    if (isCurrentOrFuture) {
      roster = activeMembers.map(m => m.name);
    } else {
      roster = allMembers.filter(m => {
        const movedIn = m.move_in_date ? new Date(m.move_in_date) <= monthEnd : true;
        const movedOut = m.move_out_date ? new Date(m.move_out_date) >= monthStart : true;
        return movedIn && movedOut;
      }).map(m => m.name);
    }

    expenses.forEach(exp => {
      if (!roster.includes(exp.member_name)) {
        roster.push(exp.member_name);
      }
    });

    if (roster.length === 0) {
      roster = activeMembers.length > 0 ? activeMembers.map(m => m.name) : ['House'];
    }

    let totalSharedExpense = 0;
    let memberTotalSpent = 0;
    const memberSpending = {};
    roster.forEach(m => memberSpending[m] = 0);

    expenses.forEach(exp => {
      const amt = parseFloat(exp.amount);
      totalSharedExpense += amt;
      memberSpending[exp.member_name] = (memberSpending[exp.member_name] || 0) + amt;
      if (exp.member_name === memberId) {
        memberTotalSpent += amt;
      }
    });

    const shareCount = isCurrentOrFuture ? Math.max(1, activeMembers.length) : Math.max(1, roster.length);
    const rentPerPerson = rent / shareCount;
    const sharedPerPerson = totalSharedExpense / shareCount;
    const totalHouseExpense = totalSharedExpense + rent;
    const perPersonShare = sharedPerPerson + rentPerPerson;

    const isMemberInSplit = isCurrentOrFuture ? activeMembers.some(m => m.name === memberId) : roster.includes(memberId);
    const memberSharedShare = isMemberInSplit ? sharedPerPerson : 0;
    const memberRentShare = isMemberInSplit ? rentPerPerson : 0;
    const memberSharedBalance = memberTotalSpent - memberSharedShare;
    const memberTotalObligation = memberTotalSpent - (memberSharedShare + memberRentShare);
    
    // Percentage contribution
    const contributionPercentage = totalSharedExpense > 0 
      ? Math.round((memberTotalSpent / totalSharedExpense) * 100) 
      : 0;

    res.json({
      totalSharedExpense,
      monthlyRent: rent,
      totalHouseExpense,
      perPersonShare,
      rentPerPerson,
      sharedPerPerson,
      shareCount,
      memberTotalSpent,
      memberSharedShare,
      memberRentShare,
      memberSharedBalance,
      memberTotalObligation,
      memberBalance: memberSharedBalance,
      contributionPercentage,
      recentExpenses: expenses.slice(0, 10),
      memberSpending: Object.keys(memberSpending).map(name => ({
        name,
        amount: memberSpending[name]
      }))
    });

  } catch (error) {
    console.error('Failed to get member dashboard stats:', error);
    res.status(500).json({ error: 'Failed to get dashboard stats' });
  }
});

// Monthly Analytics API
app.get('/api/reports/monthly-analytics', requireHouseholdAuth, async (req, res) => {
  const { month, year, member, category } = req.query;
  const targetMonth = month ? parseInt(month) : (new Date().getMonth() + 1);
  const targetYear = year ? parseInt(year) : new Date().getFullYear();
  
  try {
    let query = "SELECT * FROM expenses WHERE month = $1 AND year = $2";
    let params = [targetMonth, targetYear];
    let paramIndex = 3;

    if (member) {
      query += ` AND member_name = $${paramIndex}`;
      params.push(member);
      paramIndex++;
    }
    
    // If category filtering is added in the future, it would be appended here.
    query += " ORDER BY purchase_date ASC"; // Ascending for easier trend charting on frontend
    
    const result = await db.query(query, params);
    const expenses = result.rows;
    
    const totalAmount = expenses.reduce((sum, exp) => sum + parseFloat(exp.amount), 0);
    
    res.json({
      month: targetMonth,
      year: targetYear,
      totalAmount,
      count: expenses.length,
      expenses
    });

  } catch (error) {
    console.error('Failed to get monthly analytics:', error);
    res.status(500).json({ error: 'Failed to get monthly analytics' });
  }
});

// Push Notifications API
app.get('/api/notifications/vapidPublicKey', (req, res) => {
  res.json({ publicKey: process.env.VAPID_PUBLIC_KEY || null });
});

app.post('/api/notifications/subscribe', requireHouseholdAuth, async (req, res) => {
  const { member_name, memberName, subscription } = req.body || {};
  const resolvedMemberName = typeof member_name === 'string' && member_name.trim()
    ? member_name.trim()
    : (typeof memberName === 'string' && memberName.trim() ? memberName.trim() : '');

  if (!resolvedMemberName || !subscription || typeof subscription !== 'object') {
    return res.status(400).json({ error: 'Missing member_name or subscription' });
  }
  if (resolvedMemberName.length > 100) {
    return res.status(400).json({ error: 'Invalid member_name length' });
  }

  const endpoint = subscription.endpoint;
  if (!endpoint || typeof endpoint !== 'string') {
    return res.status(400).json({ error: 'Invalid subscription endpoint' });
  }
  try {
    const endpointUrl = new URL(endpoint);
    if (endpointUrl.protocol !== 'https:') {
      return res.status(400).json({ error: 'Subscription endpoint must use HTTPS' });
    }
  } catch (_e) {
    return res.status(400).json({ error: 'Malformed subscription endpoint URL' });
  }

  if (!subscription.keys || typeof subscription.keys.p256dh !== 'string' || typeof subscription.keys.auth !== 'string') {
    return res.status(400).json({ error: 'Invalid subscription keys' });
  }

  try {
    // Delete any existing subscription with the same endpoint to ensure uniqueness
    await db.query(
      "DELETE FROM push_subscriptions WHERE subscription->>'endpoint' = $1",
      [endpoint]
    );

    await db.query(
      "INSERT INTO push_subscriptions (member_name, subscription) VALUES ($1, $2)",
      [resolvedMemberName, subscription]
    );
    
    res.status(201).json({ success: true });
  } catch (error) {
    console.error('Failed to save subscription:', error);
    res.status(500).json({ error: 'Failed to save subscription' });
  }
});

app.post('/api/notifications/unsubscribe', requireHouseholdAuth, async (req, res) => {
  const { member_name, memberName, endpoint } = req.body || {};
  const resolvedMemberName = typeof member_name === 'string' && member_name.trim()
    ? member_name.trim()
    : (typeof memberName === 'string' && memberName.trim() ? memberName.trim() : '');

  if (!resolvedMemberName || !endpoint || typeof endpoint !== 'string') {
    return res.status(400).json({ error: 'Missing member_name or endpoint' });
  }

  try {
    await db.query(
      "DELETE FROM push_subscriptions WHERE member_name = $1 AND subscription->>'endpoint' = $2",
      [resolvedMemberName, endpoint]
    );
    res.json({ success: true });
  } catch (error) {
    console.error('Failed to unsubscribe:', error);
    res.status(500).json({ error: 'Failed to unsubscribe' });
  }
});

if (require.main === module) {
  app.listen(port, () => {
    console.log(`Production Backend running on port ${port}`);
  });
}

module.exports = app;
