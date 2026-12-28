-- ============================================================================
-- MIGRATION 007: Eliminação Lógica de Carteiras + 6 Categorias Obrigatórias de Despesas
-- ============================================================================

-- 1. ELIMINAÇÃO LÓGICA (SOFT DELETE) DE CARTEIRAS SEM PERDER HISTÓRICO
ALTER TABLE public.financial_accounts
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;

-- Permitir recriar carteira com mesmo nome após eliminação lógica
ALTER TABLE public.financial_accounts
  DROP CONSTRAINT IF EXISTS uq_financial_accounts_user_name;

DROP INDEX IF EXISTS uq_financial_accounts_user_name_active;
CREATE UNIQUE INDEX uq_financial_accounts_user_name_active
  ON public.financial_accounts (user_id, name)
  WHERE deleted_at IS NULL;

-- Actualizar vista v_account_balances preservando TODAS as colunas e expondo deleted_at / is_deleted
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
  GREATEST(0::NUMERIC(14, 2), COALESCE(ores.net_other_reserved, 0))::NUMERIC(14, 2) AS other_reserved,
  a.deleted_at,
  (a.deleted_at IS NOT NULL) AS is_deleted
FROM public.financial_accounts a
LEFT JOIN tx_agg tx ON tx.account_id = a.id
LEFT JOIN tr_in ti ON ti.account_id = a.id
LEFT JOIN tr_out to_ ON to_.account_id = a.id
LEFT JOIN tithe_res tr ON tr.account_id = a.id
LEFT JOIN tithe_pay_res tpr ON tpr.account_id = a.id
LEFT JOIN sav_res sr ON sr.account_id = a.id
LEFT JOIN oth_res ores ON ores.account_id = a.id;

-- 2. RPC: ELIMINAR CARTEIRA COM PROTECÇÃO DE SALDO E RESERVAS
CREATE OR REPLACE FUNCTION public.delete_financial_account(p_account_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_acc public.financial_accounts%ROWTYPE;
  v_real_balance NUMERIC(14, 2) := 0;
  v_tithe_reserved NUMERIC(14, 2) := 0;
  v_savings_reserved NUMERIC(14, 2) := 0;
  v_other_reserved NUMERIC(14, 2) := 0;
  v_goal_reserves_count INTEGER := 0;
  v_other_reserves_count INTEGER := 0;
  v_parts TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;

  IF p_account_id IS NULL THEN
    RAISE EXCEPTION 'Carteira inválida.';
  END IF;

  SELECT * INTO v_acc
  FROM public.financial_accounts
  WHERE id = p_account_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Carteira não encontrada.';
  END IF;

  IF v_acc.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Esta carteira já foi eliminada.';
  END IF;

  SELECT
    real_balance,
    tithe_reserved,
    savings_reserved,
    other_reserved
  INTO
    v_real_balance,
    v_tithe_reserved,
    v_savings_reserved,
    v_other_reserved
  FROM public.v_account_balances
  WHERE id = p_account_id AND user_id = v_uid;

  -- Regra 1.1: saldo > 0 impede eliminação com mensagem exacta
  IF COALESCE(v_real_balance, 0) > 0 THEN
    RAISE EXCEPTION 'Não é possível eliminar esta carteira porque ainda possui dinheiro. Transfira ou utilize o saldo antes de eliminar.';
  END IF;

  IF COALESCE(v_real_balance, 0) < 0 THEN
    RAISE EXCEPTION 'Não é possível eliminar esta carteira porque o saldo real é negativo (% MT). Reconcilie ou transfira fundos para zerar o saldo antes de eliminar.', v_real_balance;
  END IF;

  -- Regra 1.3: protecção de reservas e obrigações associadas mesmo quando saldo = 0
  SELECT COUNT(*) INTO v_goal_reserves_count
  FROM (
    SELECT goal_id
    FROM public.savings_allocations
    WHERE user_id = v_uid AND account_id = p_account_id
    GROUP BY goal_id
    HAVING SUM(CASE WHEN allocation_type IN ('deposit', 'transfer_in') THEN amount ELSE -amount END) > 0
  ) g;

  SELECT COUNT(*) INTO v_other_reserves_count
  FROM (
    SELECT reserve_name
    FROM public.other_reserve_allocations
    WHERE user_id = v_uid AND account_id = p_account_id
    GROUP BY reserve_name
    HAVING SUM(CASE WHEN allocation_type IN ('deposit', 'transfer_in') THEN amount ELSE -amount END) > 0
  ) o;

  IF COALESCE(v_tithe_reserved, 0) > 0 THEN
    v_parts := array_append(v_parts, format('Dízimo reservado: %s MT', v_tithe_reserved));
  END IF;
  IF COALESCE(v_savings_reserved, 0) > 0 OR v_goal_reserves_count > 0 THEN
    v_parts := array_append(v_parts, format('Poupanças associadas: %s MT', GREATEST(COALESCE(v_savings_reserved, 0), 0)));
  END IF;
  IF COALESCE(v_other_reserved, 0) > 0 OR v_other_reserves_count > 0 THEN
    v_parts := array_append(v_parts, format('Outras reservas: %s MT', GREATEST(COALESCE(v_other_reserved, 0), 0)));
  END IF;

  IF array_length(v_parts, 1) > 0 THEN
    RAISE EXCEPTION 'Não é possível eliminar esta carteira porque ainda existem reservas ou obrigações financeiras pendentes (%). Transfira ou reatribua esses valores antes de eliminar.', array_to_string(v_parts, '; ');
  END IF;

  -- Executar soft delete preservando todo o histórico financeiro
  UPDATE public.financial_accounts
  SET deleted_at = NOW(),
      is_active = FALSE
  WHERE id = p_account_id AND user_id = v_uid;

  -- Desvincular predefinições e operações futuras pendentes
  UPDATE public.user_settings
  SET
    default_savings_reserve_account_id = CASE WHEN default_savings_reserve_account_id = p_account_id THEN NULL ELSE default_savings_reserve_account_id END,
    default_tithe_reserve_account_id = CASE WHEN default_tithe_reserve_account_id = p_account_id THEN NULL ELSE default_tithe_reserve_account_id END
  WHERE user_id = v_uid;

  UPDATE public.savings_goals
  SET default_account_id = NULL
  WHERE user_id = v_uid AND default_account_id = p_account_id;

  UPDATE public.transfer_fee_rules
  SET is_active = FALSE
  WHERE user_id = v_uid AND (from_account_id = p_account_id OR to_account_id = p_account_id);

  UPDATE public.financial_commitments
  SET account_id = NULL
  WHERE user_id = v_uid AND account_id = p_account_id AND status IN ('pending', 'overdue');

  UPDATE public.planned_monthly_expenses
  SET planned_account_id = NULL
  WHERE user_id = v_uid AND planned_account_id = p_account_id AND status <> 'paid';

  UPDATE public.recurring_transactions
  SET is_active = FALSE
  WHERE user_id = v_uid AND account_id = p_account_id AND is_active = TRUE;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, before_data)
  VALUES (
    v_uid, 'account', v_acc.id, 'delete',
    format('Carteira eliminada (histórico financeiro preservado): %s', v_acc.name),
    to_jsonb(v_acc)
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'deleted_account_id', v_acc.id,
    'deleted_account_name', v_acc.name
  );
END;
$$;

-- 3. IMPEDIR USO DE CARTEIRA ELIMINADA EM NOVAS OPERAÇÕES (GATILHO DE INTEGRIDADE NA BD)
CREATE OR REPLACE FUNCTION public.check_account_not_deleted(p_account_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_deleted TIMESTAMPTZ;
  v_active BOOLEAN;
BEGIN
  IF p_account_id IS NULL THEN
    RETURN;
  END IF;

  SELECT deleted_at, is_active INTO v_deleted, v_active
  FROM public.financial_accounts
  WHERE id = p_account_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_deleted IS NOT NULL OR NOT COALESCE(v_active, TRUE) THEN
    RAISE EXCEPTION 'Esta carteira foi eliminada e não pode ser utilizada em novas operações.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_block_deleted_wallet_ops()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF TG_TABLE_NAME = 'transactions' THEN
    IF TG_OP = 'INSERT' OR (NEW.account_id IS DISTINCT FROM OLD.account_id) THEN
      PERFORM public.check_account_not_deleted(NEW.account_id);
    END IF;
  ELSIF TG_TABLE_NAME = 'transfers' THEN
    IF TG_OP = 'INSERT' OR (NEW.from_account_id IS DISTINCT FROM OLD.from_account_id) THEN
      PERFORM public.check_account_not_deleted(NEW.from_account_id);
    END IF;
    IF TG_OP = 'INSERT' OR (NEW.to_account_id IS DISTINCT FROM OLD.to_account_id) THEN
      PERFORM public.check_account_not_deleted(NEW.to_account_id);
    END IF;
  ELSIF TG_TABLE_NAME = 'tithe_payments' THEN
    IF TG_OP = 'INSERT' OR (NEW.account_id IS DISTINCT FROM OLD.account_id) THEN
      PERFORM public.check_account_not_deleted(NEW.account_id);
    END IF;
    IF (TG_OP = 'INSERT' OR (NEW.reserve_account_id IS DISTINCT FROM OLD.reserve_account_id)) AND NEW.reserve_account_id IS NOT NULL THEN
      PERFORM public.check_account_not_deleted(NEW.reserve_account_id);
    END IF;
  ELSIF TG_TABLE_NAME IN ('tithe_reservations', 'savings_allocations', 'other_reserve_allocations') THEN
    IF TG_OP = 'INSERT' OR (NEW.account_id IS DISTINCT FROM OLD.account_id) THEN
      PERFORM public.check_account_not_deleted(NEW.account_id);
    END IF;
  ELSIF TG_TABLE_NAME = 'recurring_transactions' THEN
    IF (TG_OP = 'INSERT' OR (NEW.account_id IS DISTINCT FROM OLD.account_id) OR (NEW.is_active AND NOT OLD.is_active)) AND NEW.is_active THEN
      PERFORM public.check_account_not_deleted(NEW.account_id);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_block_deleted_wallet ON public.transactions;
CREATE TRIGGER trg_transactions_block_deleted_wallet
  BEFORE INSERT OR UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.trg_block_deleted_wallet_ops();

DROP TRIGGER IF EXISTS trg_transfers_block_deleted_wallet ON public.transfers;
CREATE TRIGGER trg_transfers_block_deleted_wallet
  BEFORE INSERT OR UPDATE ON public.transfers
  FOR EACH ROW EXECUTE FUNCTION public.trg_block_deleted_wallet_ops();

DROP TRIGGER IF EXISTS trg_tithe_payments_block_deleted_wallet ON public.tithe_payments;
CREATE TRIGGER trg_tithe_payments_block_deleted_wallet
  BEFORE INSERT OR UPDATE ON public.tithe_payments
  FOR EACH ROW EXECUTE FUNCTION public.trg_block_deleted_wallet_ops();

DROP TRIGGER IF EXISTS trg_tithe_res_block_deleted_wallet ON public.tithe_reservations;
CREATE TRIGGER trg_tithe_res_block_deleted_wallet
  BEFORE INSERT OR UPDATE ON public.tithe_reservations
  FOR EACH ROW EXECUTE FUNCTION public.trg_block_deleted_wallet_ops();

DROP TRIGGER IF EXISTS trg_sav_alloc_block_deleted_wallet ON public.savings_allocations;
CREATE TRIGGER trg_sav_alloc_block_deleted_wallet
  BEFORE INSERT OR UPDATE ON public.savings_allocations
  FOR EACH ROW EXECUTE FUNCTION public.trg_block_deleted_wallet_ops();

DROP TRIGGER IF EXISTS trg_oth_res_block_deleted_wallet ON public.other_reserve_allocations;
CREATE TRIGGER trg_oth_res_block_deleted_wallet
  BEFORE INSERT OR UPDATE ON public.other_reserve_allocations
  FOR EACH ROW EXECUTE FUNCTION public.trg_block_deleted_wallet_ops();

DROP TRIGGER IF EXISTS trg_recurring_block_deleted_wallet ON public.recurring_transactions;
CREATE TRIGGER trg_recurring_block_deleted_wallet
  BEFORE INSERT OR UPDATE ON public.recurring_transactions
  FOR EACH ROW EXECUTE FUNCTION public.trg_block_deleted_wallet_ops();

-- 4. CATEGORIAS DE DESPESAS: SUBSTITUIR PELAS 6 CATEGORIAS + OBRIGATORIEDADE MANUAL
-- Preservar todas as referências históricas (soft deactivate das categorias antigas fora da lista)
UPDATE public.transaction_categories
SET is_active = FALSE
WHERE type = 'expense'
  AND is_system = FALSE
  AND name NOT IN (
    'Transporte',
    'Alimentação',
    'Casa',
    'Outro',
    'Compras pessoais',
    'Entretenimento e lazer'
  );

-- Garantir que as 6 categorias + 'Taxas financeiras' existem e estão activas para todos os utilizadores existentes
INSERT INTO public.transaction_categories (user_id, name, type, icon, color, is_system, is_active)
SELECT u.id, v.name, 'expense', v.icon, v.color, v.is_system, TRUE
FROM auth.users u
CROSS JOIN (
  VALUES
    ('Transporte', 'car', '#2563eb', FALSE),
    ('Alimentação', 'utensils', '#d97706', FALSE),
    ('Casa', 'home', '#0f766e', FALSE),
    ('Outro', 'circle-dot', '#475569', FALSE),
    ('Compras pessoais', 'shopping-bag', '#7c3aed', FALSE),
    ('Entretenimento e lazer', 'film', '#ea580c', FALSE),
    ('Taxas financeiras', 'receipt', '#64748b', TRUE)
) AS v(name, icon, color, is_system)
ON CONFLICT (user_id, type, name)
DO UPDATE SET
  icon = EXCLUDED.icon,
  color = EXCLUDED.color,
  is_system = EXCLUDED.is_system,
  is_active = TRUE;

-- Actualizar seed_user_defaults:
-- 1) Carteiras iniciais apenas se o utilizador ainda não tiver NENHUMA carteira (nunca ressuscita carteiras eliminadas!)
-- 2) Categorias de despesa exactamente as 6 solicitadas (+ Taxas financeiras do sistema)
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

  IF NOT EXISTS (SELECT 1 FROM public.financial_accounts WHERE user_id = p_user_id) THEN
    INSERT INTO public.financial_accounts (user_id, name, account_type, initial_balance, color, icon, sort_order)
    VALUES
      (p_user_id, 'Dinheiro físico', 'cash', 0.00, '#15803d', 'banknote', 1),
      (p_user_id, 'M-Pesa', 'mobile_wallet', 0.00, '#dc2626', 'smartphone', 2),
      (p_user_id, 'e-Mola', 'mobile_wallet', 0.00, '#ea580c', 'smartphone', 3),
      (p_user_id, 'BCI', 'bank', 0.00, '#1d4ed8', 'landmark', 4),
      (p_user_id, 'BIM', 'bank', 0.00, '#b91c1c', 'landmark', 5),
      (p_user_id, 'FNB', 'bank', 0.00, '#0f766e', 'landmark', 6),
      (p_user_id, 'Moza Banco', 'bank', 0.00, '#0369a1', 'landmark', 7);
  END IF;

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

  INSERT INTO public.transaction_categories (user_id, name, type, icon, color, is_system, is_active)
  VALUES
    (p_user_id, 'Transporte', 'expense', 'car', '#2563eb', FALSE, TRUE),
    (p_user_id, 'Alimentação', 'expense', 'utensils', '#d97706', FALSE, TRUE),
    (p_user_id, 'Casa', 'expense', 'home', '#0f766e', FALSE, TRUE),
    (p_user_id, 'Outro', 'expense', 'circle-dot', '#475569', FALSE, TRUE),
    (p_user_id, 'Compras pessoais', 'expense', 'shopping-bag', '#7c3aed', FALSE, TRUE),
    (p_user_id, 'Entretenimento e lazer', 'expense', 'film', '#ea580c', FALSE, TRUE),
    (p_user_id, 'Taxas financeiras', 'expense', 'receipt', '#64748b', TRUE, TRUE)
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
    SELECT id INTO v_mpesa_id FROM public.financial_accounts WHERE user_id = p_user_id AND name = 'M-Pesa' AND deleted_at IS NULL LIMIT 1;
    SELECT id INTO v_emola_id FROM public.financial_accounts WHERE user_id = p_user_id AND name = 'e-Mola' AND deleted_at IS NULL LIMIT 1;

    IF v_mpesa_id IS NOT NULL THEN
      INSERT INTO public.transfer_fee_rules (user_id, name, from_account_id, to_account_type, min_amount, max_amount, fee_type, fixed_fee, percentage_fee, default_fee_mode)
      VALUES (p_user_id, 'M-Pesa para Conta Bancária', v_mpesa_id, 'bank', 0, NULL, 'fixed', 50.00, 0, 'additional');
    END IF;
    IF v_emola_id IS NOT NULL THEN
      INSERT INTO public.transfer_fee_rules (user_id, name, from_account_id, to_account_type, min_amount, max_amount, fee_type, fixed_fee, percentage_fee, default_fee_mode)
      VALUES (p_user_id, 'e-Mola para Conta Bancária', v_emola_id, 'bank', 0, NULL, 'fixed', 35.00, 0, 'additional');
    END IF;
    INSERT INTO public.transfer_fee_rules (user_id, name, from_account_id, to_account_type, min_amount, max_amount, fee_type, fixed_fee, percentage_fee, default_fee_mode)
    VALUES (p_user_id, 'Transferência entre Bancos', NULL, 'bank', 0, NULL, 'fixed', 25.00, 0, 'additional');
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

-- 5. EXIGIR CATEGORIA NAS DESPESAS (BACKEND RPCs + GATILHO DE SEGURANÇA)
CREATE OR REPLACE FUNCTION public.create_expense_transaction(
  p_account_id UUID,
  p_category_id UUID,
  p_amount NUMERIC(14, 2),
  p_description TEXT,
  p_transaction_date DATE DEFAULT CURRENT_DATE,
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
  v_tx public.transactions%ROWTYPE;
  v_avail_after NUMERIC(14, 2);
  v_real_after NUMERIC(14, 2);
  v_cat_valid BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF p_account_id IS NULL THEN
    RAISE EXCEPTION 'A conta ou carteira de origem é obrigatória.';
  END IF;
  IF p_category_id IS NULL THEN
    RAISE EXCEPTION 'Seleccione uma categoria para continuar.';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'O valor da despesa deve ser superior a zero.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.financial_accounts
    WHERE id = p_account_id AND user_id = v_uid AND deleted_at IS NULL AND is_active = TRUE
  ) THEN
    IF EXISTS (SELECT 1 FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid AND deleted_at IS NOT NULL) THEN
      RAISE EXCEPTION 'Esta carteira foi eliminada e não pode ser utilizada em novas operações.';
    END IF;
    RAISE EXCEPTION 'Conta de origem inválida.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.transaction_categories
    WHERE id = p_category_id AND user_id = v_uid AND type = 'expense'
  ) INTO v_cat_valid;

  IF NOT v_cat_valid THEN
    RAISE EXCEPTION 'Seleccione uma categoria para continuar.';
  END IF;

  INSERT INTO public.transactions (
    user_id, account_id, category_id, type, amount, description, notes,
    transaction_date, apply_tithe, idempotency_key
  )
  VALUES (
    v_uid, p_account_id, p_category_id, 'expense', ROUND(p_amount, 2),
    TRIM(COALESCE(p_description, '')), COALESCE(p_notes, ''),
    COALESCE(p_transaction_date, CURRENT_DATE), FALSE, p_idempotency_key
  )
  RETURNING * INTO v_tx;

  PERFORM public.evaluate_expense_alerts(v_uid, p_account_id, p_category_id, v_tx.amount, v_tx.transaction_date, v_tx.id);

  SELECT real_balance, available_balance
  INTO v_real_after, v_avail_after
  FROM public.v_account_balances
  WHERE id = p_account_id AND user_id = v_uid;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'transaction', v_tx.id, 'create',
    format('Despesa registada: %s MT (%s)', v_tx.amount, COALESCE(NULLIF(v_tx.description, ''), 'Sem descrição')),
    to_jsonb(v_tx)
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'transaction', to_jsonb(v_tx),
    'account_real_balance', v_real_after,
    'account_available_balance', v_avail_after
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_expense_transaction(
  p_transaction_id UUID,
  p_account_id UUID,
  p_category_id UUID,
  p_amount NUMERIC(14, 2),
  p_description TEXT,
  p_transaction_date DATE,
  p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_old_tx public.transactions%ROWTYPE;
  v_new_tx public.transactions%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF p_account_id IS NULL THEN
    RAISE EXCEPTION 'A conta ou carteira de origem é obrigatória.';
  END IF;
  IF p_category_id IS NULL THEN
    RAISE EXCEPTION 'Seleccione uma categoria para continuar.';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'O valor deve ser superior a zero.';
  END IF;

  SELECT * INTO v_old_tx
  FROM public.transactions
  WHERE id = p_transaction_id AND user_id = v_uid AND type = 'expense'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Despesa não encontrada.';
  END IF;
  IF v_old_tx.is_transfer_fee THEN
    RAISE EXCEPTION 'Taxas de transferência devem ser geridas através da transferência associada.';
  END IF;

  PERFORM public.check_account_not_deleted(p_account_id);

  UPDATE public.transactions
  SET
    account_id = p_account_id,
    category_id = p_category_id,
    amount = ROUND(p_amount, 2),
    description = TRIM(COALESCE(p_description, '')),
    transaction_date = p_transaction_date,
    notes = COALESCE(p_notes, '')
  WHERE id = p_transaction_id AND user_id = v_uid
  RETURNING * INTO v_new_tx;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, before_data, after_data)
  VALUES (
    v_uid, 'transaction', v_new_tx.id, 'update',
    format('Despesa editada: %s MT → %s MT', v_old_tx.amount, v_new_tx.amount),
    to_jsonb(v_old_tx),
    to_jsonb(v_new_tx)
  );

  RETURN jsonb_build_object('ok', TRUE, 'transaction', to_jsonb(v_new_tx));
END;
$$;

DROP FUNCTION IF EXISTS public.confirm_recurring_transaction(UUID, DATE);
CREATE OR REPLACE FUNCTION public.confirm_recurring_transaction(
  p_recurring_id UUID,
  p_execution_date DATE DEFAULT CURRENT_DATE,
  p_category_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_rec public.recurring_transactions%ROWTYPE;
  v_next_date DATE;
  v_result JSONB;
  v_tx_id UUID;
  v_effective_cat UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;

  SELECT * INTO v_rec
  FROM public.recurring_transactions
  WHERE id = p_recurring_id AND user_id = v_uid AND is_active = TRUE
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Movimentação recorrente não encontrada ou inactiva.';
  END IF;

  PERFORM public.check_account_not_deleted(v_rec.account_id);

  v_effective_cat := COALESCE(p_category_id, v_rec.category_id);

  IF v_rec.type = 'income' THEN
    v_result := public.create_income_transaction(
      v_rec.account_id, v_effective_cat, v_rec.amount, v_rec.description,
      COALESCE(p_execution_date, CURRENT_DATE), v_rec.notes, v_rec.apply_tithe, NULL
    );
  ELSE
    IF v_effective_cat IS NULL THEN
      RAISE EXCEPTION 'Seleccione uma categoria para continuar.';
    END IF;
    v_result := public.create_expense_transaction(
      v_rec.account_id, v_effective_cat, v_rec.amount, v_rec.description,
      COALESCE(p_execution_date, CURRENT_DATE), v_rec.notes, NULL
    );
  END IF;

  v_tx_id := (v_result->'transaction'->>'id')::UUID;
  UPDATE public.transactions SET recurring_id = v_rec.id WHERE id = v_tx_id AND user_id = v_uid;

  IF v_rec.frequency = 'weekly' THEN
    v_next_date := (v_rec.next_due_date + INTERVAL '7 days')::DATE;
  ELSE
    v_next_date := (v_rec.next_due_date + INTERVAL '1 month')::DATE;
  END IF;

  UPDATE public.recurring_transactions
  SET last_confirmed_date = COALESCE(p_execution_date, CURRENT_DATE),
      next_due_date = v_next_date
  WHERE id = v_rec.id AND user_id = v_uid;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'next_due_date', v_next_date,
    'transaction_result', v_result
  );
END;
$$;

-- Gatilho de segurança para impedir despesas reais sem categoria (exceto taxas automáticas de transferência)
CREATE OR REPLACE FUNCTION public.trg_require_expense_category()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF NEW.type = 'expense' AND NOT COALESCE(NEW.is_transfer_fee, FALSE) AND NEW.category_id IS NULL THEN
    RAISE EXCEPTION 'Seleccione uma categoria para continuar.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_require_expense_category ON public.transactions;
CREATE TRIGGER trg_transactions_require_expense_category
  BEFORE INSERT OR UPDATE OF type, category_id ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.trg_require_expense_category();

