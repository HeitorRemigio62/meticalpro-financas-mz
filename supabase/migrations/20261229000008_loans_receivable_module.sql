-- ============================================================================
-- MIGRATION 008: Módulo de Empréstimos Concedidos (Valores a Receber)
-- ============================================================================

-- 1. ESTENDER TRANSACTIONS PARA SUPORTAR EMPRÉSTIMOS SEM MISTURAR COM DESPESAS/RENDIMENTOS
ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS transactions_type_check;

ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_type_check
  CHECK (type IN ('income', 'expense', 'tithe_payment', 'loan_disbursement', 'loan_repayment'));

-- 2. TABELA LOANS (Dinheiro emprestado a terceiros que devem devolver)
CREATE TABLE IF NOT EXISTS public.loans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  disbursement_transaction_id UUID UNIQUE REFERENCES public.transactions(id) ON DELETE SET NULL,
  borrower_name TEXT NOT NULL,
  borrower_contact TEXT DEFAULT '',
  principal_amount NUMERIC(14, 2) NOT NULL CHECK (principal_amount > 0),
  loan_date DATE NOT NULL DEFAULT CURRENT_DATE,
  expected_return_date DATE NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  notes TEXT DEFAULT '',
  reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  reminder_days_before INTEGER NOT NULL DEFAULT 3 CHECK (reminder_days_before BETWEEN 0 AND 30),
  reminder_on_due_date BOOLEAN NOT NULL DEFAULT TRUE,
  reminder_when_overdue BOOLEAN NOT NULL DEFAULT TRUE,
  last_reminder_stage TEXT,
  last_reminder_date DATE,
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_loans_idempotency UNIQUE (user_id, idempotency_key)
);

-- Ligação opcional em transactions -> loans (FK após criar public.loans)
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS loan_id UUID REFERENCES public.loans(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_loan ON public.transactions(loan_id) WHERE loan_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_loans_user_date ON public.loans(user_id, expected_return_date);

-- 3. TABELA LOAN_REPAYMENTS (Devoluções parciais ou totais)
CREATE TABLE IF NOT EXISTS public.loan_repayments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  loan_id UUID NOT NULL REFERENCES public.loans(id) ON DELETE RESTRICT,
  account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  transaction_id UUID UNIQUE REFERENCES public.transactions(id) ON DELETE SET NULL,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  repayment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT DEFAULT '',
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_loan_repayments_idempotency UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_loan_repayments_loan ON public.loan_repayments(loan_id, repayment_date DESC);

-- Triggers updated_at e protecção contra carteiras eliminadas
DROP TRIGGER IF EXISTS trg_loans_updated_at ON public.loans;
CREATE TRIGGER trg_loans_updated_at
  BEFORE UPDATE ON public.loans
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_loans_block_deleted_wallet ON public.loans;
CREATE TRIGGER trg_loans_block_deleted_wallet
  BEFORE INSERT OR UPDATE OF account_id ON public.loans
  FOR EACH ROW EXECUTE FUNCTION public.trg_block_deleted_wallet_ops();

DROP TRIGGER IF EXISTS trg_loan_repayments_block_deleted_wallet ON public.loan_repayments;
CREATE TRIGGER trg_loan_repayments_block_deleted_wallet
  BEFORE INSERT OR UPDATE OF account_id ON public.loan_repayments
  FOR EACH ROW EXECUTE FUNCTION public.trg_block_deleted_wallet_ops();

-- 4. ROW LEVEL SECURITY PARA LOANS E LOAN_REPAYMENTS
ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_repayments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "loans_select_own" ON public.loans;
CREATE POLICY "loans_select_own" ON public.loans FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "loans_insert_own" ON public.loans;
CREATE POLICY "loans_insert_own" ON public.loans FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "loans_update_own" ON public.loans;
CREATE POLICY "loans_update_own" ON public.loans FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "loans_delete_own" ON public.loans;
CREATE POLICY "loans_delete_own" ON public.loans FOR DELETE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "loan_repayments_select_own" ON public.loan_repayments;
CREATE POLICY "loan_repayments_select_own" ON public.loan_repayments FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "loan_repayments_insert_own" ON public.loan_repayments;
CREATE POLICY "loan_repayments_insert_own" ON public.loan_repayments FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "loan_repayments_update_own" ON public.loan_repayments;
CREATE POLICY "loan_repayments_update_own" ON public.loan_repayments FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "loan_repayments_delete_own" ON public.loan_repayments;
CREATE POLICY "loan_repayments_delete_own" ON public.loan_repayments FOR DELETE USING (auth.uid() = user_id);

-- 5. ACTUALIZAR V_ACCOUNT_BALANCES (Incluir saídas de empréstimos concedidos e entradas de devoluções)
DROP VIEW IF EXISTS public.v_account_balances;
CREATE VIEW public.v_account_balances
WITH (security_invoker = true) AS
WITH tx_agg AS (
  SELECT
    account_id,
    COALESCE(SUM(amount) FILTER (WHERE type = 'income'), 0)::NUMERIC(14, 2) AS total_income,
    COALESCE(SUM(amount) FILTER (WHERE type = 'expense'), 0)::NUMERIC(14, 2) AS total_expenses,
    COALESCE(SUM(amount) FILTER (WHERE type = 'expense' AND is_transfer_fee = TRUE), 0)::NUMERIC(14, 2) AS total_transfer_fees,
    COALESCE(SUM(amount) FILTER (WHERE type = 'tithe_payment'), 0)::NUMERIC(14, 2) AS total_tithe_paid_out,
    COALESCE(SUM(amount) FILTER (WHERE type = 'loan_disbursement'), 0)::NUMERIC(14, 2) AS total_loan_disbursements,
    COALESCE(SUM(amount) FILTER (WHERE type = 'loan_repayment'), 0)::NUMERIC(14, 2) AS total_loan_repayments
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
    + COALESCE(tx.total_loan_repayments, 0)
    + COALESCE(ti.total_transfers_in, 0)
    - COALESCE(tx.total_expenses, 0)
    - COALESCE(tx.total_tithe_paid_out, 0)
    - COALESCE(tx.total_loan_disbursements, 0)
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
      + COALESCE(tx.total_loan_repayments, 0)
      + COALESCE(ti.total_transfers_in, 0)
      - COALESCE(tx.total_expenses, 0)
      - COALESCE(tx.total_tithe_paid_out, 0)
      - COALESCE(tx.total_loan_disbursements, 0)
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
  GREATEST(0::NUMERIC(14, 2), COALESCE(ores.net_other_reserved, 0))::NUMERIC(14, 2) AS other_reserved,
  a.deleted_at,
  (a.deleted_at IS NOT NULL) AS is_deleted,
  COALESCE(tx.total_loan_disbursements, 0)::NUMERIC(14, 2) AS total_loan_disbursements,
  COALESCE(tx.total_loan_repayments, 0)::NUMERIC(14, 2) AS total_loan_repayments
FROM public.financial_accounts a
LEFT JOIN tx_agg tx ON tx.account_id = a.id
LEFT JOIN tr_in ti ON ti.account_id = a.id
LEFT JOIN tr_out to_ ON to_.account_id = a.id
LEFT JOIN tithe_res tr ON tr.account_id = a.id
LEFT JOIN tithe_pay_res tpr ON tpr.account_id = a.id
LEFT JOIN sav_res sr ON sr.account_id = a.id
LEFT JOIN oth_res ores ON ores.account_id = a.id;

-- 6. VISTA V_LOANS_SUMMARY (Resumo completo de empréstimos e estados)
DROP VIEW IF EXISTS public.v_loans_summary;
CREATE VIEW public.v_loans_summary
WITH (security_invoker = true) AS
WITH rep_agg AS (
  SELECT
    loan_id,
    COALESCE(SUM(amount), 0)::NUMERIC(14, 2) AS returned_amount,
    COUNT(*)::INTEGER AS repayment_count,
    MAX(repayment_date) AS last_repayment_date
  FROM public.loan_repayments
  GROUP BY loan_id
)
SELECT
  l.id,
  l.user_id,
  l.account_id,
  fa.name AS account_name,
  fa.deleted_at AS account_deleted_at,
  l.disbursement_transaction_id,
  l.borrower_name,
  l.borrower_contact,
  l.principal_amount,
  COALESCE(r.returned_amount, 0)::NUMERIC(14, 2) AS returned_amount,
  GREATEST(0::NUMERIC(14, 2), l.principal_amount - COALESCE(r.returned_amount, 0))::NUMERIC(14, 2) AS remaining_amount,
  LEAST(
    100::NUMERIC(6, 2),
    ROUND((COALESCE(r.returned_amount, 0) / NULLIF(l.principal_amount, 0)) * 100, 2)
  ) AS progress_percent,
  COALESCE(r.repayment_count, 0)::INTEGER AS repayment_count,
  r.last_repayment_date,
  l.loan_date,
  l.expected_return_date,
  l.description,
  l.notes,
  l.reminder_enabled,
  l.reminder_days_before,
  l.reminder_on_due_date,
  l.reminder_when_overdue,
  l.last_reminder_stage,
  l.last_reminder_date,
  l.is_closed,
  CASE
    WHEN COALESCE(r.returned_amount, 0) >= l.principal_amount THEN 'repaid'
    WHEN l.expected_return_date < CURRENT_DATE THEN 'overdue'
    WHEN l.expected_return_date >= CURRENT_DATE
      AND l.expected_return_date <= (CURRENT_DATE + l.reminder_days_before) THEN 'due_soon'
    WHEN COALESCE(r.returned_amount, 0) > 0 THEN 'partial'
    ELSE 'pending'
  END AS status,
  (COALESCE(r.returned_amount, 0) > 0 AND COALESCE(r.returned_amount, 0) < l.principal_amount) AS is_partial,
  l.created_at,
  l.updated_at
FROM public.loans l
JOIN public.financial_accounts fa ON fa.id = l.account_id
LEFT JOIN rep_agg r ON r.loan_id = l.id;

-- 7. RPC: REGISTAR EMPRÉSTIMO CONCEDIDO (SAÍDA REAL DA CARTEIRA, SEM CONTAR COMO DESPESA COMUM)
CREATE OR REPLACE FUNCTION public.create_loan(
  p_account_id UUID,
  p_borrower_name TEXT,
  p_borrower_contact TEXT DEFAULT '',
  p_principal_amount NUMERIC(14, 2) DEFAULT 0,
  p_loan_date DATE DEFAULT CURRENT_DATE,
  p_expected_return_date DATE DEFAULT CURRENT_DATE,
  p_description TEXT DEFAULT '',
  p_notes TEXT DEFAULT '',
  p_reminder_enabled BOOLEAN DEFAULT TRUE,
  p_reminder_days_before INTEGER DEFAULT 3,
  p_reminder_on_due_date BOOLEAN DEFAULT TRUE,
  p_reminder_when_overdue BOOLEAN DEFAULT TRUE,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amount NUMERIC(14, 2) := ROUND(COALESCE(p_principal_amount, 0), 2);
  v_borrower TEXT := TRIM(COALESCE(p_borrower_name, ''));
  v_desc TEXT := TRIM(COALESCE(p_description, ''));
  v_loan public.loans%ROWTYPE;
  v_tx public.transactions%ROWTYPE;
  v_acc_name TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF p_account_id IS NULL THEN
    RAISE EXCEPTION 'Seleccione a carteira de onde saiu o dinheiro emprestado.';
  END IF;
  IF v_borrower = '' THEN
    RAISE EXCEPTION 'Indique o nome da pessoa que recebeu o empréstimo.';
  END IF;
  IF v_amount <= 0 THEN
    RAISE EXCEPTION 'O valor emprestado deve ser superior a zero.';
  END IF;
  IF p_expected_return_date < p_loan_date THEN
    RAISE EXCEPTION 'A data prevista para devolução não pode ser anterior à data do empréstimo.';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_loan
    FROM public.loans
    WHERE user_id = v_uid AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', TRUE, 'loan', to_jsonb(v_loan), 'idempotent_replay', TRUE);
    END IF;
  END IF;

  SELECT name INTO v_acc_name
  FROM public.financial_accounts
  WHERE id = p_account_id AND user_id = v_uid AND deleted_at IS NULL AND is_active = TRUE;

  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid AND deleted_at IS NOT NULL) THEN
      RAISE EXCEPTION 'Esta carteira foi eliminada e não pode ser utilizada em novas operações.';
    END IF;
    RAISE EXCEPTION 'Carteira de origem inválida.';
  END IF;

  -- 1. Registar o empréstimo
  INSERT INTO public.loans (
    user_id, account_id, borrower_name, borrower_contact, principal_amount,
    loan_date, expected_return_date, description, notes,
    reminder_enabled, reminder_days_before, reminder_on_due_date, reminder_when_overdue,
    idempotency_key
  )
  VALUES (
    v_uid, p_account_id, v_borrower, TRIM(COALESCE(p_borrower_contact, '')), v_amount,
    COALESCE(p_loan_date, CURRENT_DATE), COALESCE(p_expected_return_date, CURRENT_DATE),
    v_desc, COALESCE(p_notes, ''),
    COALESCE(p_reminder_enabled, TRUE), LEAST(30, GREATEST(0, COALESCE(p_reminder_days_before, 3))),
    COALESCE(p_reminder_on_due_date, TRUE), COALESCE(p_reminder_when_overdue, TRUE),
    p_idempotency_key
  )
  RETURNING * INTO v_loan;

  -- 2. Registar saída real na carteira com tipo 'loan_disbursement' (não despesa comum)
  INSERT INTO public.transactions (
    user_id, account_id, category_id, type, amount, description, notes,
    transaction_date, apply_tithe, loan_id
  )
  VALUES (
    v_uid, p_account_id, NULL, 'loan_disbursement', v_amount,
    CASE WHEN v_desc <> '' THEN format('Empréstimo concedido: %s (%s)', v_borrower, v_desc)
         ELSE format('Empréstimo concedido: %s', v_borrower) END,
    COALESCE(p_notes, ''),
    COALESCE(p_loan_date, CURRENT_DATE), FALSE, v_loan.id
  )
  RETURNING * INTO v_tx;

  UPDATE public.loans
  SET disbursement_transaction_id = v_tx.id
  WHERE id = v_loan.id
  RETURNING * INTO v_loan;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'loan', v_loan.id, 'create',
    format('Empréstimo concedido a %s (%s): %s MT', v_borrower, v_acc_name, v_amount),
    jsonb_build_object('loan', to_jsonb(v_loan), 'transaction_id', v_tx.id)
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'loan', to_jsonb(v_loan),
    'transaction', to_jsonb(v_tx)
  );
END;
$$;

-- 8. RPC: ACTUALIZAR DETALHES / LEMBRETES / ENCERRAMENTO DE EMPRÉSTIMO (PRESERVA MOVIMENTAÇÕES!)
CREATE OR REPLACE FUNCTION public.update_loan_details(
  p_loan_id UUID,
  p_borrower_name TEXT,
  p_borrower_contact TEXT DEFAULT '',
  p_expected_return_date DATE DEFAULT CURRENT_DATE,
  p_description TEXT DEFAULT '',
  p_notes TEXT DEFAULT '',
  p_reminder_enabled BOOLEAN DEFAULT TRUE,
  p_reminder_days_before INTEGER DEFAULT 3,
  p_reminder_on_due_date BOOLEAN DEFAULT TRUE,
  p_reminder_when_overdue BOOLEAN DEFAULT TRUE,
  p_is_closed BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_old public.loans%ROWTYPE;
  v_new public.loans%ROWTYPE;
  v_borrower TEXT := TRIM(COALESCE(p_borrower_name, ''));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF v_borrower = '' THEN
    RAISE EXCEPTION 'Indique o nome da pessoa.';
  END IF;

  SELECT * INTO v_old
  FROM public.loans
  WHERE id = p_loan_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empréstimo não encontrado.';
  END IF;
  IF p_expected_return_date < v_old.loan_date THEN
    RAISE EXCEPTION 'A data prevista para devolução não pode ser anterior à data do empréstimo.';
  END IF;

  UPDATE public.loans
  SET
    borrower_name = v_borrower,
    borrower_contact = TRIM(COALESCE(p_borrower_contact, '')),
    expected_return_date = COALESCE(p_expected_return_date, v_old.expected_return_date),
    description = TRIM(COALESCE(p_description, '')),
    notes = COALESCE(p_notes, ''),
    reminder_enabled = COALESCE(p_reminder_enabled, TRUE),
    reminder_days_before = LEAST(30, GREATEST(0, COALESCE(p_reminder_days_before, 3))),
    reminder_on_due_date = COALESCE(p_reminder_on_due_date, TRUE),
    reminder_when_overdue = COALESCE(p_reminder_when_overdue, TRUE),
    is_closed = COALESCE(p_is_closed, FALSE)
  WHERE id = p_loan_id AND user_id = v_uid
  RETURNING * INTO v_new;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, before_data, after_data)
  VALUES (
    v_uid, 'loan', v_new.id, 'update',
    format('Empréstimo editado (%s)', v_new.borrower_name),
    to_jsonb(v_old),
    to_jsonb(v_new)
  );

  RETURN jsonb_build_object('ok', TRUE, 'loan', to_jsonb(v_new));
END;
$$;

-- 9. RPC: REGISTAR DEVOLUÇÃO DE EMPRÉSTIMO (PARCIAL OU TOTAL, ENTRADA REAL SEM SER RENDIMENTO NOVO)
CREATE OR REPLACE FUNCTION public.record_loan_repayment(
  p_loan_id UUID,
  p_account_id UUID,
  p_amount NUMERIC(14, 2),
  p_repayment_date DATE DEFAULT CURRENT_DATE,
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
  v_amount NUMERIC(14, 2) := ROUND(COALESCE(p_amount, 0), 2);
  v_loan public.loans%ROWTYPE;
  v_existing public.loan_repayments%ROWTYPE;
  v_returned_before NUMERIC(14, 2) := 0;
  v_remaining_before NUMERIC(14, 2) := 0;
  v_returned_after NUMERIC(14, 2) := 0;
  v_acc_name TEXT;
  v_tx public.transactions%ROWTYPE;
  v_repayment public.loan_repayments%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF p_loan_id IS NULL THEN
    RAISE EXCEPTION 'Seleccione o empréstimo.';
  END IF;
  IF p_account_id IS NULL THEN
    RAISE EXCEPTION 'Seleccione a carteira onde o dinheiro foi recebido.';
  END IF;
  IF v_amount <= 0 THEN
    RAISE EXCEPTION 'O valor devolvido deve ser superior a zero.';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.loan_repayments
    WHERE user_id = v_uid AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', TRUE, 'repayment', to_jsonb(v_existing), 'idempotent_replay', TRUE);
    END IF;
  END IF;

  SELECT * INTO v_loan
  FROM public.loans
  WHERE id = p_loan_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empréstimo não encontrado.';
  END IF;

  SELECT name INTO v_acc_name
  FROM public.financial_accounts
  WHERE id = p_account_id AND user_id = v_uid AND deleted_at IS NULL AND is_active = TRUE;

  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid AND deleted_at IS NOT NULL) THEN
      RAISE EXCEPTION 'Esta carteira foi eliminada e não pode ser utilizada para receber devoluções.';
    END IF;
    RAISE EXCEPTION 'Carteira de destino inválida.';
  END IF;

  SELECT COALESCE(SUM(amount), 0)::NUMERIC(14, 2)
  INTO v_returned_before
  FROM public.loan_repayments
  WHERE loan_id = p_loan_id AND user_id = v_uid;

  v_remaining_before := GREATEST(0::NUMERIC(14, 2), v_loan.principal_amount - v_returned_before);

  IF v_remaining_before <= 0 THEN
    RAISE EXCEPTION 'Este empréstimo já se encontra totalmente devolvido.';
  END IF;

  IF v_amount > v_remaining_before AND NOT COALESCE(p_confirm_overpay, FALSE) THEN
    RAISE EXCEPTION 'O valor recebido (% MT) excede o montante ainda por receber (% MT). Confirme explicitamente para registar a diferença.', v_amount, v_remaining_before;
  END IF;

  -- 1. Registar entrada real na carteira como 'loan_repayment' (não é rendimento novo nem gera dízimo!)
  INSERT INTO public.transactions (
    user_id, account_id, category_id, type, amount, description, notes,
    transaction_date, apply_tithe, loan_id
  )
  VALUES (
    v_uid, p_account_id, NULL, 'loan_repayment', v_amount,
    format('Devolução de empréstimo: %s', v_loan.borrower_name),
    COALESCE(p_notes, ''),
    COALESCE(p_repayment_date, CURRENT_DATE), FALSE, p_loan_id
  )
  RETURNING * INTO v_tx;

  -- 2. Registar no histórico do empréstimo ligado à transacção real
  INSERT INTO public.loan_repayments (
    user_id, loan_id, account_id, transaction_id, amount, repayment_date, notes, idempotency_key
  )
  VALUES (
    v_uid, p_loan_id, p_account_id, v_tx.id, v_amount,
    COALESCE(p_repayment_date, CURRENT_DATE), COALESCE(p_notes, ''), p_idempotency_key
  )
  RETURNING * INTO v_repayment;

  v_returned_after := v_returned_before + v_amount;

  -- Se totalmente devolvido, encerrar lembretes e marcar notificações pendentes deste empréstimo como lidas
  IF v_returned_after >= v_loan.principal_amount THEN
    UPDATE public.loans
    SET is_closed = TRUE
    WHERE id = p_loan_id AND user_id = v_uid;

    UPDATE public.notifications
    SET is_read = TRUE
    WHERE user_id = v_uid
      AND reference_type = 'loan'
      AND reference_id = p_loan_id
      AND is_read = FALSE;
  END IF;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'loan_repayment', v_repayment.id, 'create',
    format('Devolução de empréstimo (%s → %s): %s MT', v_loan.borrower_name, v_acc_name, v_amount),
    jsonb_build_object('repayment', to_jsonb(v_repayment), 'transaction_id', v_tx.id)
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'repayment', to_jsonb(v_repayment),
    'transaction', to_jsonb(v_tx),
    'returned_amount', v_returned_after,
    'remaining_amount', GREATEST(0::NUMERIC(14, 2), v_loan.principal_amount - v_returned_after)
  );
END;
$$;

-- 10. RPC: SINCRONIZAR LEMBRETES E NOTIFICAÇÕES DE EMPRÉSTIMOS
CREATE OR REPLACE FUNCTION public.sync_loan_notifications(p_today DATE DEFAULT CURRENT_DATE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_today DATE := COALESCE(p_today, CURRENT_DATE);
  v_row RECORD;
  v_stage TEXT;
  v_severity TEXT;
  v_title TEXT;
  v_message TEXT;
  v_created INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'created', 0);
  END IF;

  FOR v_row IN
    SELECT
      l.id,
      l.borrower_name,
      l.principal_amount,
      l.expected_return_date,
      l.reminder_enabled,
      l.reminder_days_before,
      l.reminder_on_due_date,
      l.reminder_when_overdue,
      l.last_reminder_stage,
      l.last_reminder_date,
      l.is_closed,
      GREATEST(0::NUMERIC(14, 2), l.principal_amount - COALESCE((
        SELECT SUM(r.amount) FROM public.loan_repayments r WHERE r.loan_id = l.id
      ), 0))::NUMERIC(14, 2) AS remaining_amount
    FROM public.loans l
    WHERE l.user_id = v_uid
  LOOP
    -- Parar lembretes se totalmente devolvido
    IF v_row.remaining_amount <= 0 THEN
      UPDATE public.notifications
      SET is_read = TRUE
      WHERE user_id = v_uid
        AND reference_type = 'loan'
        AND reference_id = v_row.id
        AND is_read = FALSE;
      CONTINUE;
    END IF;

    IF NOT v_row.reminder_enabled OR v_row.is_closed THEN
      CONTINUE;
    END IF;

    v_stage := NULL;

    IF v_row.expected_return_date < v_today AND v_row.reminder_when_overdue THEN
      v_stage := 'overdue';
      v_severity := 'critical';
      v_title := format('Empréstimo em atraso — %s', v_row.borrower_name);
      v_message := format(
        '%s tem %s MT pendentes de devolução. A data prevista (%s) já passou.',
        v_row.borrower_name,
        TRIM(to_char(v_row.remaining_amount, 'FM999G999G990D00')),
        to_char(v_row.expected_return_date, 'DD/MM/YYYY')
      );
    ELSIF v_row.expected_return_date = v_today AND v_row.reminder_on_due_date THEN
      v_stage := 'due_today';
      v_severity := 'warning';
      v_title := format('Devolução prevista para hoje — %s', v_row.borrower_name);
      v_message := format(
        'Hoje (%s) é a data combinada para %s devolver %s MT.',
        to_char(v_row.expected_return_date, 'DD/MM/YYYY'),
        v_row.borrower_name,
        TRIM(to_char(v_row.remaining_amount, 'FM999G999G990D00'))
      );
    ELSIF v_row.expected_return_date > v_today
      AND v_row.expected_return_date <= (v_today + v_row.reminder_days_before) THEN
      v_stage := 'upcoming';
      v_severity := 'info';
      v_title := format('Devolução próxima — %s', v_row.borrower_name);
      v_message := format(
        '%s deve devolver %s MT até %s.',
        v_row.borrower_name,
        TRIM(to_char(v_row.remaining_amount, 'FM999G999G990D00')),
        to_char(v_row.expected_return_date, 'DD/MM/YYYY')
      );
    END IF;

    IF v_stage IS NOT NULL AND (
      v_row.last_reminder_stage IS DISTINCT FROM v_stage
      OR v_row.last_reminder_date IS DISTINCT FROM v_today
    ) THEN
      INSERT INTO public.notifications (
        user_id, type, severity, title, message, reference_id, reference_type
      )
      VALUES (
        v_uid,
        format('loan_%s', v_stage),
        v_severity,
        v_title,
        v_message,
        v_row.id,
        'loan'
      );

      UPDATE public.loans
      SET last_reminder_stage = v_stage,
          last_reminder_date = v_today
      WHERE id = v_row.id AND user_id = v_uid;

      v_created := v_created + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('ok', TRUE, 'created', v_created);
END;
$$;

-- 11. PROTEGER MOVIMENTAÇÕES DE EMPRÉSTIMO CONTRA APAGAMENTO DIRECTO ACIDENTAL
CREATE OR REPLACE FUNCTION public.delete_transaction_safe(
  p_transaction_id UUID,
  p_reconcile_tithe BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_tx public.transactions%ROWTYPE;
  v_res public.tithe_reservations%ROWTYPE;
  v_total_reserved NUMERIC(14, 2);
  v_total_paid NUMERIC(14, 2);
  v_remaining_reserved NUMERIC(14, 2);
  v_overpaid NUMERIC(14, 2) := 0.00;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;

  SELECT * INTO v_tx
  FROM public.transactions
  WHERE id = p_transaction_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Movimentação não encontrada.';
  END IF;

  IF v_tx.is_transfer_fee THEN
    RAISE EXCEPTION 'Esta taxa pertence a uma transferência. Elimine a transferência correspondente.';
  END IF;

  IF v_tx.type = 'tithe_payment' THEN
    RAISE EXCEPTION 'Use a acção específica de eliminação de pagamento de dízimo.';
  END IF;

  IF v_tx.type IN ('loan_disbursement', 'loan_repayment') OR v_tx.loan_id IS NOT NULL THEN
    RAISE EXCEPTION 'Movimentações de empréstimos devem ser consultadas no módulo Empréstimos para preservar o histórico de devoluções e saldos.';
  END IF;

  IF v_tx.type = 'income' THEN
    SELECT * INTO v_res
    FROM public.tithe_reservations
    WHERE transaction_id = p_transaction_id AND user_id = v_uid AND status = 'active';

    IF FOUND AND v_res.reserved_amount > 0 THEN
      SELECT COALESCE(SUM(reserved_amount), 0)::NUMERIC(14, 2)
      INTO v_total_reserved
      FROM public.tithe_reservations
      WHERE user_id = v_uid AND status = 'active';

      SELECT COALESCE(SUM(amount), 0)::NUMERIC(14, 2)
      INTO v_total_paid
      FROM public.tithe_payments
      WHERE user_id = v_uid;

      v_remaining_reserved := v_total_reserved - v_res.reserved_amount;

      IF v_total_paid > v_remaining_reserved THEN
        v_overpaid := v_total_paid - v_remaining_reserved;
        IF NOT COALESCE(p_reconcile_tithe, FALSE) THEN
          RETURN jsonb_build_object(
            'ok', FALSE,
            'reconciliation_required', TRUE,
            'overpaid_amount', v_overpaid,
            'reserved_on_tx', v_res.reserved_amount,
            'message', format(
              'Já existem pagamentos de dízimo efectuados (%s MT). Eliminar esta entrada criará um excedente pago de %s MT. Confirme a reconciliação explícita para preservar os pagamentos já realizados.',
              v_total_paid, v_overpaid
            )
          );
        END IF;

        UPDATE public.tithe_reservations
        SET
          status = 'reconciled',
          reserved_amount = 0.00,
          transaction_id = NULL,
          notes = format('Entrada eliminada com reconciliação explícita. Excedente preservado: %s MT.', v_overpaid)
        WHERE id = v_res.id;
      ELSE
        UPDATE public.tithe_reservations
        SET
          status = 'cancelled',
          reserved_amount = 0.00,
          transaction_id = NULL,
          notes = 'Entrada eliminada.'
        WHERE id = v_res.id;
      END IF;
    END IF;
  END IF;

  DELETE FROM public.transactions WHERE id = p_transaction_id AND user_id = v_uid;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, before_data)
  VALUES (
    v_uid, 'transaction', v_tx.id,
    CASE WHEN v_overpaid > 0 THEN 'reconcile' ELSE 'delete' END,
    format('Movimentação eliminada (%s): %s MT (%s)', v_tx.type, v_tx.amount, v_tx.description),
    jsonb_build_object('transaction', to_jsonb(v_tx), 'tithe_reconciled_credit', v_overpaid)
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'reconciled', (v_overpaid > 0),
    'overpaid_amount', v_overpaid
  );
END;
$$;
