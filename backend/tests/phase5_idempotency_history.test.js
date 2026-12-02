// ================================================================
// HOMESPLIT PHASE 5 AUTOMATED TEST SUITE
// Covers:
// 1. Duplicate POST /api/expenses with identical idempotency_key
// 2. PUT /api/expenses/:id logging edit history & GET /api/expenses/:id/history auth
// 3. Settlement & dashboard math preserving rent vs. shared expense separation
// Runs in isolated MockDB; zero production database mutations.
// ================================================================

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

class Phase5MockDB {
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
    ];
    this.expenses = [];
    this.editHistory = [];
    this.nextExpenseId = 1;
    this.nextHistoryId = 1;
  }

  async query(sql, params = []) {
    const s = sql.trim();
    if (s.includes('FROM settings WHERE setting_key')) {
      return { rows: [{ setting_key: 'monthly_rent', setting_value: String(this.monthlyRent) }] };
    }
    if (s.includes("FROM members WHERE status = 'active'")) {
      return { rows: this.members.filter(m => m.status === 'active') };
    }
    if (s.includes('FROM members ORDER BY')) {
      return { rows: [...this.members] };
    }
    if (s.includes('FROM expenses WHERE idempotency_key = $1')) {
      const key = params[0];
      const found = this.expenses.find(e => e.idempotency_key === key);
      return { rows: found ? [found] : [] };
    }
    if (s.includes('INSERT INTO expenses')) {
      const [item_name, amount, member_name, member_id, purchase_date, notes, month, year, idempotency_key] = params;
      if (idempotency_key && this.expenses.some(e => e.idempotency_key === idempotency_key)) {
        const err = new Error('duplicate key value violates unique constraint');
        err.code = '23505';
        throw err;
      }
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
    if (s.includes('SELECT * FROM expenses WHERE id = $1')) {
      const id = params[0];
      const found = this.expenses.find(e => String(e.id) === String(id));
      return { rows: found ? [found] : [] };
    }
    if (s.includes('UPDATE expenses SET item_name')) {
      const id = params[8];
      const idx = this.expenses.findIndex(e => String(e.id) === String(id));
      if (idx === -1) return { rows: [] };
      this.expenses[idx] = {
        ...this.expenses[idx],
        item_name: params[0],
        amount: params[1],
        member_name: params[2],
        member_id: params[3],
        purchase_date: params[4],
        notes: params[5],
        month: params[6],
        year: params[7],
      };
      return { rows: [this.expenses[idx]] };
    }
    if (s.includes('INSERT INTO expense_edit_history')) {
      const entry = {
        id: this.nextHistoryId++,
        expense_id: params[0],
        before_item_name: params[1],
        after_item_name: params[2],
        before_amount: params[3],
        after_amount: params[4],
        before_member_id: params[5],
        after_member_id: params[6],
        before_member_name: params[7],
        after_member_name: params[8],
        before_purchase_date: params[9],
        after_purchase_date: params[10],
        before_notes: params[11],
        after_notes: params[12],
        edited_at: new Date().toISOString(),
      };
      this.editHistory.push(entry);
      return { rows: [{ id: entry.id }] };
    }
    if (s.includes('FROM expense_edit_history')) {
      const expenseId = params[0];
      const rows = this.editHistory
        .filter(h => String(h.expense_id) === String(expenseId))
        .sort((a, b) => b.id - a.id);
      return { rows };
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

describe('Phase 5: Idempotency, Edit History & Math Preservation', () => {
  const mockDb = new Phase5MockDB();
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
    process.env.AUTH_SECRET = 'phase5-idempotency-history-secret';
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

  it('Duplicate POST /api/expenses with identical idempotency_key prevents duplicate inserts', async () => {
    mockDb.reset();
    const authHeaders = { Authorization: `Bearer ${authToken}` };
    const key = '550e8400-e29b-41d4-a716-446655440000';

    const first = await req('POST', '/api/expenses', {
      item_name: 'Internet Bill',
      amount: 1200,
      member_name: 'Gunal',
      purchase_date: '2026-12-02',
      notes: 'Fiber',
      idempotency_key: key,
    }, authHeaders);
    assert.strictEqual(first.status, 201);
    assert.strictEqual(first.body.success, true);

    const duplicate = await req('POST', '/api/expenses', {
      item_name: 'Internet Bill',
      amount: 1200,
      member_name: 'Gunal',
      purchase_date: '2026-12-02',
      notes: 'Fiber',
      idempotency_key: key,
    }, authHeaders);
    assert.strictEqual(duplicate.status, 200);
    assert.strictEqual(duplicate.body.success, true);
    assert.strictEqual(duplicate.body.duplicate, true);
    assert.strictEqual(duplicate.body.id, first.body.id);

    // Backward-compatible: request without idempotency_key still inserts a new row
    const noKey = await req('POST', '/api/expenses', {
      item_name: 'Milk',
      amount: 60,
      member_name: 'Gopi',
      purchase_date: '2026-12-02',
      notes: '',
    }, authHeaders);
    assert.strictEqual(noKey.status, 201);
    assert.strictEqual(mockDb.expenses.length, 2);
  });

  it('PUT /api/expenses/:id logs edit history and GET /api/expenses/:id/history enforces PIN auth (401)', async () => {
    mockDb.reset();
    const authHeaders = { Authorization: `Bearer ${authToken}` };

    const createRes = await req('POST', '/api/expenses', {
      item_name: 'Groceries',
      amount: 400,
      member_name: 'Gunal',
      purchase_date: '2026-12-01',
      notes: 'Initial',
    }, authHeaders);
    assert.strictEqual(createRes.status, 201);
    const expenseId = createRes.body.id;

    // Unauthenticated GET history must return 401
    const unauthHist = await req('GET', `/api/expenses/${expenseId}/history`);
    assert.strictEqual(unauthHist.status, 401);

    // Edit expense
    const editRes = await req('PUT', `/api/expenses/${expenseId}`, {
      item_name: 'Supermarket Groceries',
      amount: 650,
      member_name: 'Gopi',
      purchase_date: '2026-12-02',
      notes: 'Added snacks',
    }, authHeaders);
    assert.strictEqual(editRes.status, 200);

    // Authenticated GET history returns the recorded diff
    const histRes = await req('GET', `/api/expenses/${expenseId}/history`, null, authHeaders);
    assert.strictEqual(histRes.status, 200);
    assert.strictEqual(histRes.body.length, 1);
    const entry = histRes.body[0];
    assert.strictEqual(entry.before_item_name, 'Groceries');
    assert.strictEqual(entry.after_item_name, 'Supermarket Groceries');
    assert.strictEqual(Number(entry.before_amount), 400);
    assert.strictEqual(Number(entry.after_amount), 650);
    assert.strictEqual(entry.before_member_name, 'Gunal');
    assert.strictEqual(entry.after_member_name, 'Gopi');
  });

  it('Preserves rent vs. shared expense separation in settlement and dashboard math', async () => {
    mockDb.reset();
    const authHeaders = { Authorization: `Bearer ${authToken}` };

    // 4 active members, rent = 17380 -> rentPerPerson = 4345
    // Gunal pays 1200 shared expense -> sharedPerPerson = 300
    await req('POST', '/api/expenses', {
      item_name: 'Water & Gas',
      amount: 1200,
      member_name: 'Gunal',
      purchase_date: '2026-12-02',
      notes: '',
    }, authHeaders);

    const settle = await req('GET', '/api/reports/settlement?month=12&year=2026', null, authHeaders);
    assert.strictEqual(settle.status, 200);
    assert.strictEqual(settle.body.monthlyRent, 17380);
    assert.strictEqual(settle.body.totalSharedExpense, 1200);
    assert.strictEqual(settle.body.totalHouseExpense, 18580);
    assert.strictEqual(settle.body.rentPerPerson, 4345);
    assert.strictEqual(settle.body.sharedPerPerson, 300);

    const gunalBal = settle.body.balances.find(b => b.member === 'Gunal');
    assert.strictEqual(gunalBal.sharedBalance, 900); // 1200 - 300
    assert.strictEqual(settle.body.suggestions.length, 3); // 3 others each pay Gunal 300

    const dash = await req('GET', '/api/reports/dashboard/Gunal?month=12&year=2026', null, authHeaders);
    assert.strictEqual(dash.status, 200);
    assert.strictEqual(dash.body.totalHouseExpense, 18580);
    assert.strictEqual(dash.body.rentPerPerson, 4345);
    assert.strictEqual(dash.body.memberTotalObligation, 1200 - (4345 + 300));
  });
});
