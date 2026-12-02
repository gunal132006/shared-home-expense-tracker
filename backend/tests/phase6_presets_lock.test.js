// ================================================================
// HOMESPLIT PHASE 6 AUTOMATED TEST SUITE
// Covers:
// 1. Top frequent item derivation from expenses + PIN auth (401)
// 2. Settled/locked month state persistence + PIN auth (401)
// 3. Rent vs. shared expense settlement math remaining unchanged
// Runs in isolated MockDB; zero production database mutations.
// ================================================================

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

class Phase6MockDB {
  constructor() {
    this.reset();
  }

  reset() {
    this.settings = {
      monthly_rent: '17380',
    };
    this.members = [
      { id: 1, name: 'Gunal', status: 'active', move_in_date: '2024-01-01', move_out_date: null },
      { id: 2, name: 'Gopi', status: 'active', move_in_date: '2024-01-01', move_out_date: null },
      { id: 3, name: 'Sathish', status: 'active', move_in_date: '2024-01-01', move_out_date: null },
      { id: 4, name: 'Sekar', status: 'active', move_in_date: '2024-01-01', move_out_date: null },
    ];
    this.expenses = [];
    this.nextExpenseId = 1;
  }

  async query(sql, params = []) {
    const s = sql.trim();
    if (s.includes('FROM settings WHERE setting_key')) {
      const key = params[0] || 'monthly_rent';
      if (this.settings[key] !== undefined) {
        return { rows: [{ setting_key: key, setting_value: String(this.settings[key]) }] };
      }
      return { rows: [] };
    }
    if (s.includes("INSERT INTO settings (setting_key, setting_value) VALUES ('settled_months'")) {
      this.settings.settled_months = String(params[0]);
      return { rows: [] };
    }
    if (s.includes("INSERT INTO settings (setting_key, setting_value) VALUES ('monthly_rent'")) {
      this.settings.monthly_rent = String(params[0]);
      return { rows: [] };
    }
    if (s.includes("FROM members WHERE status = 'active'")) {
      return { rows: this.members.filter(m => m.status === 'active') };
    }
    if (s.includes('FROM members ORDER BY')) {
      return { rows: [...this.members] };
    }
    if (s.includes('INSERT INTO expenses')) {
      const [item_name, amount, member_name, member_id, purchase_date, notes, month, year, idempotency_key] = params;
      const exp = {
        id: this.nextExpenseId++,
        item_name,
        amount,
        member_name,
        member_id,
        purchase_date,
        notes,
        month,
        year,
        idempotency_key: idempotency_key || null,
      };
      this.expenses.push(exp);
      return { rows: [{ id: exp.id }] };
    }
    if (s.includes('SELECT id, item_name FROM expenses ORDER BY id DESC')) {
      return { rows: [...this.expenses].sort((a, b) => b.id - a.id) };
    }
    if (s.includes('FROM expenses WHERE month = $1 AND year = $2')) {
      const [month, year] = params;
      return { rows: this.expenses.filter(e => e.month === month && e.year === year) };
    }
    if (s.startsWith('SELECT * FROM expenses')) {
      return { rows: [...this.expenses] };
    }
    return { rows: [] };
  }
}

describe('Phase 6: Frequent Items, Settled Month Lock & Math Preservation', () => {
  const mockDb = new Phase6MockDB();
  const db = require('../db');
  let originalQuery;
  let server;
  let baseUrl;
  let authToken;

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
          } catch {
            resolve({ status: res.statusCode, headers: res.headers, text: data });
          }
        });
      });
      r.on('error', reject);
      if (body !== null) r.write(JSON.stringify(body));
      r.end();
    });
  };

  before(async () => {
    process.env.HOUSEHOLD_PIN = '313337';
    process.env.AUTH_SECRET = 'phase6-presets-lock-secret';
    originalQuery = db.query;
    db.query = (sql, params) => mockDb.query(sql, params);

    const app = require('../server');
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const authRes = await req('POST', '/api/auth/verify', { pin: '313337' });
    authToken = authRes.body.token;
  });

  after(async () => {
    db.query = originalQuery;
    if (server) await new Promise(r => server.close(r));
  });

  it('Derives top 5 frequent items case-insensitively and enforces PIN auth (401)', async () => {
    mockDb.reset();
    const authHeaders = { Authorization: `Bearer ${authToken}` };

    // Unauthenticated request must fail with 401
    const unauth = await req('GET', '/api/expenses/frequent-items');
    assert.strictEqual(unauth.status, 401);

    // Empty state returns []
    const emptyRes = await req('GET', '/api/expenses/frequent-items', null, authHeaders);
    assert.strictEqual(emptyRes.status, 200);
    assert.deepStrictEqual(emptyRes.body.items, []);

    // Seed expenses with varied casing, spacing/punctuation, and frequencies
    const seed = [
      'milk', 'Milk', 'Milk', 'MILK',
      'Peanut butter', 'peanut  butter', 'Peanut-butter',
      'D mart', 'Dmart',
      'Vegetable', 'Vegetable',
      'Egg', 'Egg',
      'Soap', // 6th least frequent -> excluded from top 5
    ];
    for (const item of seed) {
      const r = await req('POST', '/api/expenses', {
        item_name: item,
        amount: 50,
        member_name: 'Gunal',
        purchase_date: '2026-12-02',
        notes: '',
      }, authHeaders);
      assert.strictEqual(r.status, 201);
    }

    const res = await req('GET', '/api/expenses/frequent-items', null, authHeaders);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.items.length, 5);
    assert.strictEqual(res.body.items[0].toLowerCase(), 'milk');
    assert.strictEqual(res.body.items[1].toLowerCase().replace(/[\s-]+/g, ''), 'peanutbutter');
    assert.strictEqual(res.body.items.filter(i => i.toLowerCase().replace(/\s+/g, '') === 'dmart').length, 1);
    assert.ok(!res.body.items.some(i => i.toLowerCase() === 'soap'));
  });

  it('Persists settled/locked months in settings and enforces PIN auth (401)', async () => {
    mockDb.reset();
    const authHeaders = { Authorization: `Bearer ${authToken}` };

    // Unauthenticated GET and PUT must fail with 401
    const unauthGet = await req('GET', '/api/settled-months');
    assert.strictEqual(unauthGet.status, 401);

    const unauthPut = await req('PUT', '/api/settled-months', { month: 11, year: 2026, settled: true });
    assert.strictEqual(unauthPut.status, 401);

    // Lock November 2026
    const lockRes = await req('PUT', '/api/settled-months', { month: 11, year: 2026, settled: true }, authHeaders);
    assert.strictEqual(lockRes.status, 200);
    assert.strictEqual(lockRes.body.success, true);
    assert.deepStrictEqual(lockRes.body.settledMonths, ['2026-11']);

    // Verify GET /api/settled-months and GET /api/settings reflect the locked month
    const listRes = await req('GET', '/api/settled-months', null, authHeaders);
    assert.strictEqual(listRes.status, 200);
    assert.deepStrictEqual(listRes.body.settledMonths, ['2026-11']);

    const settingsRes = await req('GET', '/api/settings', null, authHeaders);
    assert.strictEqual(settingsRes.status, 200);
    assert.deepStrictEqual(settingsRes.body.settled_months, ['2026-11']);

    // Unlock November 2026
    const unlockRes = await req('PUT', '/api/settled-months', { month: 11, year: 2026, settled: false }, authHeaders);
    assert.strictEqual(unlockRes.status, 200);
    assert.deepStrictEqual(unlockRes.body.settledMonths, []);
  });

  it('Preserves rent vs. shared expense settlement math even when month is marked settled', async () => {
    mockDb.reset();
    const authHeaders = { Authorization: `Bearer ${authToken}` };

    await req('PUT', '/api/settled-months', { month: 12, year: 2026, settled: true }, authHeaders);
    await req('POST', '/api/expenses', {
      item_name: 'Groceries',
      amount: 800,
      member_name: 'Gunal',
      purchase_date: '2026-12-02',
      notes: '',
    }, authHeaders);

    const settle = await req('GET', '/api/reports/settlement?month=12&year=2026', null, authHeaders);
    assert.strictEqual(settle.status, 200);
    assert.strictEqual(settle.body.monthlyRent, 17380);
    assert.strictEqual(settle.body.totalSharedExpense, 800);
    assert.strictEqual(settle.body.totalHouseExpense, 18180);
    assert.strictEqual(settle.body.rentPerPerson, 4345);
    assert.strictEqual(settle.body.sharedPerPerson, 200);
    assert.strictEqual(settle.body.suggestions.length, 3);
  });
});
