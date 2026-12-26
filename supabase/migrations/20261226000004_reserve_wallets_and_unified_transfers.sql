-- ============================================================================
-- MIGRATION 004: Carteiras de Reservas, Reservas Gerais, Metas com Carteira
--                Preferencial, Dízimo em Carteira Própria e Retiradas com
--                Transferência Real e Taxas Unificadas
-- ============================================================================

-- 1. CARTEIRAS DE RESERVA EM FINANCIAL_ACCOUNTS
ALTER TABLE public.financial_accounts
  ADD COLUMN IF NOT EXISTS is_reserve_wallet BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS reserve_purpose TEXT NOT NULL DEFAULT 'none';

ALTER TABLE public.financial_accounts DROP CONSTRAINT IF EXISTS chk_financial_accounts_reserve_purpose;
ALTER TABLE public.financial_accounts
  ADD CONSTRAINT chk_financial_accounts_reserve_purpose
  CHECK (reserve_purpose IN ('none', 'general', 'savings', 'tithe', 'emergency'));

-- 2. PREFERÊNCIAS DE CARTEIRAS DE RESERVA E DÍZIMO EM USER_SETTINGS
ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS default_savings_reserve_account_id UUID REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS default_tithe_reserve_account_id UUID REFERENCES public.financial_accounts(id) ON DELETE SET NULL;

-- 3. CARTEIRA PREFERENCIAL E CONTRIBUIÇÃO MENSAL PLANEADA EM SAVINGS_GOALS
ALTER TABLE public.savings_goals
  ADD COLUMN IF NOT EXISTS default_account_id UUID REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS planned_monthly_contribution NUMERIC(14, 2) NOT NULL DEFAULT 0.00;

ALTER TABLE public.savings_goals DROP CONSTRAINT IF EXISTS chk_savings_goals_planned_monthly;
ALTER TABLE public.savings_goals
  ADD CONSTRAINT chk_savings_goals_planned_monthly
  CHECK (planned_monthly_contribution >= 0);

-- 4. FINALIDADE E IDEMPOTÊNCIA EM TRANSFERS
ALTER TABLE public.transfers
  ADD COLUMN IF NOT EXISTS transfer_purpose TEXT NOT NULL DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS savings_goal_id UUID REFERENCES public.savings_goals(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS other_reserve_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS other_reserve_transferred NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

ALTER TABLE public.transfers DROP CONSTRAINT IF EXISTS chk_transfers_purpose;
ALTER TABLE public.transfers
  ADD CONSTRAINT chk_transfers_purpose
  CHECK (transfer_purpose IN ('normal', 'savings', 'tithe', 'other_reserve'));

ALTER TABLE public.transfers DROP CONSTRAINT IF EXISTS chk_transfers_other_reserve_nonneg;
ALTER TABLE public.transfers
  ADD CONSTRAINT chk_transfers_other_reserve_nonneg
  CHECK (other_reserve_transferred >= 0);

CREATE UNIQUE INDEX IF NOT EXISTS uq_transfers_idempotency
  ON public.transfers(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 5. TABELA DE OUTRAS RESERVAS ASSOCIADAS ÀS CARTEIRAS REAIS
CREATE TABLE IF NOT EXISTS public.other_reserve_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  reserve_name TEXT NOT NULL DEFAULT 'Reserva Financeira',
  allocation_type TEXT NOT NULL CHECK (allocation_type IN ('deposit', 'withdrawal', 'transfer_out', 'transfer_in')),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  allocation_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT NOT NULL DEFAULT '',
  transfer_id UUID REFERENCES public.transfers(id) ON DELETE CASCADE,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_other_reserve_allocations_user_acc
  ON public.other_reserve_allocations(user_id, account_id, reserve_name);

CREATE INDEX IF NOT EXISTS idx_other_reserve_allocations_transfer
  ON public.other_reserve_allocations(transfer_id)
  WHERE transfer_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_other_reserve_allocations_idempotency
  ON public.other_reserve_allocations(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

DROP TRIGGER IF EXISTS trg_other_reserve_allocations_updated_at ON public.other_reserve_allocations;
CREATE TRIGGER trg_other_reserve_allocations_updated_at
  BEFORE UPDATE ON public.other_reserve_allocations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.other_reserve_allocations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "other_reserve_allocations_select_own" ON public.other_reserve_allocations;
DROP POLICY IF EXISTS "other_reserve_allocations_insert_own" ON public.other_reserve_allocations;
DROP POLICY IF EXISTS "other_reserve_allocations_update_own" ON public.other_reserve_allocations;
DROP POLICY IF EXISTS "other_reserve_allocations_delete_own" ON public.other_reserve_allocations;

CREATE POLICY "other_reserve_allocations_select_own"
  ON public.other_reserve_allocations FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "other_reserve_allocations_insert_own"
  ON public.other_reserve_allocations FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "other_reserve_allocations_update_own"
  ON public.other_reserve_allocations FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "other_reserve_allocations_delete_own"
  ON public.other_reserve_allocations FOR DELETE USING (auth.uid() = user_id);

-- 6. VISTAS ACTUALIZADAS (Preservam colunas anteriores + adicionam carteiras de reservas e outras reservas)
DROP VIEW IF EXISTS public.v_account_balances;
CREATE VIEW public.v_account_balances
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
),
oth_res AS (
  SELECT
    account_id,
    COALESCE(
      SUM(CASE WHEN allocation_type IN ('deposit', 'transfer_in') THEN amount ELSE -amount END),
      0
    )::NUMERIC(14, 2) AS net_other_reserved
  FROM public.other_reserve_allocations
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
    - GREATEST(0::NUMERIC(14, 2), COALESCE(ores.net_other_reserved, 0))
  )::NUMERIC(14, 2) AS available_balance,
  a.is_reserve_wallet,
  a.reserve_purpose,
  GREATEST(0::NUMERIC(14, 2), COALESCE(ores.net_other_reserved, 0))::NUMERIC(14, 2) AS other_reserved
FROM public.financial_accounts a
LEFT JOIN tx_agg tx ON tx.account_id = a.id
LEFT JOIN tr_in ti ON ti.account_id = a.id
LEFT JOIN tr_out to_ ON to_.account_id = a.id
LEFT JOIN tithe_res tr ON tr.account_id = a.id
LEFT JOIN tithe_pay_res tpr ON tpr.account_id = a.id
LEFT JOIN sav_res sr ON sr.account_id = a.id
LEFT JOIN oth_res ores ON ores.account_id = a.id;

-- Vista de objectivos de poupança com carteira preferencial e contribuição mensal planeada/realizada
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
  )::NUMERIC(14, 2) AS remaining_amount,
  g.default_account_id,
  g.planned_monthly_contribution,
  COALESCE(
    SUM(
      CASE
        WHEN sa.allocation_type = 'deposit'
          AND date_trunc('month', sa.allocation_date) = date_trunc('month', CURRENT_DATE)
        THEN sa.amount
        ELSE 0
      END
    ),
    0
  )::NUMERIC(14, 2) AS current_month_contributed
FROM public.savings_goals g
LEFT JOIN public.savings_allocations sa ON sa.goal_id = g.id
GROUP BY g.id;

-- Vista de outras reservas agrupadas por carteira e nome
CREATE OR REPLACE VIEW public.v_other_reserve_balances
WITH (security_invoker = true) AS
SELECT
  o.user_id,
  o.account_id,
  fa.name AS account_name,
  fa.color AS account_color,
  o.reserve_name,
  COALESCE(
    SUM(CASE WHEN o.allocation_type IN ('deposit', 'transfer_in') THEN o.amount ELSE -o.amount END),
    0
  )::NUMERIC(14, 2) AS reserved_amount
FROM public.other_reserve_allocations o
JOIN public.financial_accounts fa ON fa.id = o.account_id
GROUP BY o.user_id, o.account_id, fa.name, fa.color, o.reserve_name
HAVING COALESCE(
  SUM(CASE WHEN o.allocation_type IN ('deposit', 'transfer_in') THEN o.amount ELSE -o.amount END),
  0
) > 0;

-- 7. FUNÇÕES ATÓMICAS PARA OUTRAS RESERVAS (mesma carteira ou via transferência)
CREATE OR REPLACE FUNCTION public.record_other_reserve_allocation(
  p_account_id UUID,
  p_reserve_name TEXT,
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
  v_rname TEXT := COALESCE(NULLIF(TRIM(p_reserve_name), ''), 'Reserva Financeira');
  v_acc_name TEXT;
  v_acc_avail NUMERIC(14, 2);
  v_cur_res NUMERIC(14, 2);
  v_row public.other_reserve_allocations%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF p_allocation_type NOT IN ('deposit', 'withdrawal') THEN
    RAISE EXCEPTION 'Tipo de operação inválido.';
  END IF;
  IF v_amount <= 0 THEN
    RAISE EXCEPTION 'O valor deve ser superior a zero.';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_row
    FROM public.other_reserve_allocations
    WHERE user_id = v_uid AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', TRUE, 'allocation', to_jsonb(v_row), 'idempotent_replay', TRUE);
    END IF;
  END IF;

  SELECT name, available_balance INTO v_acc_name, v_acc_avail
  FROM public.v_account_balances WHERE id = p_account_id AND user_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Carteira inválida.';
  END IF;

  IF p_allocation_type = 'deposit' THEN
    IF v_amount > COALESCE(v_acc_avail, 0) THEN
      RAISE EXCEPTION 'Saldo disponível insuficiente em % (% MT disponíveis). Não é possível reservar dinheiro já utilizado ou reservado.', v_acc_name, COALESCE(v_acc_avail, 0);
    END IF;
  ELSE
    SELECT COALESCE(SUM(CASE WHEN allocation_type IN ('deposit', 'transfer_in') THEN amount ELSE -amount END), 0)::NUMERIC(14, 2)
    INTO v_cur_res
    FROM public.other_reserve_allocations
    WHERE user_id = v_uid AND account_id = p_account_id AND reserve_name = v_rname;

    IF v_amount > v_cur_res THEN
      RAISE EXCEPTION 'O valor a retirar (% MT) excede o saldo desta reserva na carteira % (% MT).', v_amount, v_acc_name, v_cur_res;
    END IF;
  END IF;

  INSERT INTO public.other_reserve_allocations (
    user_id, account_id, reserve_name, allocation_type, amount, allocation_date, notes, idempotency_key
  )
  VALUES (
    v_uid, p_account_id, v_rname, p_allocation_type, v_amount,
    COALESCE(p_allocation_date, CURRENT_DATE), COALESCE(p_notes, ''), p_idempotency_key
  )
  RETURNING * INTO v_row;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'other_reserve', v_row.id, 'create',
    format('%s de reserva "%s" (%s): %s MT',
      CASE WHEN p_allocation_type = 'deposit' THEN 'Reserva' ELSE 'Retirada' END,
      v_rname, v_acc_name, v_amount
    ),
    to_jsonb(v_row)
  );

  RETURN jsonb_build_object('ok', TRUE, 'allocation', to_jsonb(v_row));
END;
$$;

-- 8. ACTUALIZAR CREATE_TRANSFER (Unificado: normal, poupança para carteira destino, dízimo para carteira própria, outras reservas)
DROP FUNCTION IF EXISTS public.create_transfer(UUID, UUID, NUMERIC, NUMERIC, TEXT, UUID, NUMERIC, DATE, TEXT, TEXT, JSONB, TEXT, UUID);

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
  p_fee_savings_goal_id UUID DEFAULT NULL,
  p_transfer_purpose TEXT DEFAULT 'normal',
  p_savings_goal_id UUID DEFAULT NULL,
  p_other_reserve_name TEXT DEFAULT '',
  p_other_reserve_moves JSONB DEFAULT '[]'::jsonb,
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
  v_fee NUMERIC(14, 2) := ROUND(COALESCE(p_fee_amount, 0), 2);
  v_tithe_move NUMERIC(14, 2) := ROUND(COALESCE(p_tithe_reserve_transferred, 0), 2);
  v_fee_source TEXT := COALESCE(NULLIF(p_fee_reserve_source, ''), 'available');
  v_purpose TEXT := COALESCE(NULLIF(p_transfer_purpose, ''), 'normal');
  v_other_name TEXT := COALESCE(NULLIF(TRIM(p_other_reserve_name), ''), 'Reserva Financeira');
  v_total_debited NUMERIC(14, 2);
  v_net_received NUMERIC(14, 2);
  v_from_name TEXT;
  v_to_name TEXT;
  v_from_tithe NUMERIC(14, 2);
  v_from_savings NUMERIC(14, 2);
  v_from_other NUMERIC(14, 2);
  v_from_avail NUMERIC(14, 2);
  v_fee_cat_id UUID;
  v_transfer public.transfers%ROWTYPE;
  v_fee_tx public.transactions%ROWTYPE;
  v_move JSONB;
  v_move_goal_id UUID;
  v_move_rname TEXT;
  v_move_amt NUMERIC(14, 2);
  v_savings_move_total NUMERIC(14, 2) := 0.00;
  v_other_move_total NUMERIC(14, 2) := 0.00;
  v_goal_acc_bal NUMERIC(14, 2);
  v_other_acc_bal NUMERIC(14, 2);
  v_goal_moved_map JSONB := '{}'::jsonb;
  v_other_moved_map JSONB := '{}'::jsonb;
  v_fee_goal_moved NUMERIC(14, 2) := 0.00;
  v_fee_goal_acc_bal NUMERIC(14, 2) := 0.00;
  v_goal_name TEXT;
  v_new_reserve_to_assign NUMERIC(14, 2) := 0.00;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;

  -- Protecção contra duplicação por chave de idempotência
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_transfer
    FROM public.transfers
    WHERE user_id = v_uid AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', TRUE, 'transfer', to_jsonb(v_transfer), 'idempotent_replay', TRUE);
    END IF;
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
  IF v_purpose NOT IN ('normal', 'savings', 'tithe', 'other_reserve') THEN
    RAISE EXCEPTION 'Finalidade de transferência inválida.';
  END IF;

  SELECT name, tithe_reserved, savings_reserved, other_reserved, available_balance
  INTO v_from_name, v_from_tithe, v_from_savings, v_from_other, v_from_avail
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

  -- Validar movimentações de reservas de poupança já existentes na origem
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

  -- Validar movimentações de outras reservas já existentes na origem
  IF p_other_reserve_moves IS NOT NULL AND jsonb_typeof(p_other_reserve_moves) = 'array' THEN
    FOR v_move IN SELECT * FROM jsonb_array_elements(p_other_reserve_moves) LOOP
      v_move_rname := COALESCE(NULLIF(TRIM(v_move->>'reserve_name'), ''), 'Reserva Financeira');
      v_move_amt := ROUND(COALESCE((v_move->>'amount')::NUMERIC, 0), 2);
      IF v_move_amt <= 0 THEN
        CONTINUE;
      END IF;

      SELECT COALESCE(SUM(CASE WHEN allocation_type IN ('deposit', 'transfer_in') THEN amount ELSE -amount END), 0)::NUMERIC(14, 2)
      INTO v_other_acc_bal
      FROM public.other_reserve_allocations
      WHERE user_id = v_uid AND account_id = p_from_account_id AND reserve_name = v_move_rname;

      v_fee_goal_moved := COALESCE((v_other_moved_map->>v_move_rname)::NUMERIC(14, 2), 0.00) + v_move_amt;
      IF v_fee_goal_moved > v_other_acc_bal THEN
        RAISE EXCEPTION 'A outra reserva "%" (% MT) excede o reservado na origem (% MT).', v_move_rname, v_fee_goal_moved, v_other_acc_bal;
      END IF;

      v_other_moved_map := jsonb_set(v_other_moved_map, ARRAY[v_move_rname], to_jsonb(v_fee_goal_moved));
      v_other_move_total := v_other_move_total + v_move_amt;
    END LOOP;
  END IF;

  IF (v_tithe_move + v_savings_move_total + v_other_move_total) > v_net_received THEN
    RAISE EXCEPTION 'A soma das reservas transferidas (% MT) não pode exceder o valor recebido no destino (% MT).', (v_tithe_move + v_savings_move_total + v_other_move_total), v_net_received;
  END IF;

  -- Caso especial: transferência para RESERVAR para um objectivo ou outra reserva na carteira de destino
  IF v_purpose = 'savings' AND p_savings_goal_id IS NOT NULL THEN
    SELECT name INTO v_goal_name FROM public.savings_goals WHERE id = p_savings_goal_id AND user_id = v_uid FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Objectivo de poupança de destino inválido.';
    END IF;
    v_new_reserve_to_assign := v_net_received - v_tithe_move - v_savings_move_total - v_other_move_total;
    IF v_new_reserve_to_assign <= 0 THEN
      RAISE EXCEPTION 'O valor líquido recebido para o objectivo deve ser superior a zero.';
    END IF;
    -- Nunca reservar dinheiro já reservado noutro objectivo/dízimo na carteira de origem
    IF v_new_reserve_to_assign > COALESCE(v_from_avail, 0) THEN
      RAISE EXCEPTION 'Saldo disponível insuficiente em % (% MT disponíveis) para criar uma nova reserva de poupança de % MT.', v_from_name, COALESCE(v_from_avail, 0), v_new_reserve_to_assign;
    END IF;
  ELSIF v_purpose = 'other_reserve' THEN
    v_new_reserve_to_assign := v_net_received - v_tithe_move - v_savings_move_total - v_other_move_total;
    IF v_new_reserve_to_assign <= 0 THEN
      RAISE EXCEPTION 'O valor líquido recebido para a reserva deve ser superior a zero.';
    END IF;
    IF v_new_reserve_to_assign > COALESCE(v_from_avail, 0) THEN
      RAISE EXCEPTION 'Saldo disponível insuficiente em % (% MT disponíveis) para reservar % MT.', v_from_name, COALESCE(v_from_avail, 0), v_new_reserve_to_assign;
    END IF;
  END IF;

  -- Validação estrita da taxa quando paga a partir de reserva de poupança ou dízimo (sem dupla utilização!)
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
    savings_reserve_transferred, other_reserve_transferred,
    fee_reserve_source, fee_savings_goal_id,
    transfer_purpose, savings_goal_id, other_reserve_name, idempotency_key,
    transfer_date, description, notes
  )
  VALUES (
    v_uid, p_from_account_id, p_to_account_id, v_amount, v_fee, p_fee_mode,
    p_fee_rule_id, v_total_debited, v_net_received, v_tithe_move,
    v_savings_move_total + CASE WHEN v_purpose = 'savings' AND p_savings_goal_id IS NOT NULL THEN v_new_reserve_to_assign ELSE 0 END,
    v_other_move_total + CASE WHEN v_purpose = 'other_reserve' THEN v_new_reserve_to_assign ELSE 0 END,
    v_fee_source, p_fee_savings_goal_id,
    v_purpose, CASE WHEN v_purpose = 'savings' THEN p_savings_goal_id ELSE NULL END,
    CASE WHEN v_purpose = 'other_reserve' THEN v_other_name ELSE '' END,
    p_idempotency_key,
    COALESCE(p_transfer_date, CURRENT_DATE),
    COALESCE(NULLIF(TRIM(p_description), ''), format('Transferência %s → %s', v_from_name, v_to_name)),
    COALESCE(p_notes, '')
  )
  RETURNING * INTO v_transfer;

  -- Mover reservas de poupança existentes entre carteiras (mantém acumulado, actualiza localização)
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

  -- Mover outras reservas existentes entre carteiras
  IF p_other_reserve_moves IS NOT NULL AND jsonb_typeof(p_other_reserve_moves) = 'array' THEN
    FOR v_move IN SELECT * FROM jsonb_array_elements(p_other_reserve_moves) LOOP
      v_move_rname := COALESCE(NULLIF(TRIM(v_move->>'reserve_name'), ''), 'Reserva Financeira');
      v_move_amt := ROUND(COALESCE((v_move->>'amount')::NUMERIC, 0), 2);
      IF v_move_amt <= 0 THEN
        CONTINUE;
      END IF;

      INSERT INTO public.other_reserve_allocations (
        user_id, account_id, reserve_name, allocation_type, amount, allocation_date, notes, transfer_id
      )
      VALUES
        (v_uid, p_from_account_id, v_move_rname, 'transfer_out', v_move_amt, v_transfer.transfer_date,
          format('Reserva transferida para %s', v_to_name), v_transfer.id),
        (v_uid, p_to_account_id, v_move_rname, 'transfer_in', v_move_amt, v_transfer.transfer_date,
          format('Reserva recebida de %s', v_from_name), v_transfer.id);
    END LOOP;
  END IF;

  -- Nova reserva para objectivo de poupança na carteira de destino (sem dupla dedução na origem!)
  IF v_purpose = 'savings' AND p_savings_goal_id IS NOT NULL AND v_new_reserve_to_assign > 0 THEN
    INSERT INTO public.savings_allocations (
      user_id, goal_id, account_id, allocation_type, amount, allocation_date, notes, transfer_id
    )
    VALUES (
      v_uid, p_savings_goal_id, p_to_account_id, 'deposit', v_new_reserve_to_assign,
      v_transfer.transfer_date,
      COALESCE(NULLIF(TRIM(p_description), ''), format('Reservado via transferência de %s', v_from_name)),
      v_transfer.id
    );
    PERFORM public.sync_savings_goal_status(p_savings_goal_id, v_uid);
  ELSIF v_purpose = 'other_reserve' AND v_new_reserve_to_assign > 0 THEN
    INSERT INTO public.other_reserve_allocations (
      user_id, account_id, reserve_name, allocation_type, amount, allocation_date, notes, transfer_id
    )
    VALUES (
      v_uid, p_to_account_id, v_other_name, 'deposit', v_new_reserve_to_assign,
      v_transfer.transfer_date,
      COALESCE(NULLIF(TRIM(p_description), ''), format('Reservado via transferência de %s', v_from_name)),
      v_transfer.id
    );
  END IF;

  -- Registar taxa > 0 como despesa financeira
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
    format('Transferência (%s) %s → %s: %s MT (Taxa: %s MT, Recebido: %s MT)',
      v_purpose, v_from_name, v_to_name, v_amount, v_fee, v_net_received
    ),
    jsonb_build_object(
      'transfer', to_jsonb(v_transfer),
      'fee_transaction_id', v_fee_tx.id
    )
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'transfer', to_jsonb(v_transfer),
    'fee_transaction', CASE WHEN v_fee > 0 THEN to_jsonb(v_fee_tx) ELSE NULL END,
    'net_received', v_net_received,
    'reserved_assigned', v_new_reserve_to_assign
  );
END;
$$;

-- 9. RETIRAR DA RESERVA DE POUPANÇA (mesma carteira OU com transferência real e taxas para outra carteira)
CREATE OR REPLACE FUNCTION public.withdraw_savings_with_transfer(
  p_goal_id UUID,
  p_from_account_id UUID,
  p_to_account_id UUID,
  p_amount NUMERIC(14, 2),
  p_fee_amount NUMERIC(14, 2) DEFAULT 0.00,
  p_fee_mode TEXT DEFAULT 'additional',
  p_fee_rule_id UUID DEFAULT NULL,
  p_fee_reserve_source TEXT DEFAULT 'available',
  p_withdrawal_date DATE DEFAULT CURRENT_DATE,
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
  v_fee NUMERIC(14, 2) := ROUND(COALESCE(p_fee_amount, 0), 2);
  v_fee_source TEXT := COALESCE(NULLIF(p_fee_reserve_source, ''), 'available');
  v_goal public.savings_goals%ROWTYPE;
  v_from_name TEXT;
  v_from_avail NUMERIC(14, 2);
  v_to_name TEXT;
  v_goal_acc_bal NUMERIC(14, 2);
  v_total_goal_withdrawal NUMERIC(14, 2);
  v_total_debited NUMERIC(14, 2);
  v_net_received NUMERIC(14, 2);
  v_transfer public.transfers%ROWTYPE;
  v_alloc public.savings_allocations%ROWTYPE;
  v_fee_tx public.transactions%ROWTYPE;
  v_fee_cat_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF v_amount <= 0 THEN
    RAISE EXCEPTION 'O valor a retirar deve ser superior a zero.';
  END IF;
  IF v_fee < 0 THEN
    RAISE EXCEPTION 'A taxa não pode ser negativa.';
  END IF;
  IF p_fee_mode NOT IN ('additional', 'deducted') THEN
    RAISE EXCEPTION 'Modo de taxa inválido.';
  END IF;
  IF v_fee_source NOT IN ('available', 'savings') THEN
    RAISE EXCEPTION 'Origem da taxa inválida.';
  END IF;

  -- Idempotência
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_alloc
    FROM public.savings_allocations
    WHERE user_id = v_uid AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', TRUE, 'allocation', to_jsonb(v_alloc), 'idempotent_replay', TRUE);
    END IF;
  END IF;

  SELECT * INTO v_goal FROM public.savings_goals WHERE id = p_goal_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Objectivo de poupança não encontrado.';
  END IF;

  SELECT name, available_balance INTO v_from_name, v_from_avail
  FROM public.v_account_balances WHERE id = p_from_account_id AND user_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Carteira onde a reserva está guardada é inválida.';
  END IF;

  SELECT COALESCE(SUM(CASE WHEN allocation_type IN ('deposit', 'transfer_in') THEN amount ELSE -amount END), 0)::NUMERIC(14, 2)
  INTO v_goal_acc_bal
  FROM public.savings_allocations
  WHERE user_id = v_uid AND goal_id = p_goal_id AND account_id = p_from_account_id;

  IF v_amount > v_goal_acc_bal THEN
    RAISE EXCEPTION 'O valor a retirar (% MT) excede o saldo reservado para "%" em % (% MT).', v_amount, v_goal.name, v_from_name, v_goal_acc_bal;
  END IF;

  -- Caso 1: mesma carteira (liberta reserva virtual sem criar transferência)
  IF p_to_account_id IS NULL OR p_from_account_id = p_to_account_id THEN
    INSERT INTO public.savings_allocations (
      user_id, goal_id, account_id, allocation_type, amount, allocation_date, notes, idempotency_key
    )
    VALUES (
      v_uid, p_goal_id, p_from_account_id, 'withdrawal', v_amount,
      COALESCE(p_withdrawal_date, CURRENT_DATE), COALESCE(p_notes, ''), p_idempotency_key
    )
    RETURNING * INTO v_alloc;

    PERFORM public.sync_savings_goal_status(p_goal_id, v_uid);

    INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
    VALUES (
      v_uid, 'savings_allocation', v_alloc.id, 'create',
      format('Levantamento da reserva (%s — %s): %s MT', v_goal.name, v_from_name, v_amount),
      to_jsonb(v_alloc)
    );

    RETURN jsonb_build_object('ok', TRUE, 'allocation', to_jsonb(v_alloc), 'transfer', NULL, 'net_received', v_amount);
  END IF;

  -- Caso 2: carteiras diferentes -> retirar da reserva e transferir fisicamente com ou sem taxa
  SELECT name INTO v_to_name FROM public.financial_accounts WHERE id = p_to_account_id AND user_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Carteira de destino inválida.';
  END IF;

  IF p_fee_mode = 'deducted' AND v_fee >= v_amount THEN
    RAISE EXCEPTION 'A taxa descontada do levantamento deve ser inferior ao valor retirado.';
  END IF;

  IF p_fee_mode = 'additional' THEN
    v_total_debited := v_amount + v_fee;
    v_net_received := v_amount;
    IF v_fee > 0 AND v_fee_source = 'savings' THEN
      v_total_goal_withdrawal := v_amount + v_fee;
      IF v_total_goal_withdrawal > v_goal_acc_bal THEN
        RAISE EXCEPTION 'O levantamento + taxa (% MT) excede o saldo reservado de "%" em % (% MT).', v_total_goal_withdrawal, v_goal.name, v_from_name, v_goal_acc_bal;
      END IF;
    ELSE
      v_total_goal_withdrawal := v_amount;
    END IF;
  ELSE
    v_total_debited := v_amount;
    v_net_received := v_amount - v_fee;
    v_total_goal_withdrawal := v_amount;
  END IF;

  INSERT INTO public.transfers (
    user_id, from_account_id, to_account_id, amount, fee_amount, fee_mode,
    fee_rule_id, total_debited, net_received,
    fee_reserve_source, fee_savings_goal_id,
    transfer_purpose, savings_goal_id,
    transfer_date, description, notes
  )
  VALUES (
    v_uid, p_from_account_id, p_to_account_id, v_amount, v_fee, p_fee_mode,
    p_fee_rule_id, v_total_debited, v_net_received,
    CASE WHEN v_fee > 0 THEN v_fee_source ELSE 'available' END,
    CASE WHEN v_fee > 0 AND v_fee_source = 'savings' THEN p_goal_id ELSE NULL END,
    'normal', p_goal_id,
    COALESCE(p_withdrawal_date, CURRENT_DATE),
    format('Levantamento de "%s" (%s → %s)', v_goal.name, v_from_name, v_to_name),
    COALESCE(p_notes, '')
  )
  RETURNING * INTO v_transfer;

  INSERT INTO public.savings_allocations (
    user_id, goal_id, account_id, allocation_type, amount, allocation_date, notes, transfer_id, idempotency_key
  )
  VALUES (
    v_uid, p_goal_id, p_from_account_id, 'withdrawal', v_total_goal_withdrawal,
    v_transfer.transfer_date,
    COALESCE(NULLIF(TRIM(p_notes), ''), format('Retirada transferida para %s', v_to_name)),
    v_transfer.id,
    p_idempotency_key
  )
  RETURNING * INTO v_alloc;

  PERFORM public.sync_savings_goal_status(p_goal_id, v_uid);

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
      format('Taxa de levantamento/transferência (%s → %s)', v_from_name, v_to_name),
      COALESCE(p_notes, ''),
      v_transfer.transfer_date, FALSE, v_transfer.id, TRUE
    )
    RETURNING * INTO v_fee_tx;
  END IF;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'savings_allocation', v_alloc.id, 'create',
    format('Levantamento com transferência (%s: %s → %s): %s MT (Taxa: %s MT, Recebido: %s MT)',
      v_goal.name, v_from_name, v_to_name, v_amount, v_fee, v_net_received
    ),
    jsonb_build_object('allocation', to_jsonb(v_alloc), 'transfer', to_jsonb(v_transfer))
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'allocation', to_jsonb(v_alloc),
    'transfer', to_jsonb(v_transfer),
    'fee_transaction', CASE WHEN v_fee > 0 THEN to_jsonb(v_fee_tx) ELSE NULL END,
    'net_received', v_net_received
  );
END;
$$;

-- 10. ACTUALIZAR DELETE_TRANSFER PARA SINCRONIZAR ESTADO DE OBJECTIVOS AFECTADOS
CREATE OR REPLACE FUNCTION public.delete_transfer(p_transfer_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_tr public.transfers%ROWTYPE;
  v_goal_ids UUID[];
  v_gid UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;

  SELECT * INTO v_tr
  FROM public.transfers
  WHERE id = p_transfer_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transferência não encontrada.';
  END IF;

  SELECT ARRAY(
    SELECT DISTINCT goal_id FROM public.savings_allocations
    WHERE transfer_id = p_transfer_id AND user_id = v_uid
  ) INTO v_goal_ids;

  -- Cascade remove transacção de taxa, savings_allocations e other_reserve_allocations ligadas
  DELETE FROM public.transfers WHERE id = p_transfer_id AND user_id = v_uid;

  IF v_goal_ids IS NOT NULL THEN
    FOREACH v_gid IN ARRAY v_goal_ids LOOP
      PERFORM public.sync_savings_goal_status(v_gid, v_uid);
    END LOOP;
  END IF;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, before_data)
  VALUES (
    v_uid, 'transfer', v_tr.id, 'delete',
    format('Transferência eliminada: %s MT (Taxa: %s MT)', v_tr.amount, v_tr.fee_amount),
    to_jsonb(v_tr)
  );

  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- 11. ACTUALIZAR BACKUP/RESTORE PARA INCLUIR OTHER_RESERVE_ALLOCATIONS E NOVAS COLUNAS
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
    'version', '1.2',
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
  DELETE FROM public.other_reserve_allocations WHERE user_id = v_uid;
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

  INSERT INTO public.financial_accounts (
    id, user_id, name, account_type, initial_balance, currency, color, icon, is_active, sort_order,
    is_reserve_wallet, reserve_purpose, created_at, updated_at
  )
  SELECT
    (x->>'id')::UUID, v_uid, x->>'name', x->>'account_type', (x->>'initial_balance')::NUMERIC(14,2),
    COALESCE(x->>'currency','MT'), COALESCE(x->>'color','#1e3a5f'), COALESCE(x->>'icon','wallet'),
    COALESCE((x->>'is_active')::BOOLEAN, TRUE), COALESCE((x->>'sort_order')::INT, 0),
    COALESCE((x->>'is_reserve_wallet')::BOOLEAN, FALSE), COALESCE(x->>'reserve_purpose','none'),
    COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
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

  INSERT INTO public.savings_goals (
    id, user_id, name, category, start_date, status, target_amount, target_date,
    default_account_id, planned_monthly_contribution, description, icon, color, is_active, created_at, updated_at
  )
  SELECT
    (x->>'id')::UUID, v_uid, x->>'name', COALESCE(x->>'category','Objectivos pessoais'),
    COALESCE(NULLIF(x->>'start_date','')::DATE, CURRENT_DATE), COALESCE(x->>'status','active'),
    (x->>'target_amount')::NUMERIC(14,2), NULLIF(x->>'target_date','')::DATE,
    NULLIF(x->>'default_account_id','')::UUID, COALESCE((x->>'planned_monthly_contribution')::NUMERIC(14,2), 0),
    COALESCE(x->>'description',''), COALESCE(x->>'icon','piggy-bank'), COALESCE(x->>'color','#0f766e'),
    COALESCE((x->>'is_active')::BOOLEAN, TRUE), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'savings_goals', '[]'::jsonb)) x;

  INSERT INTO public.transfers (
    id, user_id, from_account_id, to_account_id, amount, fee_amount, fee_mode, fee_rule_id,
    total_debited, net_received, tithe_reserve_transferred, savings_reserve_transferred,
    other_reserve_transferred, fee_reserve_source, fee_savings_goal_id,
    transfer_purpose, savings_goal_id, other_reserve_name,
    transfer_date, description, notes, created_at, updated_at
  )
  SELECT
    (x->>'id')::UUID, v_uid, (x->>'from_account_id')::UUID, (x->>'to_account_id')::UUID,
    (x->>'amount')::NUMERIC(14,2), COALESCE((x->>'fee_amount')::NUMERIC(14,2),0), COALESCE(x->>'fee_mode','additional'),
    NULLIF(x->>'fee_rule_id','')::UUID, (x->>'total_debited')::NUMERIC(14,2), (x->>'net_received')::NUMERIC(14,2),
    COALESCE((x->>'tithe_reserve_transferred')::NUMERIC(14,2),0), COALESCE((x->>'savings_reserve_transferred')::NUMERIC(14,2),0),
    COALESCE((x->>'other_reserve_transferred')::NUMERIC(14,2),0), COALESCE(x->>'fee_reserve_source','available'),
    NULLIF(x->>'fee_savings_goal_id','')::UUID,
    COALESCE(x->>'transfer_purpose','normal'), NULLIF(x->>'savings_goal_id','')::UUID, COALESCE(x->>'other_reserve_name',''),
    (x->>'transfer_date')::DATE, COALESCE(x->>'description',''), COALESCE(x->>'notes',''),
    COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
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

  IF jsonb_typeof(v_snap->'other_reserve_allocations') = 'array' AND jsonb_array_length(v_snap->'other_reserve_allocations') > 0 THEN
    INSERT INTO public.other_reserve_allocations (id, user_id, account_id, reserve_name, allocation_type, amount, allocation_date, notes, transfer_id, created_at)
    SELECT (x->>'id')::UUID, v_uid, (x->>'account_id')::UUID, COALESCE(x->>'reserve_name','Reserva Financeira'), x->>'allocation_type', (x->>'amount')::NUMERIC(14,2), (x->>'allocation_date')::DATE, COALESCE(x->>'notes',''), NULLIF(x->>'transfer_id','')::UUID, COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW())
    FROM jsonb_array_elements(v_snap->'other_reserve_allocations') x;
  END IF;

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
