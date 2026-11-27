// ================================================================
// HOMESPLIT PHASE 3.1 AUTOMATED TEST SUITE — EDIT EXPENSE
// Runs in isolated MockDB; zero production database mutations.
// ================================================================

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

class EditExpenseMockDB {
  constructor() {
    this.reset();
  }

  reset() {
    this.monthlyRent = 17380;
    this.members = [
      { id: 1, name: 'Gunal', status: 'active', move_in_date: '2024-01-01', move_out_date: null },
      { id: 2, name: 'Gopi', status: 'active', move_in_date: '2024-01-01', move_out_date: null },
      { id: 3, name: 'Sathish', status: 'active', move_in_date: '2024-01-01', move_out_date: null },
      { id: 4, name: 'Kumar', status: 'archived', move_in_date: '2024-01-01', move_out_date: '2026-10-30' },
    ];
    this.expenses = [];
    this.nextExpenseId = 1;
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
    if (s.includes('INSERT INTO expenses')) {
      const [item_name, amount, member_name, member_id, purchase_date, notes, month, year] = params;
      const exp = { id: this.nextExpenseId++, item_name, amount, member_name, member_id, purchase_date, notes, month, year };
      this.expenses.push(exp);
      return { rows: [{ id: exp.id }] };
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

describe('Phase 3.1: Edit Expense API & Calculations', () => {
  const mockDb = new EditExpenseMockDB();
  const db = require('../db');
  let originalQuery;
  let server;
  let baseUrl;
  let authToken;

  before(async () => {
    process.env.HOUSEHOLD_PIN = '313337';
    process.env.AUTH_SECRET = 'phase3-edit-test-secret';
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

  it('Updates an existing expense in place, preserves ID, avoids duplicates, and updates settlement/dashboard', async () => {
    mockDb.reset();
    const authHeaders = { Authorization: `Bearer ${authToken}` };

    // Create initial expense
    const createRes = await req('POST', '/api/expenses', {
      item_name: 'Milk',
      amount: 120,
      member_name: 'Gunal',
      purchase_date: '2026-11-10',
      notes: 'Morning'
    }, authHeaders);
    assert.strictEqual(createRes.status, 201);
    const expenseId = createRes.body.id;

    // Edit expense: change amount, description, member, date, notes
    const editRes = await req('PUT', `/api/expenses/${expenseId}`, {
      item_name: 'Organic Milk & Bread',
      amount: 300,
      member_name: 'Gopi',
      purchase_date: '2026-11-12',
      notes: 'Updated receipt'
    }, authHeaders);
    assert.strictEqual(editRes.status, 200);
    assert.strictEqual(editRes.body.success, true);
    assert.strictEqual(editRes.body.expense.id, expenseId);
    assert.strictEqual(editRes.body.expense.item_name, 'Organic Milk & Bread');
    assert.strictEqual(editRes.body.expense.amount, 300);
    assert.strictEqual(editRes.body.expense.member_name, 'Gopi');

    // Verify no duplicate was created
    const listRes = await req('GET', '/api/expenses?month=11&year=2026', null, authHeaders);
    assert.strictEqual(listRes.status, 200);
    assert.strictEqual(listRes.body.length, 1);
    assert.strictEqual(listRes.body[0].id, expenseId);

    // Verify settlement reflects updated payer & amount (300 / 3 active = 100 each; Gopi +200, Gunal -100, Sathish -100)
    const settleRes = await req('GET', '/api/reports/settlement?month=11&year=2026', null, authHeaders);
    assert.strictEqual(settleRes.status, 200);
    assert.strictEqual(settleRes.body.totalSharedExpense, 300);
    const gopiBal = settleRes.body.balances.find(b => b.member === 'Gopi');
    const gunalBal = settleRes.body.balances.find(b => b.member === 'Gunal');
    assert.strictEqual(gopiBal.sharedBalance, 200);
    assert.strictEqual(gunalBal.sharedBalance, -100);
  });

  it('Rejects invalid inputs, nonexistent ID (404), and unauthenticated/tampered PUT requests', async () => {
    const authHeaders = { Authorization: `Bearer ${authToken}` };

    const noAuth = await req('PUT', '/api/expenses/1', { item_name: 'X', amount: 10, member_name: 'Gunal', purchase_date: '2026-11-10' });
    assert.strictEqual(noAuth.status, 401);

    const badAuth = await req('PUT', '/api/expenses/1', { item_name: 'X', amount: 10, member_name: 'Gunal', purchase_date: '2026-11-10' }, { Authorization: 'Bearer bad.sig' });
    assert.strictEqual(badAuth.status, 403);

    const badAmt = await req('PUT', '/api/expenses/1', { item_name: 'X', amount: 0, member_name: 'Gunal', purchase_date: '2026-11-10' }, authHeaders);
    assert.strictEqual(badAmt.status, 400);

    const badMember = await req('PUT', '/api/expenses/1', { item_name: 'X', amount: 50, member_name: 'Ghost', purchase_date: '2026-11-10' }, authHeaders);
    assert.strictEqual(badMember.status, 400);

    const badDate = await req('PUT', '/api/expenses/1', { item_name: 'X', amount: 50, member_name: 'Gunal', purchase_date: 'invalid' }, authHeaders);
    assert.strictEqual(badDate.status, 400);

    const notFound = await req('PUT', '/api/expenses/99999', { item_name: 'X', amount: 50, member_name: 'Gunal', purchase_date: '2026-11-10' }, authHeaders);
    assert.strictEqual(notFound.status, 404);
  });
});
