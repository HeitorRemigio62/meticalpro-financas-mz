-- ============================================================================
-- MIGRATION 001: Esquema Inicial — Gestão Financeira Pessoal (Moçambique - MT)
-- Todas as tabelas obrigatórias com UUID, NUMERIC(14,2) e Row Level Security
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Função auxiliar para actualizar updated_at automaticamente
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- 1. PROFILES
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'MT',
  locale TEXT NOT NULL DEFAULT 'pt-MZ',
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. FINANCIAL_ACCOUNTS
CREATE TABLE public.financial_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('cash', 'mobile_wallet', 'bank', 'other')),
  initial_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  currency TEXT NOT NULL DEFAULT 'MT',
  color TEXT NOT NULL DEFAULT '#1e3a5f',
  icon TEXT NOT NULL DEFAULT 'wallet',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_financial_accounts_user_name UNIQUE (user_id, name)
);

-- 3. TRANSACTION_CATEGORIES
CREATE TABLE public.transaction_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  icon TEXT NOT NULL DEFAULT 'tag',
  color TEXT NOT NULL DEFAULT '#334155',
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_transaction_categories_user_type_name UNIQUE (user_id, type, name)
);

-- 4. TRANSFER_FEE_RULES
CREATE TABLE public.transfer_fee_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  from_account_id UUID REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
  to_account_id UUID REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
  from_account_type TEXT CHECK (from_account_type IS NULL OR from_account_type IN ('cash', 'mobile_wallet', 'bank', 'other')),
  to_account_type TEXT CHECK (to_account_type IS NULL OR to_account_type IN ('cash', 'mobile_wallet', 'bank', 'other')),
  min_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (min_amount >= 0),
  max_amount NUMERIC(14, 2) CHECK (max_amount IS NULL OR max_amount >= min_amount),
  fee_type TEXT NOT NULL DEFAULT 'fixed' CHECK (fee_type IN ('fixed', 'percentage', 'fixed_plus_percentage')),
  fixed_fee NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (fixed_fee >= 0),
  percentage_fee NUMERIC(6, 4) NOT NULL DEFAULT 0.0000 CHECK (percentage_fee >= 0 AND percentage_fee <= 100),
  default_fee_mode TEXT NOT NULL DEFAULT 'additional' CHECK (default_fee_mode IN ('additional', 'deducted')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. TRANSFERS
CREATE TABLE public.transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  from_account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  to_account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  fee_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (fee_amount >= 0),
  fee_mode TEXT NOT NULL DEFAULT 'additional' CHECK (fee_mode IN ('additional', 'deducted')),
  fee_rule_id UUID REFERENCES public.transfer_fee_rules(id) ON DELETE SET NULL,
  total_debited NUMERIC(14, 2) NOT NULL CHECK (total_debited > 0),
  net_received NUMERIC(14, 2) NOT NULL CHECK (net_received > 0),
  tithe_reserve_transferred NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (tithe_reserve_transferred >= 0),
  transfer_date DATE NOT NULL DEFAULT CURRENT_DATE,
  description TEXT NOT NULL DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_transfers_diff_accounts CHECK (from_account_id <> to_account_id),
  CONSTRAINT chk_transfers_fee_deducted CHECK (fee_mode = 'additional' OR fee_amount < amount)
);

-- 6. RECURRING_TRANSACTIONS
CREATE TABLE public.recurring_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  category_id UUID REFERENCES public.transaction_categories(id) ON DELETE SET NULL,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  description TEXT NOT NULL,
  notes TEXT DEFAULT '',
  apply_tithe BOOLEAN NOT NULL DEFAULT TRUE,
  frequency TEXT NOT NULL CHECK (frequency IN ('weekly', 'monthly')),
  next_due_date DATE NOT NULL,
  last_confirmed_date DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. TRANSACTIONS
CREATE TABLE public.transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  category_id UUID REFERENCES public.transaction_categories(id) ON DELETE SET NULL,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'tithe_payment')),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  description TEXT NOT NULL DEFAULT '',
  notes TEXT DEFAULT '',
  transaction_date DATE NOT NULL DEFAULT CURRENT_DATE,
  apply_tithe BOOLEAN NOT NULL DEFAULT FALSE,
  transfer_id UUID REFERENCES public.transfers(id) ON DELETE CASCADE,
  is_transfer_fee BOOLEAN NOT NULL DEFAULT FALSE,
  recurring_id UUID REFERENCES public.recurring_transactions(id) ON DELETE SET NULL,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_transactions_idempotency UNIQUE (user_id, idempotency_key)
);

-- 8. TITHE_RESERVATIONS
CREATE TABLE public.tithe_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  transaction_id UUID UNIQUE REFERENCES public.transactions(id) ON DELETE SET NULL,
  account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  base_amount NUMERIC(14, 2) NOT NULL CHECK (base_amount >= 0),
  tithe_rate NUMERIC(5, 4) NOT NULL DEFAULT 0.1000 CHECK (tithe_rate >= 0 AND tithe_rate <= 1),
  reserved_amount NUMERIC(14, 2) NOT NULL CHECK (reserved_amount >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'reconciled', 'cancelled')),
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. TITHE_PAYMENTS
CREATE TABLE public.tithe_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  reserve_account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  transaction_id UUID UNIQUE REFERENCES public.transactions(id) ON DELETE SET NULL,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. SAVINGS_GOALS
CREATE TABLE public.savings_goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  target_amount NUMERIC(14, 2) NOT NULL CHECK (target_amount > 0),
  target_date DATE,
  description TEXT DEFAULT '',
  icon TEXT NOT NULL DEFAULT 'piggy-bank',
  color TEXT NOT NULL DEFAULT '#0f766e',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. SAVINGS_ALLOCATIONS
CREATE TABLE public.savings_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  goal_id UUID NOT NULL REFERENCES public.savings_goals(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  allocation_type TEXT NOT NULL CHECK (allocation_type IN ('deposit', 'withdrawal')),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  allocation_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. MONTHLY_BUDGETS
CREATE TABLE public.monthly_budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  year INTEGER NOT NULL CHECK (year >= 2020 AND year <= 2100),
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  total_limit NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (total_limit >= 0),
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_monthly_budgets_user_period UNIQUE (user_id, year, month)
);

-- 13. BUDGET_CATEGORIES
CREATE TABLE public.budget_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  monthly_budget_id UUID NOT NULL REFERENCES public.monthly_budgets(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES public.transaction_categories(id) ON DELETE CASCADE,
  limit_amount NUMERIC(14, 2) NOT NULL CHECK (limit_amount >= 0),
  alert_80_sent BOOLEAN NOT NULL DEFAULT FALSE,
  alert_100_sent BOOLEAN NOT NULL DEFAULT FALSE,
  alert_exceeded_sent BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_budget_categories_budget_cat UNIQUE (monthly_budget_id, category_id)
);

-- 14. FINANCIAL_PLANS
CREATE TABLE public.financial_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  year INTEGER NOT NULL CHECK (year >= 2020 AND year <= 2100),
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  expected_income NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (expected_income >= 0),
  planned_tithe NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (planned_tithe >= 0),
  planned_savings NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (planned_savings >= 0),
  planned_expenses NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (planned_expenses >= 0),
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_financial_plans_user_period UNIQUE (user_id, year, month)
);

-- 15. NOTIFICATIONS
CREATE TABLE public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical', 'success')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  reference_id UUID,
  reference_type TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. AUDIT_LOGS
CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  action TEXT NOT NULL CHECK (action IN ('create', 'update', 'delete', 'reconcile', 'backup', 'restore')),
  summary TEXT NOT NULL DEFAULT '',
  before_data JSONB,
  after_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. BACKUP_RECORDS
CREATE TABLE public.backup_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  backup_type TEXT NOT NULL DEFAULT 'manual' CHECK (backup_type IN ('auto', 'manual')),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'restored', 'failed')),
  file_name TEXT NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  snapshot_data JSONB NOT NULL,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. USER_SETTINGS
CREATE TABLE public.user_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark', 'system')),
  default_tithe_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  default_tithe_rate NUMERIC(5, 4) NOT NULL DEFAULT 0.1000 CHECK (default_tithe_rate >= 0 AND default_tithe_rate <= 1),
  low_balance_threshold NUMERIC(14, 2) NOT NULL DEFAULT 1000.00 CHECK (low_balance_threshold >= 0),
  unusual_expense_multiplier NUMERIC(4, 2) NOT NULL DEFAULT 2.00 CHECK (unusual_expense_multiplier >= 1.10),
  daily_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  daily_reminder_time TIME NOT NULL DEFAULT '20:00:00',
  weekly_review_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  weekly_review_day INTEGER NOT NULL DEFAULT 0 CHECK (weekly_review_day BETWEEN 0 AND 6),
  monthly_summary_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  tithe_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  auto_backup_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- ÍNDICES DE PERFORMANCE
-- ============================================================================
CREATE INDEX idx_financial_accounts_user ON public.financial_accounts(user_id);
CREATE INDEX idx_transaction_categories_user ON public.transaction_categories(user_id, type);
CREATE INDEX idx_transactions_user_date ON public.transactions(user_id, transaction_date DESC);
CREATE INDEX idx_transactions_user_account ON public.transactions(user_id, account_id);
CREATE INDEX idx_transactions_user_category ON public.transactions(user_id, category_id);
CREATE INDEX idx_transactions_transfer ON public.transactions(transfer_id) WHERE transfer_id IS NOT NULL;
CREATE INDEX idx_transfers_user_date ON public.transfers(user_id, transfer_date DESC);
CREATE INDEX idx_transfers_accounts ON public.transfers(user_id, from_account_id, to_account_id);
CREATE INDEX idx_tithe_reservations_user ON public.tithe_reservations(user_id, account_id, status);
CREATE INDEX idx_tithe_payments_user ON public.tithe_payments(user_id, payment_date DESC);
CREATE INDEX idx_savings_allocations_goal ON public.savings_allocations(user_id, goal_id);
CREATE INDEX idx_savings_allocations_account ON public.savings_allocations(user_id, account_id);
CREATE INDEX idx_budget_categories_budget ON public.budget_categories(monthly_budget_id);
CREATE INDEX idx_recurring_user_due ON public.recurring_transactions(user_id, next_due_date) WHERE is_active = TRUE;
CREATE INDEX idx_notifications_user_unread ON public.notifications(user_id, is_read, created_at DESC);
CREATE INDEX idx_audit_logs_user_created ON public.audit_logs(user_id, created_at DESC);
CREATE INDEX idx_backup_records_user_created ON public.backup_records(user_id, created_at DESC);

-- ============================================================================
-- TRIGGERS UPDATED_AT
-- ============================================================================
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_financial_accounts_updated_at BEFORE UPDATE ON public.financial_accounts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_transaction_categories_updated_at BEFORE UPDATE ON public.transaction_categories FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_transfer_fee_rules_updated_at BEFORE UPDATE ON public.transfer_fee_rules FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_transfers_updated_at BEFORE UPDATE ON public.transfers FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_recurring_transactions_updated_at BEFORE UPDATE ON public.recurring_transactions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_transactions_updated_at BEFORE UPDATE ON public.transactions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_tithe_reservations_updated_at BEFORE UPDATE ON public.tithe_reservations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_tithe_payments_updated_at BEFORE UPDATE ON public.tithe_payments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_savings_goals_updated_at BEFORE UPDATE ON public.savings_goals FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_monthly_budgets_updated_at BEFORE UPDATE ON public.monthly_budgets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_budget_categories_updated_at BEFORE UPDATE ON public.budget_categories FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_financial_plans_updated_at BEFORE UPDATE ON public.financial_plans FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_user_settings_updated_at BEFORE UPDATE ON public.user_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) — ISOLAMENTO TOTAL POR UTILIZADOR
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transfer_fee_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tithe_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tithe_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.savings_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.savings_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;

-- Policies para profiles (id = auth.uid())
CREATE POLICY "profiles_select_own" ON public.profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "profiles_insert_own" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles_delete_own" ON public.profiles FOR DELETE USING (auth.uid() = id);

-- Policies padrão (user_id = auth.uid()) para todas as restantes 17 tabelas
DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'financial_accounts',
    'transaction_categories',
    'transfer_fee_rules',
    'transfers',
    'recurring_transactions',
    'transactions',
    'tithe_reservations',
    'tithe_payments',
    'savings_goals',
    'savings_allocations',
    'monthly_budgets',
    'budget_categories',
    'financial_plans',
    'notifications',
    'audit_logs',
    'backup_records',
    'user_settings'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (auth.uid() = user_id)', tbl || '_select_own', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT WITH CHECK (auth.uid() = user_id)', tbl || '_insert_own', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)', tbl || '_update_own', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE USING (auth.uid() = user_id)', tbl || '_delete_own', tbl);
  END LOOP;
END;
$$;
