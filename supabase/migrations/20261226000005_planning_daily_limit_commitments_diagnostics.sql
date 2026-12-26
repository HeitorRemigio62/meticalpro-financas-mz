-- ============================================================================
-- MIGRATION 005: Distribuição Automática de Entradas, Limite Diário,
--                Calendário de Compromissos e Despesas do Mês
-- ============================================================================

-- 1. EXTENSÕES EM USER_SETTINGS E FINANCIAL_PLANS
ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS next_expected_income_date DATE,
  ADD COLUMN IF NOT EXISTS next_expected_income_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS commitment_reminder_days INTEGER NOT NULL DEFAULT 3;

ALTER TABLE public.user_settings DROP CONSTRAINT IF EXISTS chk_user_settings_next_inc_nonneg;
ALTER TABLE public.user_settings
  ADD CONSTRAINT chk_user_settings_next_inc_nonneg CHECK (next_expected_income_amount >= 0);

ALTER TABLE public.user_settings DROP CONSTRAINT IF EXISTS chk_user_settings_reminder_days;
ALTER TABLE public.user_settings
  ADD CONSTRAINT chk_user_settings_reminder_days CHECK (commitment_reminder_days BETWEEN 0 AND 30);

ALTER TABLE public.financial_plans
  ADD COLUMN IF NOT EXISTS planned_investments NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS planned_free NUMERIC(14, 2) NOT NULL DEFAULT 0.00;

-- Garantir categoria "Viagem" nas categorias iniciais de poupança de novos utilizadores
CREATE OR REPLACE FUNCTION public.seed_user_defaults(p_user_id UUID, p_email TEXT, p_full_name TEXT DEFAULT '')
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mpesa_id UUID;
  v_emola_id UUID;
BEGIN
  INSERT INTO public.profiles (id, email, full_name, currency, locale)
  VALUES (p_user_id, COALESCE(p_email, ''), COALESCE(NULLIF(p_full_name, ''), split_part(COALESCE(p_email, ''), '@', 1)), 'MT', 'pt-MZ')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_settings (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.financial_accounts (user_id, name, account_type, initial_balance, color, icon, sort_order)
  VALUES
    (p_user_id, 'Dinheiro físico', 'cash', 0.00, '#15803d', 'banknote', 1),
    (p_user_id, 'M-Pesa', 'mobile_wallet', 0.00, '#dc2626', 'smartphone', 2),
    (p_user_id, 'e-Mola', 'mobile_wallet', 0.00, '#ea580c', 'smartphone', 3),
    (p_user_id, 'BCI', 'bank', 0.00, '#1d4ed8', 'landmark', 4),
    (p_user_id, 'BIM', 'bank', 0.00, '#b91c1c', 'landmark', 5),
    (p_user_id, 'FNB', 'bank', 0.00, '#0f766e', 'landmark', 6),
    (p_user_id, 'Moza Banco', 'bank', 0.00, '#0369a1', 'landmark', 7)
  ON CONFLICT (user_id, name) DO NOTHING;

  INSERT INTO public.transaction_categories (user_id, name, type, icon, color, is_system)
  VALUES
    (p_user_id, 'Salário', 'income', 'briefcase', '#15803d', FALSE),
    (p_user_id, 'Negócios', 'income', 'store', '#0f766e', FALSE),
    (p_user_id, 'Trabalhos extras', 'income', 'sparkles', '#0284c7', FALSE),
    (p_user_id, 'Comissões', 'income', 'percent', '#1d4ed8', FALSE),
    (p_user_id, 'Presentes', 'income', 'gift', '#0d9488', FALSE),
    (p_user_id, 'Investimentos', 'income', 'trending-up', '#047857', FALSE),
    (p_user_id, 'Outros', 'income', 'circle-dot', '#475569', FALSE)
  ON CONFLICT (user_id, type, name) DO NOTHING;

  INSERT INTO public.transaction_categories (user_id, name, type, icon, color, is_system)
  VALUES
    (p_user_id, 'Alimentação', 'expense', 'utensils', '#d97706', FALSE),
    (p_user_id, 'Transporte', 'expense', 'car', '#2563eb', FALSE),
    (p_user_id, 'Comunicação e internet', 'expense', 'wifi', '#0891b2', FALSE),
    (p_user_id, 'Compras pessoais', 'expense', 'shopping-bag', '#0f766e', FALSE),
    (p_user_id, 'Saúde', 'expense', 'heart-pulse', '#dc2626', FALSE),
    (p_user_id, 'Lazer e entretenimento', 'expense', 'film', '#ea580c', FALSE),
    (p_user_id, 'Família', 'expense', 'users', '#1d4ed8', FALSE),
    (p_user_id, 'Taxas financeiras', 'expense', 'receipt', '#64748b', TRUE),
    (p_user_id, 'Outros', 'expense', 'circle-dot', '#475569', FALSE)
  ON CONFLICT (user_id, type, name) DO NOTHING;

  INSERT INTO public.savings_categories (user_id, name, icon, color, is_system)
  VALUES
    (p_user_id, 'Reserva de emergência', 'shield', '#0f766e', FALSE),
    (p_user_id, 'Comprar algo importante', 'shopping-cart', '#1d4ed8', FALSE),
    (p_user_id, 'Investimentos', 'trending-up', '#15803d', FALSE),
    (p_user_id, 'Viagem', 'plane', '#0284c7', FALSE),
    (p_user_id, 'Objectivos pessoais', 'target', '#0369a1', FALSE),
    (p_user_id, 'Outros', 'circle-dot', '#475569', FALSE)
  ON CONFLICT (user_id, name) DO NOTHING;

  IF NOT EXISTS (SELECT 1 FROM public.savings_goals WHERE user_id = p_user_id) THEN
    INSERT INTO public.savings_goals (user_id, name, category, target_amount, start_date, status, description, icon, color)
    VALUES
      (p_user_id, 'Reserva de emergência', 'Reserva de emergência', 50000.00, CURRENT_DATE, 'active', 'Fundo de segurança para imprevistos (3 a 6 meses de despesas).', 'shield', '#0f766e'),
      (p_user_id, 'Comprar algo importante', 'Comprar algo importante', 25000.00, CURRENT_DATE, 'active', 'Equipamento, mobiliário ou compra planeada.', 'shopping-cart', '#1d4ed8'),
      (p_user_id, 'Investimentos', 'Investimentos', 100000.00, CURRENT_DATE, 'active', 'Capital reservado para aplicações e crescimento patrimonial.', 'trending-up', '#15803d'),
      (p_user_id, 'Objectivos pessoais', 'Objectivos pessoais', 15000.00, CURRENT_DATE, 'active', 'Formação, viagens ou projectos pessoais.', 'target', '#0369a1');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.transfer_fee_rules WHERE user_id = p_user_id) THEN
    SELECT id INTO v_mpesa_id FROM public.financial_accounts WHERE user_id = p_user_id AND name = 'M-Pesa' LIMIT 1;
    SELECT id INTO v_emola_id FROM public.financial_accounts WHERE user_id = p_user_id AND name = 'e-Mola' LIMIT 1;

    INSERT INTO public.transfer_fee_rules (user_id, name, from_account_id, to_account_type, min_amount, max_amount, fee_type, fixed_fee, percentage_fee, default_fee_mode)
    VALUES
      (p_user_id, 'M-Pesa para Conta Bancária', v_mpesa_id, 'bank', 0, NULL, 'fixed', 50.00, 0, 'additional'),
      (p_user_id, 'e-Mola para Conta Bancária', v_emola_id, 'bank', 0, NULL, 'fixed', 35.00, 0, 'additional'),
      (p_user_id, 'Transferência entre Bancos', NULL, 'bank', 0, NULL, 'fixed', 25.00, 0, 'additional');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.income_distribution_templates WHERE user_id = p_user_id) THEN
    INSERT INTO public.income_distribution_templates (
      user_id, name, mode, tithe_value, expenses_value, savings_value, investments_value, free_value, is_default
    )
    VALUES (
      p_user_id, 'Modelo Equilibrado (10/40/20/10/20)', 'percentage', 10.00, 40.00, 20.00, 10.00, 20.00, TRUE
    );
  END IF;
END;
$$;

-- 2. MODELOS DE DISTRIBUIÇÃO DE RENDIMENTO
CREATE TABLE IF NOT EXISTS public.income_distribution_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'percentage' CHECK (mode IN ('percentage', 'fixed')),
  tithe_value NUMERIC(14, 2) NOT NULL DEFAULT 10.00 CHECK (tithe_value >= 0),
  expenses_value NUMERIC(14, 2) NOT NULL DEFAULT 40.00 CHECK (expenses_value >= 0),
  savings_value NUMERIC(14, 2) NOT NULL DEFAULT 20.00 CHECK (savings_value >= 0),
  investments_value NUMERIC(14, 2) NOT NULL DEFAULT 10.00 CHECK (investments_value >= 0),
  free_value NUMERIC(14, 2) NOT NULL DEFAULT 20.00 CHECK (free_value >= 0),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_income_dist_templates_user_name UNIQUE (user_id, name)
);

CREATE INDEX IF NOT EXISTS idx_income_dist_templates_user ON public.income_distribution_templates(user_id);

DROP TRIGGER IF EXISTS trg_income_dist_templates_updated_at ON public.income_distribution_templates;
CREATE TRIGGER trg_income_dist_templates_updated_at
  BEFORE UPDATE ON public.income_distribution_templates
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.income_distribution_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "income_dist_templates_select_own" ON public.income_distribution_templates;
DROP POLICY IF EXISTS "income_dist_templates_insert_own" ON public.income_distribution_templates;
DROP POLICY IF EXISTS "income_dist_templates_update_own" ON public.income_distribution_templates;
DROP POLICY IF EXISTS "income_dist_templates_delete_own" ON public.income_distribution_templates;

CREATE POLICY "income_dist_templates_select_own" ON public.income_distribution_templates FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "income_dist_templates_insert_own" ON public.income_distribution_templates FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "income_dist_templates_update_own" ON public.income_distribution_templates FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "income_dist_templates_delete_own" ON public.income_distribution_templates FOR DELETE USING (auth.uid() = user_id);

-- Backfill de modelo equilibrado para utilizadores já existentes
INSERT INTO public.income_distribution_templates (
  user_id, name, mode, tithe_value, expenses_value, savings_value, investments_value, free_value, is_default
)
SELECT p.id, 'Modelo Equilibrado (10/40/20/10/20)', 'percentage', 10.00, 40.00, 20.00, 10.00, 20.00, TRUE
FROM public.profiles p
WHERE NOT EXISTS (
  SELECT 1 FROM public.income_distribution_templates t WHERE t.user_id = p.id
);

-- 3. DISTRIBUIÇÕES PLANEADAS POR ENTRADA (PLANEAMENTO PURO — NÃO CRIA MOVIMENTOS REAIS!)
CREATE TABLE IF NOT EXISTS public.income_distributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  transaction_id UUID NOT NULL UNIQUE REFERENCES public.transactions(id) ON DELETE CASCADE,
  template_id UUID REFERENCES public.income_distribution_templates(id) ON DELETE SET NULL,
  year INTEGER NOT NULL CHECK (year >= 2020 AND year <= 2100),
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  income_amount NUMERIC(14, 2) NOT NULL CHECK (income_amount > 0),
  tithe_planned NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (tithe_planned >= 0),
  expenses_planned NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (expenses_planned >= 0),
  savings_planned NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (savings_planned >= 0),
  investments_planned NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (investments_planned >= 0),
  free_planned NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (free_planned >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_income_dist_sum_exact CHECK (
    (tithe_planned + expenses_planned + savings_planned + investments_planned + free_planned) = income_amount
  )
);

CREATE INDEX IF NOT EXISTS idx_income_distributions_user_period
  ON public.income_distributions(user_id, year, month);

DROP TRIGGER IF EXISTS trg_income_distributions_updated_at ON public.income_distributions;
CREATE TRIGGER trg_income_distributions_updated_at
  BEFORE UPDATE ON public.income_distributions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.income_distributions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "income_distributions_select_own" ON public.income_distributions;
DROP POLICY IF EXISTS "income_distributions_insert_own" ON public.income_distributions;
DROP POLICY IF EXISTS "income_distributions_update_own" ON public.income_distributions;
DROP POLICY IF EXISTS "income_distributions_delete_own" ON public.income_distributions;

CREATE POLICY "income_distributions_select_own" ON public.income_distributions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "income_distributions_insert_own" ON public.income_distributions FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "income_distributions_update_own" ON public.income_distributions FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "income_distributions_delete_own" ON public.income_distributions FOR DELETE USING (auth.uid() = user_id);

-- 4. CALENDÁRIO DE COMPROMISSOS FINANCEIROS
CREATE TABLE IF NOT EXISTS public.financial_commitments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  expected_amount NUMERIC(14, 2) NOT NULL CHECK (expected_amount > 0),
  category_id UUID REFERENCES public.transaction_categories(id) ON DELETE SET NULL,
  due_date DATE NOT NULL,
  frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('once', 'weekly', 'monthly', 'annual', 'custom')),
  custom_interval_days INTEGER CHECK (custom_interval_days IS NULL OR custom_interval_days >= 1),
  account_id UUID REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'overdue', 'cancelled')),
  paid_transaction_id UUID REFERENCES public.transactions(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_financial_commitments_user_due
  ON public.financial_commitments(user_id, due_date);

DROP TRIGGER IF EXISTS trg_financial_commitments_updated_at ON public.financial_commitments;
CREATE TRIGGER trg_financial_commitments_updated_at
  BEFORE UPDATE ON public.financial_commitments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.financial_commitments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "financial_commitments_select_own" ON public.financial_commitments;
DROP POLICY IF EXISTS "financial_commitments_insert_own" ON public.financial_commitments;
DROP POLICY IF EXISTS "financial_commitments_update_own" ON public.financial_commitments;
DROP POLICY IF EXISTS "financial_commitments_delete_own" ON public.financial_commitments;

CREATE POLICY "financial_commitments_select_own" ON public.financial_commitments FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "financial_commitments_insert_own" ON public.financial_commitments FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "financial_commitments_update_own" ON public.financial_commitments FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "financial_commitments_delete_own" ON public.financial_commitments FOR DELETE USING (auth.uid() = user_id);

-- 5. DESPESAS DO MÊS (DESPESAS PLANEADAS & PAGAMENTOS PARCIAIS/TOTAIS LIGADOS A TRANSACTIONS)
CREATE TABLE IF NOT EXISTS public.planned_monthly_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  year INTEGER NOT NULL CHECK (year >= 2020 AND year <= 2100),
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  commitment_id UUID REFERENCES public.financial_commitments(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  expected_amount NUMERIC(14, 2) NOT NULL CHECK (expected_amount > 0),
  category_id UUID REFERENCES public.transaction_categories(id) ON DELETE SET NULL,
  due_date DATE NOT NULL,
  planned_account_id UUID REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
  is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
  recurrence_frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (recurrence_frequency IN ('once', 'weekly', 'monthly', 'annual')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partial', 'paid', 'cancelled')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_planned_monthly_expenses_user_period
  ON public.planned_monthly_expenses(user_id, year, month, due_date);

-- Impede criar duas despesas planeadas para o mesmo compromisso no mesmo mês
CREATE UNIQUE INDEX IF NOT EXISTS uq_planned_expense_month_commitment
  ON public.planned_monthly_expenses(user_id, year, month, commitment_id)
  WHERE commitment_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_planned_monthly_expenses_updated_at ON public.planned_monthly_expenses;
CREATE TRIGGER trg_planned_monthly_expenses_updated_at
  BEFORE UPDATE ON public.planned_monthly_expenses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.planned_monthly_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "planned_monthly_expenses_select_own" ON public.planned_monthly_expenses;
DROP POLICY IF EXISTS "planned_monthly_expenses_insert_own" ON public.planned_monthly_expenses;
DROP POLICY IF EXISTS "planned_monthly_expenses_update_own" ON public.planned_monthly_expenses;
DROP POLICY IF EXISTS "planned_monthly_expenses_delete_own" ON public.planned_monthly_expenses;

CREATE POLICY "planned_monthly_expenses_select_own" ON public.planned_monthly_expenses FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "planned_monthly_expenses_insert_own" ON public.planned_monthly_expenses FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "planned_monthly_expenses_update_own" ON public.planned_monthly_expenses FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "planned_monthly_expenses_delete_own" ON public.planned_monthly_expenses FOR DELETE USING (auth.uid() = user_id);

-- Pagamentos individuais de despesas planeadas (ligam atomicamente à transacção real)
CREATE TABLE IF NOT EXISTS public.planned_expense_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  planned_expense_id UUID NOT NULL REFERENCES public.planned_monthly_expenses(id) ON DELETE RESTRICT,
  transaction_id UUID NOT NULL UNIQUE REFERENCES public.transactions(id) ON DELETE CASCADE,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_planned_expense_payments_expense
  ON public.planned_expense_payments(planned_expense_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_planned_expense_payments_idempotency
  ON public.planned_expense_payments(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.planned_expense_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "planned_expense_payments_select_own" ON public.planned_expense_payments;
DROP POLICY IF EXISTS "planned_expense_payments_insert_own" ON public.planned_expense_payments;
DROP POLICY IF EXISTS "planned_expense_payments_update_own" ON public.planned_expense_payments;
DROP POLICY IF EXISTS "planned_expense_payments_delete_own" ON public.planned_expense_payments;

CREATE POLICY "planned_expense_payments_select_own" ON public.planned_expense_payments FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "planned_expense_payments_insert_own" ON public.planned_expense_payments FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "planned_expense_payments_update_own" ON public.planned_expense_payments FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "planned_expense_payments_delete_own" ON public.planned_expense_payments FOR DELETE USING (auth.uid() = user_id);

-- Vista detalhada de despesas planeadas com totais pagos e pendentes exactos
CREATE OR REPLACE VIEW public.v_planned_monthly_expenses
WITH (security_invoker = true) AS
SELECT
  p.id,
  p.user_id,
  p.year,
  p.month,
  p.commitment_id,
  p.name,
  p.expected_amount,
  p.category_id,
  p.due_date,
  p.planned_account_id,
  p.is_recurring,
  p.recurrence_frequency,
  p.status,
  p.notes,
  p.created_at,
  p.updated_at,
  COALESCE(SUM(pay.amount), 0)::NUMERIC(14, 2) AS paid_amount,
  GREATEST(0::NUMERIC(14, 2), p.expected_amount - COALESCE(SUM(pay.amount), 0))::NUMERIC(14, 2) AS remaining_amount,
  COUNT(pay.id)::INTEGER AS payment_count
FROM public.planned_monthly_expenses p
LEFT JOIN public.planned_expense_payments pay ON pay.planned_expense_id = p.id
GROUP BY p.id;

-- Trigger de reconciliação se um pagamento real for eliminado em Movimentações
CREATE OR REPLACE FUNCTION public.sync_planned_expense_after_payment_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exp public.planned_monthly_expenses%ROWTYPE;
  v_paid NUMERIC(14, 2);
BEGIN
  SELECT * INTO v_exp FROM public.planned_monthly_expenses WHERE id = OLD.planned_expense_id;
  IF NOT FOUND OR v_exp.status = 'cancelled' THEN
    RETURN OLD;
  END IF;

  SELECT COALESCE(SUM(amount), 0)::NUMERIC(14, 2)
  INTO v_paid
  FROM public.planned_expense_payments
  WHERE planned_expense_id = OLD.planned_expense_id;

  UPDATE public.planned_monthly_expenses
  SET status = CASE
    WHEN v_paid >= v_exp.expected_amount THEN 'paid'
    WHEN v_paid > 0 THEN 'partial'
    ELSE 'pending'
  END
  WHERE id = OLD.planned_expense_id;

  IF v_exp.commitment_id IS NOT NULL AND v_paid < v_exp.expected_amount THEN
    UPDATE public.financial_commitments
    SET status = 'pending', paid_transaction_id = NULL
    WHERE id = v_exp.commitment_id AND paid_transaction_id = OLD.transaction_id;
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_planned_expense_after_payment_delete ON public.planned_expense_payments;
CREATE TRIGGER trg_sync_planned_expense_after_payment_delete
  AFTER DELETE ON public.planned_expense_payments
  FOR EACH ROW EXECUTE FUNCTION public.sync_planned_expense_after_payment_delete();

-- 6. RPC: GUARDAR DISTRIBUIÇÃO PLANEADA DE UMA ENTRADA (Sem movimentações reais!)
CREATE OR REPLACE FUNCTION public.save_income_distribution(
  p_transaction_id UUID,
  p_template_id UUID DEFAULT NULL,
  p_tithe_planned NUMERIC(14, 2) DEFAULT 0,
  p_expenses_planned NUMERIC(14, 2) DEFAULT 0,
  p_savings_planned NUMERIC(14, 2) DEFAULT 0,
  p_investments_planned NUMERIC(14, 2) DEFAULT 0,
  p_free_planned NUMERIC(14, 2) DEFAULT 0,
  p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_tx public.transactions%ROWTYPE;
  v_tithe NUMERIC(14, 2) := ROUND(COALESCE(p_tithe_planned, 0), 2);
  v_exp NUMERIC(14, 2) := ROUND(COALESCE(p_expenses_planned, 0), 2);
  v_sav NUMERIC(14, 2) := ROUND(COALESCE(p_savings_planned, 0), 2);
  v_inv NUMERIC(14, 2) := ROUND(COALESCE(p_investments_planned, 0), 2);
  v_free NUMERIC(14, 2) := ROUND(COALESCE(p_free_planned, 0), 2);
  v_sum NUMERIC(14, 2);
  v_row public.income_distributions%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;

  SELECT * INTO v_tx
  FROM public.transactions
  WHERE id = p_transaction_id AND user_id = v_uid AND type = 'income';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Movimentação de entrada não encontrada.';
  END IF;

  IF v_tithe < 0 OR v_exp < 0 OR v_sav < 0 OR v_inv < 0 OR v_free < 0 THEN
    RAISE EXCEPTION 'Nenhum valor da distribuição pode ser negativo.';
  END IF;

  v_sum := v_tithe + v_exp + v_sav + v_inv + v_free;
  IF v_sum <> v_tx.amount THEN
    RAISE EXCEPTION 'A soma da distribuição (% MT) deve corresponder exactamente ao valor da entrada (% MT).', v_sum, v_tx.amount;
  END IF;

  INSERT INTO public.income_distributions (
    user_id, transaction_id, template_id, year, month, income_amount,
    tithe_planned, expenses_planned, savings_planned, investments_planned, free_planned, notes
  )
  VALUES (
    v_uid, v_tx.id, p_template_id,
    EXTRACT(YEAR FROM v_tx.transaction_date)::INTEGER,
    EXTRACT(MONTH FROM v_tx.transaction_date)::INTEGER,
    v_tx.amount,
    v_tithe, v_exp, v_sav, v_inv, v_free, COALESCE(p_notes, '')
  )
  ON CONFLICT (transaction_id) DO UPDATE SET
    template_id = EXCLUDED.template_id,
    year = EXCLUDED.year,
    month = EXCLUDED.month,
    income_amount = EXCLUDED.income_amount,
    tithe_planned = EXCLUDED.tithe_planned,
    expenses_planned = EXCLUDED.expenses_planned,
    savings_planned = EXCLUDED.savings_planned,
    investments_planned = EXCLUDED.investments_planned,
    free_planned = EXCLUDED.free_planned,
    notes = EXCLUDED.notes
  RETURNING * INTO v_row;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'income_distribution', v_row.id, 'create',
    format('Distribuição planeada para entrada de %s MT (Díz.: %s, Desp.: %s, Poup.: %s, Inv.: %s, Livre: %s)',
      v_tx.amount, v_tithe, v_exp, v_sav, v_inv, v_free
    ),
    to_jsonb(v_row)
  );

  RETURN jsonb_build_object('ok', TRUE, 'distribution', to_jsonb(v_row));
END;
$$;

-- 7. RPC ATÓMICA: PAGAR DESPESA PLANEADA (TOTAL OU PARCIAL) CRIANDO UMA ÚNICA DESPESA REAL
CREATE OR REPLACE FUNCTION public.pay_planned_expense(
  p_planned_expense_id UUID,
  p_account_id UUID,
  p_category_id UUID,
  p_amount NUMERIC(14, 2),
  p_description TEXT,
  p_payment_date DATE DEFAULT CURRENT_DATE,
  p_notes TEXT DEFAULT '',
  p_confirm_overpay BOOLEAN DEFAULT FALSE,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_exp public.planned_monthly_expenses%ROWTYPE;
  v_amount NUMERIC(14, 2) := ROUND(COALESCE(p_amount, 0), 2);
  v_paid_before NUMERIC(14, 2);
  v_paid_after NUMERIC(14, 2);
  v_existing_pay public.planned_expense_payments%ROWTYPE;
  v_tx_res JSONB;
  v_tx_id UUID;
  v_new_status TEXT;
  v_pay_row public.planned_expense_payments%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF p_account_id IS NULL THEN
    RAISE EXCEPTION 'A selecção da carteira de origem é obrigatória para pagar a despesa.';
  END IF;
  IF v_amount <= 0 THEN
    RAISE EXCEPTION 'O valor do pagamento deve ser superior a zero.';
  END IF;

  -- Protecção contra pagamento duplicado
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing_pay
    FROM public.planned_expense_payments
    WHERE user_id = v_uid AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', TRUE, 'payment', to_jsonb(v_existing_pay), 'idempotent_replay', TRUE);
    END IF;
  END IF;

  SELECT * INTO v_exp
  FROM public.planned_monthly_expenses
  WHERE id = p_planned_expense_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Despesa planeada não encontrada.';
  END IF;
  IF v_exp.status = 'cancelled' THEN
    RAISE EXCEPTION 'Não é possível pagar uma despesa planeada cancelada.';
  END IF;

  SELECT COALESCE(SUM(amount), 0)::NUMERIC(14, 2)
  INTO v_paid_before
  FROM public.planned_expense_payments
  WHERE planned_expense_id = p_planned_expense_id;

  IF v_exp.status = 'paid' OR v_paid_before >= v_exp.expected_amount THEN
    RAISE EXCEPTION 'Esta despesa planeada já se encontra totalmente paga.';
  END IF;

  v_paid_after := v_paid_before + v_amount;
  IF v_paid_after > v_exp.expected_amount AND NOT COALESCE(p_confirm_overpay, FALSE) THEN
    RAISE EXCEPTION 'O total pago (% MT) ultrapassa o valor previsto (% MT). Confirme explicitamente para registar o excedente.', v_paid_after, v_exp.expected_amount;
  END IF;

  -- 1. Criar UMA ÚNICA movimentação real através do processo normal create_expense_transaction
  v_tx_res := public.create_expense_transaction(
    p_account_id,
    COALESCE(p_category_id, v_exp.category_id),
    v_amount,
    COALESCE(NULLIF(TRIM(p_description), ''), v_exp.name),
    COALESCE(p_payment_date, CURRENT_DATE),
    COALESCE(p_notes, '')
  );
  v_tx_id := (v_tx_res->'transaction'->>'id')::UUID;

  -- 2. Associar o pagamento à despesa planeada
  INSERT INTO public.planned_expense_payments (
    user_id, planned_expense_id, transaction_id, amount, payment_date, idempotency_key
  )
  VALUES (
    v_uid, p_planned_expense_id, v_tx_id, v_amount, COALESCE(p_payment_date, CURRENT_DATE), p_idempotency_key
  )
  RETURNING * INTO v_pay_row;

  -- 3. Actualizar estado da despesa planeada (Parcialmente pago / Pago)
  v_new_status := CASE
    WHEN v_paid_after >= v_exp.expected_amount THEN 'paid'
    ELSE 'partial'
  END;

  UPDATE public.planned_monthly_expenses
  SET status = v_new_status
  WHERE id = p_planned_expense_id;

  -- 4. Se ligada a compromisso e totalmente paga, actualizar estado do compromisso
  IF v_exp.commitment_id IS NOT NULL AND v_new_status = 'paid' THEN
    UPDATE public.financial_commitments
    SET status = 'paid', paid_transaction_id = v_tx_id
    WHERE id = v_exp.commitment_id AND user_id = v_uid;
  END IF;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'planned_monthly_expense', v_exp.id, 'update',
    format('Pagamento de despesa do mês "%s": %s MT (Total pago: %s / %s MT — %s)',
      v_exp.name, v_amount, v_paid_after, v_exp.expected_amount, v_new_status
    ),
    jsonb_build_object('payment', to_jsonb(v_pay_row), 'transaction_id', v_tx_id, 'status', v_new_status)
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'payment', to_jsonb(v_pay_row),
    'transaction', v_tx_res->'transaction',
    'status', v_new_status,
    'paid_amount', v_paid_after
  );
END;
$$;

-- 8. RPC: COPIAR DESPESAS DO MÊS ANTERIOR PARA NOVO MÊS (SEM COPIAR PAGAMENTOS!)
CREATE OR REPLACE FUNCTION public.copy_planned_expenses_to_month(
  p_from_year INTEGER,
  p_from_month INTEGER,
  p_to_year INTEGER,
  p_to_month INTEGER,
  p_only_recurring BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_rec public.planned_monthly_expenses%ROWTYPE;
  v_day INTEGER;
  v_last_day INTEGER;
  v_new_due DATE;
  v_copied INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF p_from_year = p_to_year AND p_from_month = p_to_month THEN
    RAISE EXCEPTION 'Seleccione um mês de destino diferente do mês de origem.';
  END IF;

  v_last_day := EXTRACT(DAY FROM (make_date(p_to_year, p_to_month, 1) + INTERVAL '1 month' - INTERVAL '1 day'))::INTEGER;

  FOR v_rec IN
    SELECT *
    FROM public.planned_monthly_expenses
    WHERE user_id = v_uid
      AND year = p_from_year
      AND month = p_from_month
      AND status <> 'cancelled'
      AND (NOT COALESCE(p_only_recurring, FALSE) OR is_recurring = TRUE)
  LOOP
    -- Evitar duplicar se já existir com o mesmo compromisso ou mesmo nome+valor neste mês de destino
    IF v_rec.commitment_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.planned_monthly_expenses
      WHERE user_id = v_uid AND year = p_to_year AND month = p_to_month AND commitment_id = v_rec.commitment_id
    ) THEN
      CONTINUE;
    END IF;

    IF v_rec.commitment_id IS NULL AND EXISTS (
      SELECT 1 FROM public.planned_monthly_expenses
      WHERE user_id = v_uid AND year = p_to_year AND month = p_to_month
        AND LOWER(name) = LOWER(v_rec.name) AND expected_amount = v_rec.expected_amount
    ) THEN
      CONTINUE;
    END IF;

    v_day := LEAST(EXTRACT(DAY FROM v_rec.due_date)::INTEGER, v_last_day);
    v_new_due := make_date(p_to_year, p_to_month, v_day);

    INSERT INTO public.planned_monthly_expenses (
      user_id, year, month, commitment_id, name, expected_amount, category_id,
      due_date, planned_account_id, is_recurring, recurrence_frequency, status, notes
    )
    VALUES (
      v_uid, p_to_year, p_to_month, v_rec.commitment_id, v_rec.name, v_rec.expected_amount,
      v_rec.category_id, v_new_due, v_rec.planned_account_id, v_rec.is_recurring,
      v_rec.recurrence_frequency, 'pending', v_rec.notes
    );
    v_copied := v_copied + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', TRUE, 'copied_count', v_copied);
END;
$$;

-- 9. ACTUALIZAR BACKUP/RESTORE PARA INCLUIR AS NOVAS TABELAS
CREATE OR REPLACE FUNCTION public.create_user_backup(
  p_backup_type TEXT DEFAULT 'manual',
  p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_snapshot JSONB;
  v_size BIGINT;
  v_file_name TEXT;
  v_record public.backup_records%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;

  v_snapshot := jsonb_build_object(
    'version', '1.3',
    'created_at', NOW(),
    'currency', 'MT',
    'financial_accounts', COALESCE((SELECT jsonb_agg(t) FROM public.financial_accounts t WHERE user_id = v_uid), '[]'::jsonb),
    'transaction_categories', COALESCE((SELECT jsonb_agg(t) FROM public.transaction_categories t WHERE user_id = v_uid), '[]'::jsonb),
    'savings_categories', COALESCE((SELECT jsonb_agg(t) FROM public.savings_categories t WHERE user_id = v_uid), '[]'::jsonb),
    'transfer_fee_rules', COALESCE((SELECT jsonb_agg(t) FROM public.transfer_fee_rules t WHERE user_id = v_uid), '[]'::jsonb),
    'transfers', COALESCE((SELECT jsonb_agg(t) FROM public.transfers t WHERE user_id = v_uid), '[]'::jsonb),
    'recurring_transactions', COALESCE((SELECT jsonb_agg(t) FROM public.recurring_transactions t WHERE user_id = v_uid), '[]'::jsonb),
    'transactions', COALESCE((SELECT jsonb_agg(t) FROM public.transactions t WHERE user_id = v_uid), '[]'::jsonb),
    'tithe_reservations', COALESCE((SELECT jsonb_agg(t) FROM public.tithe_reservations t WHERE user_id = v_uid), '[]'::jsonb),
    'tithe_payments', COALESCE((SELECT jsonb_agg(t) FROM public.tithe_payments t WHERE user_id = v_uid), '[]'::jsonb),
    'savings_goals', COALESCE((SELECT jsonb_agg(t) FROM public.savings_goals t WHERE user_id = v_uid), '[]'::jsonb),
    'savings_allocations', COALESCE((SELECT jsonb_agg(t) FROM public.savings_allocations t WHERE user_id = v_uid), '[]'::jsonb),
    'other_reserve_allocations', COALESCE((SELECT jsonb_agg(t) FROM public.other_reserve_allocations t WHERE user_id = v_uid), '[]'::jsonb),
    'income_distribution_templates', COALESCE((SELECT jsonb_agg(t) FROM public.income_distribution_templates t WHERE user_id = v_uid), '[]'::jsonb),
    'income_distributions', COALESCE((SELECT jsonb_agg(t) FROM public.income_distributions t WHERE user_id = v_uid), '[]'::jsonb),
    'financial_commitments', COALESCE((SELECT jsonb_agg(t) FROM public.financial_commitments t WHERE user_id = v_uid), '[]'::jsonb),
    'planned_monthly_expenses', COALESCE((SELECT jsonb_agg(t) FROM public.planned_monthly_expenses t WHERE user_id = v_uid), '[]'::jsonb),
    'planned_expense_payments', COALESCE((SELECT jsonb_agg(t) FROM public.planned_expense_payments t WHERE user_id = v_uid), '[]'::jsonb),
    'monthly_budgets', COALESCE((SELECT jsonb_agg(t) FROM public.monthly_budgets t WHERE user_id = v_uid), '[]'::jsonb),
    'budget_categories', COALESCE((SELECT jsonb_agg(t) FROM public.budget_categories t WHERE user_id = v_uid), '[]'::jsonb),
    'financial_plans', COALESCE((SELECT jsonb_agg(t) FROM public.financial_plans t WHERE user_id = v_uid), '[]'::jsonb),
    'user_settings', (SELECT to_jsonb(t) FROM public.user_settings t WHERE user_id = v_uid LIMIT 1)
  );

  v_size := octet_length(v_snapshot::TEXT);
  v_file_name := format('copia-seguranca-%s.json', to_char(NOW(), 'YYYYMMDD-HH24MISS'));

  INSERT INTO public.backup_records (user_id, backup_type, status, file_name, size_bytes, snapshot_data, notes)
  VALUES (v_uid, COALESCE(p_backup_type, 'manual'), 'completed', v_file_name, v_size, v_snapshot, COALESCE(p_notes, ''))
  RETURNING * INTO v_record;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'backup', v_record.id, 'backup',
    format('Cópia de segurança criada (%s, %s bytes)', v_record.file_name, v_size),
    jsonb_build_object('backup_id', v_record.id, 'file_name', v_record.file_name, 'size_bytes', v_size)
  );

  RETURN jsonb_build_object('ok', TRUE, 'backup', to_jsonb(v_record));
END;
$$;
