-- ============================================================================
-- MIGRATION 003: Actualização do Módulo de Poupanças por Objectivos e
--                Integração com Transferências e Taxas de Envio
-- ============================================================================

-- 1. TABELA DE CATEGORIAS DE POUPANÇA PERSONALIZÁVEIS
CREATE TABLE IF NOT EXISTS public.savings_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'piggy-bank',
  color TEXT NOT NULL DEFAULT '#0f766e',
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_savings_categories_user_name UNIQUE (user_id, name)
);

CREATE INDEX IF NOT EXISTS idx_savings_categories_user ON public.savings_categories(user_id);

ALTER TABLE public.savings_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "savings_categories_select_own" ON public.savings_categories;
DROP POLICY IF EXISTS "savings_categories_insert_own" ON public.savings_categories;
DROP POLICY IF EXISTS "savings_categories_update_own" ON public.savings_categories;
DROP POLICY IF EXISTS "savings_categories_delete_own" ON public.savings_categories;

CREATE POLICY "savings_categories_select_own" ON public.savings_categories FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "savings_categories_insert_own" ON public.savings_categories FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "savings_categories_update_own" ON public.savings_categories FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "savings_categories_delete_own" ON public.savings_categories FOR DELETE USING (auth.uid() = user_id);

-- 2. NOVAS COLUNAS EM SAVINGS_GOALS
ALTER TABLE public.savings_goals
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'Objectivos pessoais',
  ADD COLUMN IF NOT EXISTS start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';

ALTER TABLE public.savings_goals DROP CONSTRAINT IF EXISTS chk_savings_goals_status;
ALTER TABLE public.savings_goals
  ADD CONSTRAINT chk_savings_goals_status CHECK (status IN ('active', 'completed', 'paused'));

-- Actualizar categorias nos objectivos iniciais já existentes
UPDATE public.savings_goals SET category = 'Reserva de emergência' WHERE name = 'Reserva de emergência' AND category = 'Objectivos pessoais';
UPDATE public.savings_goals SET category = 'Comprar algo importante' WHERE name = 'Comprar algo importante' AND category = 'Objectivos pessoais';
UPDATE public.savings_goals SET category = 'Investimentos' WHERE name = 'Investimentos' AND category = 'Objectivos pessoais';

-- 3. NOVAS COLUNAS E RASTREABILIDADE EM SAVINGS_ALLOCATIONS
ALTER TABLE public.savings_allocations
  ADD COLUMN IF NOT EXISTS transfer_id UUID REFERENCES public.transfers(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Permitir transfer_out e transfer_in mantendo compatibilidade com deposit e withdrawal
DO $$
DECLARE
  v_conname TEXT;
BEGIN
  SELECT c.conname INTO v_conname
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  WHERE n.nspname = 'public'
    AND t.relname = 'savings_allocations'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%allocation_type%';

  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.savings_allocations DROP CONSTRAINT %I', v_conname);
  END IF;
END;
$$;

ALTER TABLE public.savings_allocations
  ADD CONSTRAINT chk_savings_allocations_type
  CHECK (allocation_type IN ('deposit', 'withdrawal', 'transfer_out', 'transfer_in'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_savings_allocations_idempotency
  ON public.savings_allocations(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_savings_allocations_transfer
  ON public.savings_allocations(transfer_id)
  WHERE transfer_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_savings_allocations_updated_at ON public.savings_allocations;
CREATE TRIGGER trg_savings_allocations_updated_at
  BEFORE UPDATE ON public.savings_allocations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. NOVAS COLUNAS EM TRANSFERS (RESERVAS DE POUPANÇA E ORIGEM DA TAXA)
ALTER TABLE public.transfers
  ADD COLUMN IF NOT EXISTS savings_reserve_transferred NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (savings_reserve_transferred >= 0),
  ADD COLUMN IF NOT EXISTS fee_reserve_source TEXT NOT NULL DEFAULT 'available' CHECK (fee_reserve_source IN ('available', 'savings', 'tithe')),
  ADD COLUMN IF NOT EXISTS fee_savings_goal_id UUID REFERENCES public.savings_goals(id) ON DELETE SET NULL;

-- 5. GARANTIR CATEGORIAS DE POUPANÇA PARA UTILIZADORES EXISTENTES
INSERT INTO public.savings_categories (user_id, name, icon, color, is_system)
SELECT p.id, cat.name, cat.icon, cat.color, FALSE
FROM public.profiles p
CROSS JOIN (
  VALUES
    ('Reserva de emergência', 'shield', '#0f766e'),
    ('Comprar algo importante', 'shopping-cart', '#1d4ed8'),
    ('Investimentos', 'trending-up', '#15803d'),
    ('Objectivos pessoais', 'target', '#0369a1'),
    ('Outros', 'circle-dot', '#475569')
) AS cat(name, icon, color)
ON CONFLICT (user_id, name) DO NOTHING;

-- 6. ACTUALIZAR SEED_USER_DEFAULTS PARA INCLUIR SAVINGS_CATEGORIES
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
END;
$$;

-- 7. VISTAS ACTUALIZADAS (COM TRANSFER_IN / TRANSFER_OUT NAS RESERVAS DE POUPANÇA)
CREATE OR REPLACE VIEW public.v_account_balances
WITH (security_invoker = true) AS
WITH tx_agg AS (
  SELECT
    account_id,
    COALESCE(SUM(amount) FILTER (WHERE type = 'income'), 0)::NUMERIC(14, 2) AS total_income,
    COALESCE(SUM(amount) FILTER (WHERE type = 'expense'), 0)::NUMERIC(14, 2) AS total_expenses,
    COALESCE(SUM(amount) FILTER (WHERE type = 'expense' AND is_transfer_fee = TRUE), 0)::NUMERIC(14, 2) AS total_transfer_fees,
    COALESCE(SUM(amount) FILTER (WHERE type = 'tithe_payment'), 0)::NUMERIC(14, 2) AS total_tithe_paid_out
  FROM public.transactions
  GROUP BY account_id
),
tr_in AS (
  SELECT
    to_account_id AS account_id,
    COALESCE(SUM(net_received), 0)::NUMERIC(14, 2) AS total_transfers_in,
    COALESCE(SUM(tithe_reserve_transferred), 0)::NUMERIC(14, 2) AS tithe_transferred_in
  FROM public.transfers
  GROUP BY to_account_id
),
tr_out AS (
  SELECT
    from_account_id AS account_id,
    COALESCE(SUM(net_received), 0)::NUMERIC(14, 2) AS total_transfers_out,
    COALESCE(SUM(tithe_reserve_transferred), 0)::NUMERIC(14, 2) AS tithe_transferred_out
  FROM public.transfers
  GROUP BY from_account_id
),
tithe_res AS (
  SELECT
    account_id,
    COALESCE(SUM(reserved_amount), 0)::NUMERIC(14, 2) AS gross_tithe_reserved
  FROM public.tithe_reservations
  WHERE status = 'active'
  GROUP BY account_id
),
tithe_pay_res AS (
  SELECT
    reserve_account_id AS account_id,
    COALESCE(SUM(amount), 0)::NUMERIC(14, 2) AS tithe_settled_from_reserve
  FROM public.tithe_payments
  GROUP BY reserve_account_id
),
sav_res AS (
  SELECT
    account_id,
    COALESCE(
      SUM(CASE WHEN allocation_type IN ('deposit', 'transfer_in') THEN amount ELSE -amount END),
      0
    )::NUMERIC(14, 2) AS net_savings_reserved
  FROM public.savings_allocations
  GROUP BY account_id
)
SELECT
  a.id,
  a.user_id,
  a.name,
  a.account_type,
  a.initial_balance,
  a.currency,
  a.color,
  a.icon,
  a.is_active,
  a.sort_order,
  a.created_at,
  a.updated_at,
  COALESCE(tx.total_income, 0)::NUMERIC(14, 2) AS total_income,
  COALESCE(tx.total_expenses, 0)::NUMERIC(14, 2) AS total_expenses,
  COALESCE(tx.total_transfer_fees, 0)::NUMERIC(14, 2) AS total_transfer_fees,
  COALESCE(tx.total_tithe_paid_out, 0)::NUMERIC(14, 2) AS total_tithe_paid_out,
  COALESCE(ti.total_transfers_in, 0)::NUMERIC(14, 2) AS total_transfers_in,
  COALESCE(to_.total_transfers_out, 0)::NUMERIC(14, 2) AS total_transfers_out,
  (
    a.initial_balance
    + COALESCE(tx.total_income, 0)
    + COALESCE(ti.total_transfers_in, 0)
    - COALESCE(tx.total_expenses, 0)
    - COALESCE(tx.total_tithe_paid_out, 0)
    - COALESCE(to_.total_transfers_out, 0)
  )::NUMERIC(14, 2) AS real_balance,
  GREATEST(
    0::NUMERIC(14, 2),
    COALESCE(tr.gross_tithe_reserved, 0)
    + COALESCE(ti.tithe_transferred_in, 0)
    - COALESCE(to_.tithe_transferred_out, 0)
    - COALESCE(tpr.tithe_settled_from_reserve, 0)
  )::NUMERIC(14, 2) AS tithe_reserved,
  GREATEST(0::NUMERIC(14, 2), COALESCE(sr.net_savings_reserved, 0))::NUMERIC(14, 2) AS savings_reserved,
  (
    (
      a.initial_balance
      + COALESCE(tx.total_income, 0)
      + COALESCE(ti.total_transfers_in, 0)
      - COALESCE(tx.total_expenses, 0)
      - COALESCE(tx.total_tithe_paid_out, 0)
      - COALESCE(to_.total_transfers_out, 0)
    )
    - GREATEST(
      0::NUMERIC(14, 2),
      COALESCE(tr.gross_tithe_reserved, 0)
      + COALESCE(ti.tithe_transferred_in, 0)
      - COALESCE(to_.tithe_transferred_out, 0)
      - COALESCE(tpr.tithe_settled_from_reserve, 0)
    )
    - GREATEST(0::NUMERIC(14, 2), COALESCE(sr.net_savings_reserved, 0))
  )::NUMERIC(14, 2) AS available_balance
FROM public.financial_accounts a
LEFT JOIN tx_agg tx ON tx.account_id = a.id
LEFT JOIN tr_in ti ON ti.account_id = a.id
LEFT JOIN tr_out to_ ON to_.account_id = a.id
LEFT JOIN tithe_res tr ON tr.account_id = a.id
LEFT JOIN tithe_pay_res tpr ON tpr.account_id = a.id
LEFT JOIN sav_res sr ON sr.account_id = a.id;

-- Vista resumo de objectivos de poupança (mantém colunas antigas + novas)
DROP VIEW IF EXISTS public.v_savings_goals_summary;
CREATE VIEW public.v_savings_goals_summary
WITH (security_invoker = true) AS
SELECT
  g.id,
  g.user_id,
  g.name,
  g.target_amount,
  g.target_date,
  g.description,
  g.icon,
  g.color,
  g.is_active,
  g.created_at,
  g.updated_at,
  COALESCE(
    SUM(CASE WHEN sa.allocation_type IN ('deposit', 'transfer_in') THEN sa.amount ELSE -sa.amount END),
    0
  )::NUMERIC(14, 2) AS accumulated_amount,
  CASE
    WHEN g.target_amount > 0 THEN
      LEAST(
        100::NUMERIC(6, 2),
        ROUND(
          (
            GREATEST(
              0::NUMERIC(14, 2),
              COALESCE(SUM(CASE WHEN sa.allocation_type IN ('deposit', 'transfer_in') THEN sa.amount ELSE -sa.amount END), 0)
            ) / g.target_amount
          ) * 100,
          2
        )
      )
    ELSE 0::NUMERIC(6, 2)
  END AS progress_percent,
  g.category,
  g.start_date,
  g.status,
  GREATEST(
    0::NUMERIC(14, 2),
    g.target_amount - COALESCE(
      SUM(CASE WHEN sa.allocation_type IN ('deposit', 'transfer_in') THEN sa.amount ELSE -sa.amount END),
      0
    )
  )::NUMERIC(14, 2) AS remaining_amount
FROM public.savings_goals g
LEFT JOIN public.savings_allocations sa ON sa.goal_id = g.id
GROUP BY g.id;

-- Nova vista: distribuição exacta por (objectivo, carteira)
CREATE OR REPLACE VIEW public.v_savings_goal_accounts
WITH (security_invoker = true) AS
SELECT
  sa.user_id,
  sa.goal_id,
  sa.account_id,
  fa.name AS account_name,
  fa.account_type,
  fa.color AS account_color,
  COALESCE(
    SUM(CASE WHEN sa.allocation_type IN ('deposit', 'transfer_in') THEN sa.amount ELSE -sa.amount END),
    0
  )::NUMERIC(14, 2) AS reserved_amount
FROM public.savings_allocations sa
JOIN public.financial_accounts fa ON fa.id = sa.account_id
GROUP BY sa.user_id, sa.goal_id, sa.account_id, fa.name, fa.account_type, fa.color
HAVING COALESCE(
  SUM(CASE WHEN sa.allocation_type IN ('deposit', 'transfer_in') THEN sa.amount ELSE -sa.amount END),
  0
) > 0;

-- 8. FUNÇÃO AUXILIAR INTERNA: Sincronizar estado do objectivo (em curso / concluído)
CREATE OR REPLACE FUNCTION public.sync_savings_goal_status(p_goal_id UUID, p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_goal public.savings_goals%ROWTYPE;
  v_accumulated NUMERIC(14, 2);
BEGIN
  SELECT * INTO v_goal FROM public.savings_goals WHERE id = p_goal_id AND user_id = p_user_id;
  IF NOT FOUND OR v_goal.status = 'paused' THEN
    RETURN;
  END IF;

  SELECT COALESCE(SUM(CASE WHEN allocation_type IN ('deposit', 'transfer_in') THEN amount ELSE -amount END), 0)::NUMERIC(14, 2)
  INTO v_accumulated
  FROM public.savings_allocations
  WHERE goal_id = p_goal_id AND user_id = p_user_id;

  IF v_accumulated >= v_goal.target_amount AND v_goal.status <> 'completed' THEN
    UPDATE public.savings_goals SET status = 'completed' WHERE id = p_goal_id AND user_id = p_user_id;
  ELSIF v_accumulated < v_goal.target_amount AND v_goal.status = 'completed' THEN
    UPDATE public.savings_goals SET status = 'active' WHERE id = p_goal_id AND user_id = p_user_id;
  END IF;
END;
$$;

-- 9. ACTUALIZAR RECORD_SAVINGS_ALLOCATION (Impede dupla reserva e suporta idempotência)
DROP FUNCTION IF EXISTS public.record_savings_allocation(UUID, UUID, TEXT, NUMERIC, DATE, TEXT);

CREATE OR REPLACE FUNCTION public.record_savings_allocation(
  p_goal_id UUID,
  p_account_id UUID,
  p_allocation_type TEXT,
  p_amount NUMERIC(14, 2),
  p_allocation_date DATE DEFAULT CURRENT_DATE,
  p_notes TEXT DEFAULT '',
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amount NUMERIC(14, 2) := ROUND(COALESCE(p_amount, 0), 2);
  v_goal public.savings_goals%ROWTYPE;
  v_acc_name TEXT;
  v_acc_available NUMERIC(14, 2);
  v_goal_acc_balance NUMERIC(14, 2);
  v_goal_total_balance NUMERIC(14, 2);
  v_alloc public.savings_allocations%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF p_allocation_type NOT IN ('deposit', 'withdrawal') THEN
    RAISE EXCEPTION 'Tipo de operação de poupança inválido.';
  END IF;
  IF v_amount <= 0 THEN
    RAISE EXCEPTION 'O valor deve ser superior a zero.';
  END IF;

  -- Protecção contra duplicação por chave de idempotência
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_alloc
    FROM public.savings_allocations
    WHERE user_id = v_uid AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', TRUE, 'allocation', to_jsonb(v_alloc), 'idempotent_replay', TRUE);
    END IF;
  END IF;

  SELECT * INTO v_goal
  FROM public.savings_goals WHERE id = p_goal_id AND user_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Objectivo de poupança não encontrado.';
  END IF;

  SELECT name, available_balance INTO v_acc_name, v_acc_available
  FROM public.v_account_balances WHERE id = p_account_id AND user_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conta inválida.';
  END IF;

  IF p_allocation_type = 'deposit' THEN
    -- Nunca reservar o mesmo dinheiro duas vezes nem exceder o saldo disponível!
    IF v_amount > COALESCE(v_acc_available, 0) THEN
      RAISE EXCEPTION 'Saldo disponível insuficiente em % (% MT disponíveis). Não é possível reservar dinheiro já utilizado ou reservado.', v_acc_name, COALESCE(v_acc_available, 0);
    END IF;
  ELSE
    SELECT COALESCE(SUM(CASE WHEN allocation_type IN ('deposit', 'transfer_in') THEN amount ELSE -amount END), 0)::NUMERIC(14, 2)
    INTO v_goal_acc_balance
    FROM public.savings_allocations
    WHERE user_id = v_uid AND goal_id = p_goal_id AND account_id = p_account_id;

    SELECT COALESCE(SUM(CASE WHEN allocation_type IN ('deposit', 'transfer_in') THEN amount ELSE -amount END), 0)::NUMERIC(14, 2)
    INTO v_goal_total_balance
    FROM public.savings_allocations
    WHERE user_id = v_uid AND goal_id = p_goal_id;

    IF v_amount > v_goal_total_balance THEN
      RAISE EXCEPTION 'O valor a levantar (% MT) excede o total poupado neste objectivo (% MT).', v_amount, v_goal_total_balance;
    END IF;

    IF v_amount > v_goal_acc_balance THEN
      RAISE EXCEPTION 'O valor a levantar (% MT) excede o saldo reservado deste objectivo na carteira % (% MT).', v_amount, v_acc_name, v_goal_acc_balance;
    END IF;
  END IF;

  INSERT INTO public.savings_allocations (
    user_id, goal_id, account_id, allocation_type, amount, allocation_date, notes, idempotency_key
  )
  VALUES (
    v_uid, p_goal_id, p_account_id, p_allocation_type, v_amount,
    COALESCE(p_allocation_date, CURRENT_DATE), COALESCE(p_notes, ''), p_idempotency_key
  )
  RETURNING * INTO v_alloc;

  PERFORM public.sync_savings_goal_status(p_goal_id, v_uid);

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'savings_allocation', v_alloc.id, 'create',
    format('%s de poupança (%s — %s): %s MT',
      CASE WHEN p_allocation_type = 'deposit' THEN 'Contribuição' ELSE 'Levantamento' END,
      v_goal.name, v_acc_name, v_amount
    ),
    to_jsonb(v_alloc)
  );

  RETURN jsonb_build_object('ok', TRUE, 'allocation', to_jsonb(v_alloc));
END;
$$;

-- 10. EDITAR E ANULAR CONTRIBUIÇÃO/LEVANTAMENTO DE POUPANÇA
CREATE OR REPLACE FUNCTION public.update_savings_allocation(
  p_allocation_id UUID,
  p_account_id UUID,
  p_amount NUMERIC(14, 2),
  p_allocation_date DATE,
  p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_old public.savings_allocations%ROWTYPE;
  v_new public.savings_allocations%ROWTYPE;
  v_amount NUMERIC(14, 2) := ROUND(COALESCE(p_amount, 0), 2);
  v_goal_name TEXT;
  v_old_acc_goal_bal NUMERIC(14, 2);
  v_new_acc_avail NUMERIC(14, 2);
  v_new_acc_goal_bal NUMERIC(14, 2);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF v_amount <= 0 THEN
    RAISE EXCEPTION 'O valor deve ser superior a zero.';
  END IF;

  SELECT * INTO v_old
  FROM public.savings_allocations
  WHERE id = p_allocation_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registo de poupança não encontrado.';
  END IF;
  IF v_old.allocation_type IN ('transfer_in', 'transfer_out') OR v_old.transfer_id IS NOT NULL THEN
    RAISE EXCEPTION 'Movimentos de reserva associados a transferências devem ser geridos através da transferência.';
  END IF;

  SELECT name INTO v_goal_name FROM public.savings_goals WHERE id = v_old.goal_id AND user_id = v_uid;
  SELECT available_balance INTO v_new_acc_avail FROM public.v_account_balances WHERE id = p_account_id AND user_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Carteira inválida.';
  END IF;

  -- Validar consistência antes de actualizar
  SELECT COALESCE(SUM(CASE WHEN allocation_type IN ('deposit', 'transfer_in') THEN amount ELSE -amount END), 0)::NUMERIC(14, 2)
  INTO v_old_acc_goal_bal
  FROM public.savings_allocations
  WHERE user_id = v_uid AND goal_id = v_old.goal_id AND account_id = v_old.account_id;

  SELECT COALESCE(SUM(CASE WHEN allocation_type IN ('deposit', 'transfer_in') THEN amount ELSE -amount END), 0)::NUMERIC(14, 2)
  INTO v_new_acc_goal_bal
  FROM public.savings_allocations
  WHERE user_id = v_uid AND goal_id = v_old.goal_id AND account_id = p_account_id;

  IF v_old.allocation_type = 'deposit' THEN
    IF p_account_id = v_old.account_id THEN
      IF (v_old_acc_goal_bal - v_old.amount + v_amount) < 0 THEN
        RAISE EXCEPTION 'A redução excede o saldo ainda disponível nesta reserva (parte já foi levantada ou transferida).';
      END IF;
      IF (v_new_acc_avail + v_old.amount) < v_amount THEN
        RAISE EXCEPTION 'Saldo disponível insuficiente nesta carteira para aumentar a reserva.';
      END IF;
    ELSE
      IF (v_old_acc_goal_bal - v_old.amount) < 0 THEN
        RAISE EXCEPTION 'Não é possível mover esta contribuição da carteira original porque parte do valor já foi levantada ou transferida.';
      END IF;
      IF v_new_acc_avail < v_amount THEN
        RAISE EXCEPTION 'Saldo disponível insuficiente na nova carteira seleccionada.';
      END IF;
    END IF;
  ELSE -- withdrawal
    IF p_account_id = v_old.account_id THEN
      IF (v_old_acc_goal_bal + v_old.amount - v_amount) < 0 THEN
        RAISE EXCEPTION 'O levantamento excede o valor reservado deste objectivo nesta carteira.';
      END IF;
    ELSE
      IF (v_new_acc_goal_bal - v_amount) < 0 THEN
        RAISE EXCEPTION 'A nova carteira seleccionada não possui saldo reservado suficiente deste objectivo.';
      END IF;
    END IF;
  END IF;

  UPDATE public.savings_allocations
  SET
    account_id = p_account_id,
    amount = v_amount,
    allocation_date = COALESCE(p_allocation_date, v_old.allocation_date),
    notes = COALESCE(p_notes, '')
  WHERE id = p_allocation_id AND user_id = v_uid
  RETURNING * INTO v_new;

  PERFORM public.sync_savings_goal_status(v_old.goal_id, v_uid);

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, before_data, after_data)
  VALUES (
    v_uid, 'savings_allocation', v_new.id, 'update',
    format('Operação de poupança editada (%s): %s MT → %s MT', v_goal_name, v_old.amount, v_new.amount),
    to_jsonb(v_old), to_jsonb(v_new)
  );

  RETURN jsonb_build_object('ok', TRUE, 'allocation', to_jsonb(v_new));
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_savings_allocation(p_allocation_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_old public.savings_allocations%ROWTYPE;
  v_goal_name TEXT;
  v_acc_goal_bal NUMERIC(14, 2);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;

  SELECT * INTO v_old
  FROM public.savings_allocations
  WHERE id = p_allocation_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registo de poupança não encontrado.';
  END IF;
  IF v_old.allocation_type IN ('transfer_in', 'transfer_out') OR v_old.transfer_id IS NOT NULL THEN
    RAISE EXCEPTION 'Movimentos de reserva associados a transferências devem ser anulados através da transferência.';
  END IF;

  SELECT name INTO v_goal_name FROM public.savings_goals WHERE id = v_old.goal_id AND user_id = v_uid;

  IF v_old.allocation_type = 'deposit' THEN
    SELECT COALESCE(SUM(CASE WHEN allocation_type IN ('deposit', 'transfer_in') THEN amount ELSE -amount END), 0)::NUMERIC(14, 2)
    INTO v_acc_goal_bal
    FROM public.savings_allocations
    WHERE user_id = v_uid AND goal_id = v_old.goal_id AND account_id = v_old.account_id;

    IF (v_acc_goal_bal - v_old.amount) < 0 THEN
      RAISE EXCEPTION 'Não é possível anular esta contribuição porque parte deste valor já foi levantada ou transferida desta carteira.';
    END IF;
  END IF;

  DELETE FROM public.savings_allocations WHERE id = p_allocation_id AND user_id = v_uid;
  PERFORM public.sync_savings_goal_status(v_old.goal_id, v_uid);

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, before_data)
  VALUES (
    v_uid, 'savings_allocation', v_old.id, 'delete',
    format('Operação de poupança anulada (%s): %s MT', v_goal_name, v_old.amount),
    to_jsonb(v_old)
  );

  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- 11. ACTUALIZAR CREATE_TRANSFER (Suporta múltiplas reservas de poupança, dízimo e origem da taxa)
DROP FUNCTION IF EXISTS public.create_transfer(UUID, UUID, NUMERIC, NUMERIC, TEXT, UUID, NUMERIC, DATE, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.create_transfer(
  p_from_account_id UUID,
  p_to_account_id UUID,
  p_amount NUMERIC(14, 2),
  p_fee_amount NUMERIC(14, 2) DEFAULT 0.00,
  p_fee_mode TEXT DEFAULT 'additional',
  p_fee_rule_id UUID DEFAULT NULL,
  p_tithe_reserve_transferred NUMERIC(14, 2) DEFAULT 0.00,
  p_transfer_date DATE DEFAULT CURRENT_DATE,
  p_description TEXT DEFAULT '',
  p_notes TEXT DEFAULT '',
  p_savings_moves JSONB DEFAULT '[]'::jsonb,
  p_fee_reserve_source TEXT DEFAULT 'available',
  p_fee_savings_goal_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amount NUMERIC(14, 2) := ROUND(COALESCE(p_amount, 0), 2);
  v_fee NUMERIC(14, 2) := ROUND(COALESCE(p_fee_amount, 0), 2);
  v_tithe_move NUMERIC(14, 2) := ROUND(COALESCE(p_tithe_reserve_transferred, 0), 2);
  v_fee_source TEXT := COALESCE(NULLIF(p_fee_reserve_source, ''), 'available');
  v_total_debited NUMERIC(14, 2);
  v_net_received NUMERIC(14, 2);
  v_from_name TEXT;
  v_to_name TEXT;
  v_from_tithe NUMERIC(14, 2);
  v_from_savings NUMERIC(14, 2);
  v_from_avail NUMERIC(14, 2);
  v_fee_cat_id UUID;
  v_transfer public.transfers%ROWTYPE;
  v_fee_tx public.transactions%ROWTYPE;
  v_move JSONB;
  v_move_goal_id UUID;
  v_move_amt NUMERIC(14, 2);
  v_savings_move_total NUMERIC(14, 2) := 0.00;
  v_goal_acc_bal NUMERIC(14, 2);
  v_goal_moved_map JSONB := '{}'::jsonb;
  v_fee_goal_moved NUMERIC(14, 2) := 0.00;
  v_fee_goal_acc_bal NUMERIC(14, 2) := 0.00;
  v_goal_name TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF p_from_account_id = p_to_account_id THEN
    RAISE EXCEPTION 'A conta de origem e a conta de destino não podem ser iguais.';
  END IF;
  IF v_amount <= 0 THEN
    RAISE EXCEPTION 'O valor da transferência deve ser superior a zero.';
  END IF;
  IF v_fee < 0 THEN
    RAISE EXCEPTION 'A taxa não pode ser negativa.';
  END IF;
  IF p_fee_mode NOT IN ('additional', 'deducted') THEN
    RAISE EXCEPTION 'Modo de cobrança de taxa inválido.';
  END IF;
  IF p_fee_mode = 'deducted' AND v_fee >= v_amount THEN
    RAISE EXCEPTION 'A taxa retirada do valor da transferência deve ser inferior ao valor transferido.';
  END IF;
  IF v_fee_source NOT IN ('available', 'savings', 'tithe') THEN
    RAISE EXCEPTION 'Origem de cobertura da taxa inválida.';
  END IF;

  SELECT name, tithe_reserved, savings_reserved, available_balance
  INTO v_from_name, v_from_tithe, v_from_savings, v_from_avail
  FROM public.v_account_balances WHERE id = p_from_account_id AND user_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conta de origem inválida.';
  END IF;

  SELECT name INTO v_to_name
  FROM public.financial_accounts WHERE id = p_to_account_id AND user_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conta de destino inválida.';
  END IF;

  IF v_tithe_move < 0 THEN
    RAISE EXCEPTION 'A reserva de dízimo transferida não pode ser negativa.';
  END IF;
  IF v_tithe_move > COALESCE(v_from_tithe, 0) THEN
    RAISE EXCEPTION 'A reserva de dízimo transferida (% MT) excede o dízimo reservado na conta de origem (% MT).', v_tithe_move, COALESCE(v_from_tithe, 0);
  END IF;

  IF p_fee_mode = 'additional' THEN
    v_total_debited := v_amount + v_fee;
    v_net_received := v_amount;
  ELSE
    v_total_debited := v_amount;
    v_net_received := v_amount - v_fee;
  END IF;

  -- Validar movimentações de reservas de poupança
  IF p_savings_moves IS NOT NULL AND jsonb_typeof(p_savings_moves) = 'array' THEN
    FOR v_move IN SELECT * FROM jsonb_array_elements(p_savings_moves) LOOP
      v_move_goal_id := (v_move->>'goal_id')::UUID;
      v_move_amt := ROUND(COALESCE((v_move->>'amount')::NUMERIC, 0), 2);
      IF v_move_amt <= 0 THEN
        CONTINUE;
      END IF;

      SELECT name INTO v_goal_name FROM public.savings_goals WHERE id = v_move_goal_id AND user_id = v_uid;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Objectivo de poupança inválido na transferência de reservas.';
      END IF;

      SELECT COALESCE(SUM(CASE WHEN allocation_type IN ('deposit', 'transfer_in') THEN amount ELSE -amount END), 0)::NUMERIC(14, 2)
      INTO v_goal_acc_bal
      FROM public.savings_allocations
      WHERE user_id = v_uid AND goal_id = v_move_goal_id AND account_id = p_from_account_id;

      v_fee_goal_moved := COALESCE((v_goal_moved_map->>v_move_goal_id::TEXT)::NUMERIC(14, 2), 0.00) + v_move_amt;
      IF v_fee_goal_moved > v_goal_acc_bal THEN
        RAISE EXCEPTION 'A reserva de poupança a transferir para "%" (% MT) excede o valor reservado na conta de origem (% MT).', v_goal_name, v_fee_goal_moved, v_goal_acc_bal;
      END IF;

      v_goal_moved_map := jsonb_set(v_goal_moved_map, ARRAY[v_move_goal_id::TEXT], to_jsonb(v_fee_goal_moved));
      v_savings_move_total := v_savings_move_total + v_move_amt;
    END LOOP;
  END IF;

  IF (v_tithe_move + v_savings_move_total) > v_net_received THEN
    RAISE EXCEPTION 'A soma das reservas transferidas (% MT) não pode exceder o valor recebido no destino (% MT).', (v_tithe_move + v_savings_move_total), v_net_received;
  END IF;

  -- Validação estrita da taxa quando paga a partir de reserva de poupança (sem dupla utilização!)
  IF v_fee > 0 AND v_fee_source = 'savings' THEN
    IF p_fee_savings_goal_id IS NULL THEN
      RAISE EXCEPTION 'Seleccione o objectivo de poupança cuja reserva irá cobrir a taxa de envio.';
    END IF;

    SELECT name INTO v_goal_name FROM public.savings_goals WHERE id = p_fee_savings_goal_id AND user_id = v_uid;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Objectivo de poupança seleccionado para a taxa é inválido.';
    END IF;

    SELECT COALESCE(SUM(CASE WHEN allocation_type IN ('deposit', 'transfer_in') THEN amount ELSE -amount END), 0)::NUMERIC(14, 2)
    INTO v_fee_goal_acc_bal
    FROM public.savings_allocations
    WHERE user_id = v_uid AND goal_id = p_fee_savings_goal_id AND account_id = p_from_account_id;

    v_fee_goal_moved := COALESCE((v_goal_moved_map->>p_fee_savings_goal_id::TEXT)::NUMERIC(14, 2), 0.00);

    IF (v_fee_goal_acc_bal - v_fee_goal_moved) < v_fee THEN
      RAISE EXCEPTION 'A reserva restante de "%" nesta conta (% MT) é insuficiente para cobrir a taxa de % MT sem dupla utilização.', v_goal_name, (v_fee_goal_acc_bal - v_fee_goal_moved), v_fee;
    END IF;
  ELSIF v_fee > 0 AND v_fee_source = 'tithe' THEN
    IF (COALESCE(v_from_tithe, 0) - v_tithe_move) < v_fee THEN
      RAISE EXCEPTION 'A reserva de dízimo restante na origem é insuficiente para cobrir a taxa.';
    END IF;
  END IF;

  INSERT INTO public.transfers (
    user_id, from_account_id, to_account_id, amount, fee_amount, fee_mode,
    fee_rule_id, total_debited, net_received, tithe_reserve_transferred,
    savings_reserve_transferred, fee_reserve_source, fee_savings_goal_id,
    transfer_date, description, notes
  )
  VALUES (
    v_uid, p_from_account_id, p_to_account_id, v_amount, v_fee, p_fee_mode,
    p_fee_rule_id, v_total_debited, v_net_received, v_tithe_move,
    v_savings_move_total, v_fee_source, p_fee_savings_goal_id,
    COALESCE(p_transfer_date, CURRENT_DATE),
    COALESCE(NULLIF(TRIM(p_description), ''), format('Transferência %s → %s', v_from_name, v_to_name)),
    COALESCE(p_notes, '')
  )
  RETURNING * INTO v_transfer;

  -- Mover reservas de poupança entre contas sem alterar o total do objectivo (transfer_out + transfer_in)
  IF p_savings_moves IS NOT NULL AND jsonb_typeof(p_savings_moves) = 'array' THEN
    FOR v_move IN SELECT * FROM jsonb_array_elements(p_savings_moves) LOOP
      v_move_goal_id := (v_move->>'goal_id')::UUID;
      v_move_amt := ROUND(COALESCE((v_move->>'amount')::NUMERIC, 0), 2);
      IF v_move_amt <= 0 THEN
        CONTINUE;
      END IF;

      INSERT INTO public.savings_allocations (
        user_id, goal_id, account_id, allocation_type, amount, allocation_date, notes, transfer_id
      )
      VALUES
        (v_uid, v_move_goal_id, p_from_account_id, 'transfer_out', v_move_amt, v_transfer.transfer_date,
          format('Reserva acompanhada em transferência para %s', v_to_name), v_transfer.id),
        (v_uid, v_move_goal_id, p_to_account_id, 'transfer_in', v_move_amt, v_transfer.transfer_date,
          format('Reserva recebida em transferência de %s', v_from_name), v_transfer.id);
    END LOOP;
  END IF;

  -- Registar taxa > 0 como despesa financeira e, se paga de poupança, deduzir da reserva identificada
  IF v_fee > 0 THEN
    SELECT id INTO v_fee_cat_id
    FROM public.transaction_categories
    WHERE user_id = v_uid AND type = 'expense' AND name = 'Taxas financeiras'
    LIMIT 1;

    IF v_fee_cat_id IS NULL THEN
      INSERT INTO public.transaction_categories (user_id, name, type, icon, color, is_system)
      VALUES (v_uid, 'Taxas financeiras', 'expense', 'receipt', '#64748b', TRUE)
      RETURNING id INTO v_fee_cat_id;
    END IF;

    INSERT INTO public.transactions (
      user_id, account_id, category_id, type, amount, description, notes,
      transaction_date, apply_tithe, transfer_id, is_transfer_fee
    )
    VALUES (
      v_uid, p_from_account_id, v_fee_cat_id, 'expense', v_fee,
      format('Taxa de transferência (%s → %s)', v_from_name, v_to_name),
      COALESCE(p_notes, ''),
      v_transfer.transfer_date, FALSE, v_transfer.id, TRUE
    )
    RETURNING * INTO v_fee_tx;

    IF v_fee_source = 'savings' AND p_fee_savings_goal_id IS NOT NULL THEN
      INSERT INTO public.savings_allocations (
        user_id, goal_id, account_id, allocation_type, amount, allocation_date, notes, transfer_id
      )
      VALUES (
        v_uid, p_fee_savings_goal_id, p_from_account_id, 'withdrawal', v_fee,
        v_transfer.transfer_date,
        format('Taxa de envio (%s → %s) coberta por reserva de poupança', v_from_name, v_to_name),
        v_transfer.id
      );
      PERFORM public.sync_savings_goal_status(p_fee_savings_goal_id, v_uid);
    END IF;
  END IF;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'transfer', v_transfer.id, 'create',
    format('Transferência %s → %s: %s MT (Taxa: %s MT, Recebido: %s MT, Poup. movida: %s MT)',
      v_from_name, v_to_name, v_amount, v_fee, v_net_received, v_savings_move_total
    ),
    jsonb_build_object(
      'transfer', to_jsonb(v_transfer),
      'fee_transaction_id', v_fee_tx.id,
      'savings_moves', COALESCE(p_savings_moves, '[]'::jsonb)
    )
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'transfer', to_jsonb(v_transfer),
    'fee_transaction', CASE WHEN v_fee > 0 THEN to_jsonb(v_fee_tx) ELSE NULL END,
    'savings_reserve_transferred', v_savings_move_total
  );
END;
$$;

-- 12. ACTUALIZAR BACKUP/RESTORE PARA INCLUIR SAVINGS_CATEGORIES E NOVOS CAMPOS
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
    'version', '1.1',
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

CREATE OR REPLACE FUNCTION public.restore_user_backup(
  p_backup_id UUID,
  p_confirm_overwrite BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_rec public.backup_records%ROWTYPE;
  v_snap JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF NOT COALESCE(p_confirm_overwrite, FALSE) THEN
    RAISE EXCEPTION 'É necessária confirmação explícita para substituir os registos financeiros existentes durante o restauro.';
  END IF;

  SELECT * INTO v_rec
  FROM public.backup_records
  WHERE id = p_backup_id AND user_id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cópia de segurança não encontrada.';
  END IF;

  v_snap := v_rec.snapshot_data;

  DELETE FROM public.tithe_payments WHERE user_id = v_uid;
  DELETE FROM public.tithe_reservations WHERE user_id = v_uid;
  DELETE FROM public.savings_allocations WHERE user_id = v_uid;
  DELETE FROM public.savings_goals WHERE user_id = v_uid;
  DELETE FROM public.savings_categories WHERE user_id = v_uid;
  DELETE FROM public.budget_categories WHERE user_id = v_uid;
  DELETE FROM public.monthly_budgets WHERE user_id = v_uid;
  DELETE FROM public.financial_plans WHERE user_id = v_uid;
  DELETE FROM public.transactions WHERE user_id = v_uid;
  DELETE FROM public.recurring_transactions WHERE user_id = v_uid;
  DELETE FROM public.transfers WHERE user_id = v_uid;
  DELETE FROM public.transfer_fee_rules WHERE user_id = v_uid;
  DELETE FROM public.transaction_categories WHERE user_id = v_uid;
  DELETE FROM public.financial_accounts WHERE user_id = v_uid;

  INSERT INTO public.financial_accounts (id, user_id, name, account_type, initial_balance, currency, color, icon, is_active, sort_order, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, x->>'name', x->>'account_type', (x->>'initial_balance')::NUMERIC(14,2), COALESCE(x->>'currency','MT'), COALESCE(x->>'color','#1e3a5f'), COALESCE(x->>'icon','wallet'), COALESCE((x->>'is_active')::BOOLEAN, TRUE), COALESCE((x->>'sort_order')::INT, 0), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'financial_accounts', '[]'::jsonb)) x;

  INSERT INTO public.transaction_categories (id, user_id, name, type, icon, color, is_system, is_active, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, x->>'name', x->>'type', COALESCE(x->>'icon','tag'), COALESCE(x->>'color','#334155'), COALESCE((x->>'is_system')::BOOLEAN, FALSE), COALESCE((x->>'is_active')::BOOLEAN, TRUE), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'transaction_categories', '[]'::jsonb)) x;

  IF jsonb_typeof(v_snap->'savings_categories') = 'array' AND jsonb_array_length(v_snap->'savings_categories') > 0 THEN
    INSERT INTO public.savings_categories (id, user_id, name, icon, color, is_system, created_at)
    SELECT (x->>'id')::UUID, v_uid, x->>'name', COALESCE(x->>'icon','piggy-bank'), COALESCE(x->>'color','#0f766e'), COALESCE((x->>'is_system')::BOOLEAN, FALSE), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW())
    FROM jsonb_array_elements(v_snap->'savings_categories') x;
  END IF;

  INSERT INTO public.transfer_fee_rules (id, user_id, name, from_account_id, to_account_id, from_account_type, to_account_type, min_amount, max_amount, fee_type, fixed_fee, percentage_fee, default_fee_mode, is_active, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, x->>'name', NULLIF(x->>'from_account_id','')::UUID, NULLIF(x->>'to_account_id','')::UUID, NULLIF(x->>'from_account_type',''), NULLIF(x->>'to_account_type',''), COALESCE((x->>'min_amount')::NUMERIC(14,2),0), NULLIF(x->>'max_amount','')::NUMERIC(14,2), COALESCE(x->>'fee_type','fixed'), COALESCE((x->>'fixed_fee')::NUMERIC(14,2),0), COALESCE((x->>'percentage_fee')::NUMERIC(6,4),0), COALESCE(x->>'default_fee_mode','additional'), COALESCE((x->>'is_active')::BOOLEAN, TRUE), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'transfer_fee_rules', '[]'::jsonb)) x;

  INSERT INTO public.savings_goals (id, user_id, name, category, start_date, status, target_amount, target_date, description, icon, color, is_active, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, x->>'name', COALESCE(x->>'category','Objectivos pessoais'), COALESCE(NULLIF(x->>'start_date','')::DATE, CURRENT_DATE), COALESCE(x->>'status','active'), (x->>'target_amount')::NUMERIC(14,2), NULLIF(x->>'target_date','')::DATE, COALESCE(x->>'description',''), COALESCE(x->>'icon','piggy-bank'), COALESCE(x->>'color','#0f766e'), COALESCE((x->>'is_active')::BOOLEAN, TRUE), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'savings_goals', '[]'::jsonb)) x;

  INSERT INTO public.transfers (id, user_id, from_account_id, to_account_id, amount, fee_amount, fee_mode, fee_rule_id, total_debited, net_received, tithe_reserve_transferred, savings_reserve_transferred, fee_reserve_source, fee_savings_goal_id, transfer_date, description, notes, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, (x->>'from_account_id')::UUID, (x->>'to_account_id')::UUID, (x->>'amount')::NUMERIC(14,2), COALESCE((x->>'fee_amount')::NUMERIC(14,2),0), COALESCE(x->>'fee_mode','additional'), NULLIF(x->>'fee_rule_id','')::UUID, (x->>'total_debited')::NUMERIC(14,2), (x->>'net_received')::NUMERIC(14,2), COALESCE((x->>'tithe_reserve_transferred')::NUMERIC(14,2),0), COALESCE((x->>'savings_reserve_transferred')::NUMERIC(14,2),0), COALESCE(x->>'fee_reserve_source','available'), NULLIF(x->>'fee_savings_goal_id','')::UUID, (x->>'transfer_date')::DATE, COALESCE(x->>'description',''), COALESCE(x->>'notes',''), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'transfers', '[]'::jsonb)) x;

  INSERT INTO public.recurring_transactions (id, user_id, type, account_id, category_id, amount, description, notes, apply_tithe, frequency, next_due_date, last_confirmed_date, is_active, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, x->>'type', (x->>'account_id')::UUID, NULLIF(x->>'category_id','')::UUID, (x->>'amount')::NUMERIC(14,2), COALESCE(x->>'description',''), COALESCE(x->>'notes',''), COALESCE((x->>'apply_tithe')::BOOLEAN, TRUE), x->>'frequency', (x->>'next_due_date')::DATE, NULLIF(x->>'last_confirmed_date','')::DATE, COALESCE((x->>'is_active')::BOOLEAN, TRUE), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'recurring_transactions', '[]'::jsonb)) x;

  INSERT INTO public.transactions (id, user_id, account_id, category_id, type, amount, description, notes, transaction_date, apply_tithe, transfer_id, is_transfer_fee, recurring_id, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, (x->>'account_id')::UUID, NULLIF(x->>'category_id','')::UUID, x->>'type', (x->>'amount')::NUMERIC(14,2), COALESCE(x->>'description',''), COALESCE(x->>'notes',''), (x->>'transaction_date')::DATE, COALESCE((x->>'apply_tithe')::BOOLEAN, FALSE), NULLIF(x->>'transfer_id','')::UUID, COALESCE((x->>'is_transfer_fee')::BOOLEAN, FALSE), NULLIF(x->>'recurring_id','')::UUID, COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'transactions', '[]'::jsonb)) x;

  INSERT INTO public.tithe_reservations (id, user_id, transaction_id, account_id, base_amount, tithe_rate, reserved_amount, status, notes, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, NULLIF(x->>'transaction_id','')::UUID, (x->>'account_id')::UUID, (x->>'base_amount')::NUMERIC(14,2), COALESCE((x->>'tithe_rate')::NUMERIC(5,4),0.1000), (x->>'reserved_amount')::NUMERIC(14,2), COALESCE(x->>'status','active'), COALESCE(x->>'notes',''), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'tithe_reservations', '[]'::jsonb)) x;

  INSERT INTO public.tithe_payments (id, user_id, account_id, reserve_account_id, transaction_id, amount, payment_date, notes, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, (x->>'account_id')::UUID, (x->>'reserve_account_id')::UUID, NULLIF(x->>'transaction_id','')::UUID, (x->>'amount')::NUMERIC(14,2), (x->>'payment_date')::DATE, COALESCE(x->>'notes',''), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'tithe_payments', '[]'::jsonb)) x;

  INSERT INTO public.savings_allocations (id, user_id, goal_id, account_id, allocation_type, amount, allocation_date, notes, transfer_id, created_at)
  SELECT (x->>'id')::UUID, v_uid, (x->>'goal_id')::UUID, (x->>'account_id')::UUID, x->>'allocation_type', (x->>'amount')::NUMERIC(14,2), (x->>'allocation_date')::DATE, COALESCE(x->>'notes',''), NULLIF(x->>'transfer_id','')::UUID, COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW())
  FROM jsonb_array_elements(COALESCE(v_snap->'savings_allocations', '[]'::jsonb)) x;

  INSERT INTO public.monthly_budgets (id, user_id, year, month, total_limit, notes, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, (x->>'year')::INT, (x->>'month')::INT, COALESCE((x->>'total_limit')::NUMERIC(14,2),0), COALESCE(x->>'notes',''), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'monthly_budgets', '[]'::jsonb)) x;

  INSERT INTO public.budget_categories (id, user_id, monthly_budget_id, category_id, limit_amount, alert_80_sent, alert_100_sent, alert_exceeded_sent, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, (x->>'monthly_budget_id')::UUID, (x->>'category_id')::UUID, (x->>'limit_amount')::NUMERIC(14,2), COALESCE((x->>'alert_80_sent')::BOOLEAN,FALSE), COALESCE((x->>'alert_100_sent')::BOOLEAN,FALSE), COALESCE((x->>'alert_exceeded_sent')::BOOLEAN,FALSE), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'budget_categories', '[]'::jsonb)) x;

  INSERT INTO public.financial_plans (id, user_id, year, month, expected_income, planned_tithe, planned_savings, planned_expenses, notes, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, (x->>'year')::INT, (x->>'month')::INT, COALESCE((x->>'expected_income')::NUMERIC(14,2),0), COALESCE((x->>'planned_tithe')::NUMERIC(14,2),0), COALESCE((x->>'planned_savings')::NUMERIC(14,2),0), COALESCE((x->>'planned_expenses')::NUMERIC(14,2),0), COALESCE(x->>'notes',''), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'financial_plans', '[]'::jsonb)) x;

  UPDATE public.backup_records SET status = 'restored' WHERE id = p_backup_id AND user_id = v_uid;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'backup', p_backup_id, 'restore',
    format('Dados restaurados a partir da cópia %s', v_rec.file_name),
    jsonb_build_object('backup_id', p_backup_id, 'file_name', v_rec.file_name)
  );

  RETURN jsonb_build_object('ok', TRUE, 'restored_file', v_rec.file_name);
END;
$$;
