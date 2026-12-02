-- ================================================================
-- HOMESPLIT / SHARED HOME EXPENSE TRACKER
-- Non-Destructive Migration: Idempotency & Expense Edit History
-- ================================================================
-- Purpose:
-- 1. Add idempotency_key column & partial unique index to public.expenses
--    to prevent duplicate expense inserts on retries/double-taps.
-- 2. Create public.expense_edit_history table to record before/after
--    audit trails when expenses are edited via PUT /api/expenses/:id.
-- 3. Enable Row Level Security (RLS) and revoke anon/authenticated access
--    on public.expense_edit_history.
--
-- Safety:
-- STRICTLY NON-DESTRUCTIVE & IDEMPOTENT:
-- - Existing expenses and members are untouched.
-- - Safe to run repeatedly.
-- ================================================================

-- Step 1: Add idempotency_key column to expenses
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128);

CREATE UNIQUE INDEX IF NOT EXISTS idx_expenses_idempotency_key
  ON public.expenses(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Step 2: Create expense_edit_history table
CREATE TABLE IF NOT EXISTS public.expense_edit_history (
  id SERIAL PRIMARY KEY,
  expense_id INTEGER NOT NULL REFERENCES public.expenses(id) ON DELETE CASCADE,
  before_item_name VARCHAR(255) NOT NULL,
  after_item_name VARCHAR(255) NOT NULL,
  before_amount DECIMAL(10, 2) NOT NULL,
  after_amount DECIMAL(10, 2) NOT NULL,
  before_member_id INTEGER,
  after_member_id INTEGER,
  before_member_name VARCHAR(100) NOT NULL,
  after_member_name VARCHAR(100) NOT NULL,
  before_purchase_date TIMESTAMP NOT NULL,
  after_purchase_date TIMESTAMP NOT NULL,
  before_notes TEXT,
  after_notes TEXT,
  edited_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_expense_edit_history_expense_id
  ON public.expense_edit_history(expense_id);

-- Step 3: Supabase RLS Security Lockdown
ALTER TABLE IF EXISTS public.expense_edit_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.expense_edit_history FROM anon, authenticated;
