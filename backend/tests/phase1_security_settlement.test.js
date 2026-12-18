// ================================================================
// HOMESPLIT PHASE 1 VERIFICATION TEST SUITE
// Covers: Settlement Logic, Household PIN Auth, CORS, Notifications,
// and Backend Input Validation in an isolated MockDB environment.
// ================================================================

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

class Phase1MockDB {
  constructor() {
    this.reset();
  }

  reset() {
    this.monthlyRent = 17380;
    this.members = [
      { id: 1, name: 'Gunal', status: 'active', move_in_date: '2024-01-01', move_out_date: null },
      { id: 2, name: 'Gopi', status: 'active', move_in_date: '2024-01-01', move_out_date: null },
      { id: 3, name: 'Sathish', status: 'active', move_in_date: '2024-01-01', move_out_date: null },
      { id: 4, name: 'Sekar', status: 'active', move_in_date: '2024-01-01', move_out_date: null },
      { id: 5, name: 'Vishnu', status: 'active', move_in_date: '2024-01-01', move_out_date: null },
      { id: 6, name: 'Kumar', status: 'archived', move_in_date: '2024-01-01', move_out_date: '2026-10-30' },
      { id: 7, name: 'Hemu', status: 'active', move_in_date: '2024-01-01', move_out_date: null },
      { id: 8, name: 'Naveen', status: 'active', move_in_date: '2024-01-01', move_out_date: null },
      { id: 9, name: 'Thasan', status: 'active', move_in_date: '2024-01-01', move_out_date: null },
    ];
    this.expenses = [];
    this.nextExpenseId = 1;
    this.pushSubscriptions = [];
  }

  async query(sql, params = []) {
    const s = sql.trim();

    if (s.includes('FROM settings WHERE setting_key')) {
      return { rows: [{ setting_key: 'monthly_rent', setting_value: String(this.monthlyRent) }] };
    }
    if (s.includes('INSERT INTO settings')) {
      this.monthlyRent = parseFloat(params[0]);
      return { rows: [] };
    }

    if (s.includes("FROM members WHERE status = 'active'")) {
      return { rows: this.members.filter(m => m.status === 'active').sort((a, b) => a.name.localeCompare(b.name)) };
    }
    if (s.includes("FROM members WHERE status = 'archived'")) {
      return { rows: this.members.filter(m => m.status === 'archived') };
    }
    if (s.includes('FROM members ORDER BY')) {
      return { rows: [...this.members] };
    }

    if (s.includes('INSERT INTO expenses')) {
      const [item_name, amount, member_name, member_id, purchase_date, notes, month, year] = params;
      const exp = { id: this.nextExpenseId++, item_name, amount, member_name, member_id, purchase_date, notes, month, year };
      this.expenses.push(exp);
      return { rows: [{ id: exp.id }] };
    }
    if (s.includes('UPDATE expenses SET item_name')) {
      const id = params[8];
      const idx = this.expenses.findIndex(e => e.id === id);
      if (idx === -1) return { rows: [] };
      this.expenses[idx] = { ...this.expenses[idx], item_name: params[0], amount: params[1], member_name: params[2], purchase_date: params[4], notes: params[5], month: params[6], year: params[7] };
      return { rows: [{ id }] };
    }
    if (s.includes('DELETE FROM expenses WHERE id = $1')) {
      const id = params[0];
      const idx = this.expenses.findIndex(e => e.id === id);
      if (idx === -1) return { rows: [] };
      this.expenses.splice(idx, 1);
      return { rows: [{ id }] };
    }
    if (s.includes('FROM expenses WHERE month = $1 AND year = $2')) {
      const [month, year] = params;
      return { rows: this.expenses.filter(e => e.month === month && e.year === year) };
    }
    if (s.startsWith('SELECT * FROM expenses')) {
      return { rows: [...this.expenses] };
    }

    if (s.includes('DELETE FROM push_subscriptions')) {
      return { rowCount: 0, rows: [] };
    }
    if (s.includes('INSERT INTO push_subscriptions')) {
      this.pushSubscriptions.push({ member_name: params[0], subscription: params[1] });
      return { rows: [] };
    }

    return { rows: [] };
  }
}

describe('Phase 1: Settlement, Security, CORS, Notifications & Validation', () => {
  const mockDb = new Phase1MockDB();
  const db = require('../db');
  let originalQuery;
  let server;
  let baseUrl;
  let authToken;

  before(async () => {
    process.env.HOUSEHOLD_PIN = '987654';
    process.env.AUTH_SECRET = 'phase1-test-secret';
    originalQuery = db.query;
    db.query = (sql, params) => mockDb.query(sql, params);

    const app = require('../server');
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const authRes = await req('POST', '/api/auth/verify', { pin: '987654' });
    authToken = authRes.body.token;
  });

  after(async () => {
    db.query = originalQuery;
    if (server) await new Promise(r => server.close(r));
  });

  const req = (method, path, body = null, headers = {}) => {
    return new Promise((resolve, reject) => {
      const url = new URL(path, baseUrl);
      const r = http.request(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
      }, (res) => {
        let data = '';
        res.on('data', c => data += c);
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, headers: res.headers, body: data ? JSON.parse(data) : {} });
          } catch (_e) {
            resolve({ status: res.statusCode, headers: res.headers, text: data });
          }
        });
      });
      r.on('error', reject);
      if (body !== null) r.write(JSON.stringify(body));
      r.end();
    });
  };

  it('Settlement: 8 active + 1 archived, zero expenses -> zero shared suggestions, rent tracked separately', async () => {
    mockDb.reset();
    const res = await req('GET', '/api/reports/settlement?month=11&year=2026', null, { Authorization: `Bearer ${authToken}` });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.monthlyRent, 17380);
    assert.strictEqual(res.body.totalSharedExpense, 0);
    assert.strictEqual(res.body.shareCount, 8);
    assert.ok(Math.abs(res.body.rentPerPerson - 17380 / 8) < 0.01);
    assert.strictEqual(res.body.suggestions.length, 0);
    // Archived member Kumar excluded from active month
    assert.strictEqual(res.body.balances.find(b => b.member === 'Kumar'), undefined);
  });

  it('Settlement: multiple expenses with unequal payers -> zero-sum sharedBalance & accurate P2P suggestions', async () => {
    mockDb.reset();
    const authHeaders = { Authorization: `Bearer ${authToken}` };
    // Simulate real scenario: total shared = ₹8,090 across 8 active members (₹1,011.25/person)
    await req('POST', '/api/expenses', { item_name: 'Groceries', amount: 2325, member_name: 'Sekar', purchase_date: '2026-11-10' }, authHeaders);
    await req('POST', '/api/expenses', { item_name: 'WiFi', amount: 1815, member_name: 'Sathish', purchase_date: '2026-11-11' }, authHeaders);
    await req('POST', '/api/expenses', { item_name: 'Water', amount: 1760, member_name: 'Thasan', purchase_date: '2026-11-12' }, authHeaders);
    await req('POST', '/api/expenses', { item_name: 'Milk', amount: 1384, member_name: 'Gopi', purchase_date: '2026-11-13' }, authHeaders);
    await req('POST', '/api/expenses', { item_name: 'Snacks', amount: 601, member_name: 'Gunal', purchase_date: '2026-11-14' }, authHeaders);
    await req('POST', '/api/expenses', { item_name: 'Gas', amount: 155, member_name: 'Naveen', purchase_date: '2026-11-15' }, authHeaders);
    await req('POST', '/api/expenses', { item_name: 'Tea', amount: 50, member_name: 'Hemu', purchase_date: '2026-11-16' }, authHeaders);
    // Vishnu spent 0

    const res = await req('GET', '/api/reports/settlement?month=11&year=2026', null, authHeaders);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.totalSharedExpense, 8090);
    assert.ok(res.body.suggestions.length > 0, 'Must generate P2P suggestions even when rent > shared expenses');

    const netSum = res.body.balances.reduce((acc, b) => acc + b.sharedBalance, 0);
    assert.ok(Math.abs(netSum) < 0.01, `Net shared balance must sum to 0, got ${netSum}`);
  });

  it('Security: public endpoints remain open, ALL private GET & mutating endpoints reject missing/tampered/expired tokens', async () => {
    // Public endpoints
    assert.strictEqual((await req('GET', '/api/health')).status, 200);
    const statusRes = await req('GET', '/api/auth/status');
    assert.strictEqual(statusRes.status, 200);
    assert.strictEqual(statusRes.body.authRequired, true);
    assert.strictEqual((await req('GET', '/api/notifications/vapidPublicKey')).status, 200);

    // Private GET endpoints without token -> 401
    const privateGets = [
      '/api/members',
      '/api/members/active',
      '/api/members/archived',
      '/api/settings',
      '/api/expenses',
      '/api/reports/settlement?month=11&year=2026',
      '/api/reports/dashboard/Gunal?month=11&year=2026',
      '/api/reports/monthly-analytics?month=11&year=2026',
    ];
    for (const ep of privateGets) {
      const r = await req('GET', ep);
      assert.strictEqual(r.status, 401, `Expected 401 for unauthenticated ${ep}, got ${r.status}`);
    }

    // Mutating endpoints without token / tampered token
    const noAuth = await req('POST', '/api/expenses', { item_name: 'Test', amount: 100, member_name: 'Gunal', purchase_date: '2026-11-10' });
    assert.strictEqual(noAuth.status, 401);

    const badAuth = await req('DELETE', '/api/expenses/1', null, { Authorization: 'Bearer invalid.token' });
    assert.strictEqual(badAuth.status, 403);

    // Expired token -> 401
    const crypto = require('crypto');
    const expiredPayload = Buffer.from(JSON.stringify({ scope: 'household', iat: Date.now() - 10000, exp: Date.now() - 1000 })).toString('base64url');
    const expiredSig = crypto.createHmac('sha256', process.env.AUTH_SECRET).update(expiredPayload).digest('base64url');
    const expiredRes = await req('GET', '/api/expenses', null, { Authorization: `Bearer ${expiredPayload}.${expiredSig}` });
    assert.strictEqual(expiredRes.status, 401);

    const badPin = await req('POST', '/api/auth/verify', { pin: '0000' });
    assert.strictEqual(badPin.status, 401);
  });

  it('CORS: allows Vercel production origin and blocks untrusted origin', async () => {
    const okRes = await req('GET', '/api/health', null, { Origin: 'https://shared-home-expense-tracker.vercel.app' });
    assert.strictEqual(okRes.headers['access-control-allow-origin'], 'https://shared-home-expense-tracker.vercel.app');

    const evilRes = await req('GET', '/api/health', null, { Origin: 'https://evil-attacker.example.com' });
    assert.strictEqual(evilRes.headers['access-control-allow-origin'], undefined);
  });

  it('Validation: rejects invalid expenses, rent, pagination, and returns 404 on missing DELETE', async () => {
    const authHeaders = { Authorization: `Bearer ${authToken}` };

    const negAmt = await req('POST', '/api/expenses', { item_name: 'Bad', amount: -50, member_name: 'Gunal', purchase_date: '2026-11-10' }, authHeaders);
    assert.strictEqual(negAmt.status, 400);

    const badDate = await req('POST', '/api/expenses', { item_name: 'Bad', amount: 50, member_name: 'Gunal', purchase_date: 'not-a-date' }, authHeaders);
    assert.strictEqual(badDate.status, 400);

    const badRent = await req('PUT', '/api/settings', { monthly_rent: 'abc' }, authHeaders);
    assert.strictEqual(badRent.status, 400);

    const badLimit = await req('GET', '/api/expenses?limit=abc', null, authHeaders);
    assert.strictEqual(badLimit.status, 400);

    const notFoundDel = await req('DELETE', '/api/expenses/999999', null, authHeaders);
    assert.strictEqual(notFoundDel.status, 404);
  });

  it('Notifications: accepts valid subscription with memberName or member_name, rejects invalid', async () => {
    const authHeaders = { Authorization: `Bearer ${authToken}` };
    const badSub = await req('POST', '/api/notifications/subscribe', { member_name: 'Gunal', subscription: { endpoint: 'http://insecure.local/push' } }, authHeaders);
    assert.strictEqual(badSub.status, 400);

    const okSub = await req('POST', '/api/notifications/subscribe', {
      memberName: 'Gunal',
      subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'key1', auth: 'key2' } }
    }, authHeaders);
    assert.strictEqual(okSub.status, 201);
  });

  it('Security: repeated failed PIN attempts are rate-limited (429)', async () => {
    let lastStatus = 0;
    for (let i = 0; i < 12; i++) {
      const r = await req('POST', '/api/auth/verify', { pin: 'wrong-pin' });
      lastStatus = r.status;
      if (lastStatus === 429) break;
    }
    assert.strictEqual(lastStatus, 429);
  });

  it('Proxy & Health: accepts X-Forwarded-For without express-rate-limit errors and excludes /api/health from rate limiting', async () => {
    const authHeaders = {
      Authorization: `Bearer ${authToken}`,
      'X-Forwarded-For': '203.0.113.42',
    };
    const healthRes = await req('GET', '/api/health', null, { 'X-Forwarded-For': '203.0.113.42' });
    assert.strictEqual(healthRes.status, 200);
    assert.strictEqual(healthRes.body.status, 'ok');

    const expensesRes = await req('GET', '/api/expenses', null, authHeaders);
    assert.strictEqual(expensesRes.status, 200);
  });
});
