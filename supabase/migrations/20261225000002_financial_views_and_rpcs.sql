-- ============================================================================
-- MIGRATION 002: Vistas Contabilísticas Exactas, Inicialização e RPCs Atómicas
-- ============================================================================

-- ============================================================================
-- 1. VISTAS FINANCEIRAS (security_invoker = true => aplica RLS automaticamente)
-- ============================================================================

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
      SUM(CASE WHEN allocation_type = 'deposit' THEN amount ELSE -amount END),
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

-- Vista resumo global do dízimo do utilizador
CREATE OR REPLACE VIEW public.v_tithe_summary
WITH (security_invoker = true) AS
SELECT
  u.id AS user_id,
  COALESCE(r.total_reserved, 0)::NUMERIC(14, 2) AS total_reserved,
  COALESCE(p.total_paid, 0)::NUMERIC(14, 2) AS total_paid,
  GREATEST(0::NUMERIC(14, 2), COALESCE(r.total_reserved, 0) - COALESCE(p.total_paid, 0))::NUMERIC(14, 2) AS total_pending,
  GREATEST(0::NUMERIC(14, 2), COALESCE(p.total_paid, 0) - COALESCE(r.total_reserved, 0))::NUMERIC(14, 2) AS tithe_credit
FROM public.profiles u
LEFT JOIN (
  SELECT user_id, SUM(reserved_amount)::NUMERIC(14, 2) AS total_reserved
  FROM public.tithe_reservations
  WHERE status = 'active'
  GROUP BY user_id
) r ON r.user_id = u.id
LEFT JOIN (
  SELECT user_id, SUM(amount)::NUMERIC(14, 2) AS total_paid
  FROM public.tithe_payments
  GROUP BY user_id
) p ON p.user_id = u.id;

-- Vista resumo de objectivos de poupança
CREATE OR REPLACE VIEW public.v_savings_goals_summary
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
    SUM(CASE WHEN sa.allocation_type = 'deposit' THEN sa.amount ELSE -sa.amount END),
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
              COALESCE(SUM(CASE WHEN sa.allocation_type = 'deposit' THEN sa.amount ELSE -sa.amount END), 0)
            ) / g.target_amount
          ) * 100,
          2
        )
      )
    ELSE 0::NUMERIC(6, 2)
  END AS progress_percent
FROM public.savings_goals g
LEFT JOIN public.savings_allocations sa ON sa.goal_id = g.id
GROUP BY g.id;

-- ============================================================================
-- 2. INICIALIZAÇÃO AUTOMÁTICA DE NOVO UTILIZADOR (Contas, Categorias, Poupanças)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.seed_user_defaults(p_user_id UUID, p_email TEXT, p_full_name TEXT DEFAULT '')
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mpesa_id UUID;
  v_emola_id UUID;
  v_bci_id UUID;
BEGIN
  -- 1. Perfil
  INSERT INTO public.profiles (id, email, full_name, currency, locale)
  VALUES (p_user_id, COALESCE(p_email, ''), COALESCE(NULLIF(p_full_name, ''), split_part(COALESCE(p_email, ''), '@', 1)), 'MT', 'pt-MZ')
  ON CONFLICT (id) DO NOTHING;

  -- 2. Definições do utilizador
  INSERT INTO public.user_settings (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  -- 3. Carteiras e Contas iniciais obrigatórias (Moçambique)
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

  -- 4. Categorias iniciais de Entradas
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

  -- 5. Categorias iniciais de Despesas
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

  -- 6. Objectivos de poupança iniciais (se ainda não existirem)
  IF NOT EXISTS (SELECT 1 FROM public.savings_goals WHERE user_id = p_user_id) THEN
    INSERT INTO public.savings_goals (user_id, name, target_amount, description, icon, color)
    VALUES
      (p_user_id, 'Reserva de emergência', 50000.00, 'Fundo de segurança para imprevistos (3 a 6 meses de despesas).', 'shield', '#0f766e'),
      (p_user_id, 'Comprar algo importante', 25000.00, 'Equipamento, mobiliário ou compra planeada.', 'shopping-cart', '#1d4ed8'),
      (p_user_id, 'Investimentos', 100000.00, 'Capital reservado para aplicações e crescimento patrimonial.', 'trending-up', '#15803d'),
      (p_user_id, 'Objectivos pessoais', 15000.00, 'Formação, viagens ou projectos pessoais.', 'target', '#0369a1');
  END IF;

  -- 7. Regras de taxas habituais em Moçambique (editáveis pelo utilizador)
  IF NOT EXISTS (SELECT 1 FROM public.transfer_fee_rules WHERE user_id = p_user_id) THEN
    SELECT id INTO v_mpesa_id FROM public.financial_accounts WHERE user_id = p_user_id AND name = 'M-Pesa' LIMIT 1;
    SELECT id INTO v_emola_id FROM public.financial_accounts WHERE user_id = p_user_id AND name = 'e-Mola' LIMIT 1;
    SELECT id INTO v_bci_id FROM public.financial_accounts WHERE user_id = p_user_id AND name = 'BCI' LIMIT 1;

    INSERT INTO public.transfer_fee_rules (user_id, name, from_account_id, to_account_type, min_amount, max_amount, fee_type, fixed_fee, percentage_fee, default_fee_mode)
    VALUES
      (p_user_id, 'M-Pesa para Conta Bancária', v_mpesa_id, 'bank', 0, NULL, 'fixed', 50.00, 0, 'additional'),
      (p_user_id, 'e-Mola para Conta Bancária', v_emola_id, 'bank', 0, NULL, 'fixed', 35.00, 0, 'additional'),
      (p_user_id, 'Transferência entre Bancos', NULL, 'bank', 0, NULL, 'fixed', 25.00, 0, 'additional');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.seed_user_defaults(
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', '')
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- RPC chamável pelo frontend caso um utilizador antigo precise garantir inicialização
CREATE OR REPLACE FUNCTION public.ensure_user_initialized()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
  PERFORM public.seed_user_defaults(v_uid, COALESCE(v_email, ''), '');
  RETURN jsonb_build_object('ok', TRUE, 'user_id', v_uid);
END;
$$;

-- ============================================================================
-- 3. FUNÇÃO INTERNA DE ALERTAS FINANCEIROS (Orçamentos, Saldo Baixo, Despesa Incomum)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.evaluate_expense_alerts(
  p_user_id UUID,
  p_account_id UUID,
  p_category_id UUID,
  p_amount NUMERIC(14, 2),
  p_date DATE,
  p_tx_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_settings public.user_settings%ROWTYPE;
  v_budget_cat RECORD;
  v_spent NUMERIC(14, 2);
  v_pct NUMERIC(8, 2);
  v_cat_name TEXT;
  v_acc_name TEXT;
  v_avail NUMERIC(14, 2);
  v_avg_amount NUMERIC(14, 2);
  v_tx_count INTEGER;
  v_year INTEGER := EXTRACT(YEAR FROM p_date)::INTEGER;
  v_month INTEGER := EXTRACT(MONTH FROM p_date)::INTEGER;
BEGIN
  SELECT * INTO v_settings FROM public.user_settings WHERE user_id = p_user_id;

  -- A) Verificar limites de orçamento mensal por categoria
  IF p_category_id IS NOT NULL THEN
    SELECT bc.*, tc.name AS category_name
    INTO v_budget_cat
    FROM public.budget_categories bc
    JOIN public.monthly_budgets mb ON mb.id = bc.monthly_budget_id
    JOIN public.transaction_categories tc ON tc.id = bc.category_id
    WHERE mb.user_id = p_user_id
      AND mb.year = v_year
      AND mb.month = v_month
      AND bc.category_id = p_category_id
      AND bc.limit_amount > 0
    LIMIT 1;

    IF FOUND THEN
      SELECT COALESCE(SUM(amount), 0)::NUMERIC(14, 2)
      INTO v_spent
      FROM public.transactions
      WHERE user_id = p_user_id
        AND type = 'expense'
        AND category_id = p_category_id
        AND EXTRACT(YEAR FROM transaction_date) = v_year
        AND EXTRACT(MONTH FROM transaction_date) = v_month;

      v_pct := ROUND((v_spent / v_budget_cat.limit_amount) * 100, 1);

      IF v_spent > v_budget_cat.limit_amount AND NOT v_budget_cat.alert_exceeded_sent THEN
        INSERT INTO public.notifications (user_id, type, severity, title, message, reference_id, reference_type)
        VALUES (
          p_user_id,
          'budget_exceeded',
          'critical',
          'Orçamento ultrapassado: ' || v_budget_cat.category_name,
          format('Gastou %s MT de %s MT (%s%%) em %s neste mês.', v_spent, v_budget_cat.limit_amount, v_pct, v_budget_cat.category_name),
          v_budget_cat.id,
          'budget_category'
        );
        UPDATE public.budget_categories
        SET alert_exceeded_sent = TRUE, alert_100_sent = TRUE, alert_80_sent = TRUE
        WHERE id = v_budget_cat.id;

      ELSIF v_pct >= 100 AND NOT v_budget_cat.alert_100_sent THEN
        INSERT INTO public.notifications (user_id, type, severity, title, message, reference_id, reference_type)
        VALUES (
          p_user_id,
          'budget_100',
          'warning',
          '100% do orçamento atingido: ' || v_budget_cat.category_name,
          format('Atingiu o limite mensal de %s MT em %s.', v_budget_cat.limit_amount, v_budget_cat.category_name),
          v_budget_cat.id,
          'budget_category'
        );
        UPDATE public.budget_categories
        SET alert_100_sent = TRUE, alert_80_sent = TRUE
        WHERE id = v_budget_cat.id;

      ELSIF v_pct >= 80 AND NOT v_budget_cat.alert_80_sent THEN
        INSERT INTO public.notifications (user_id, type, severity, title, message, reference_id, reference_type)
        VALUES (
          p_user_id,
          'budget_80',
          'warning',
          '80% do orçamento atingido: ' || v_budget_cat.category_name,
          format('Já utilizou %s%% (%s MT de %s MT) do orçamento de %s.', v_pct, v_spent, v_budget_cat.limit_amount, v_budget_cat.category_name),
          v_budget_cat.id,
          'budget_category'
        );
        UPDATE public.budget_categories
        SET alert_80_sent = TRUE
        WHERE id = v_budget_cat.id;
      END IF;
    END IF;

    -- B) Verificar despesa fora do padrão habitual
    SELECT COUNT(*), COALESCE(AVG(amount), 0)::NUMERIC(14, 2)
    INTO v_tx_count, v_avg_amount
    FROM public.transactions
    WHERE user_id = p_user_id
      AND type = 'expense'
      AND category_id = p_category_id
      AND id <> p_tx_id
      AND transaction_date >= (p_date - INTERVAL '90 days');

    IF v_tx_count >= 3 AND v_avg_amount > 0 AND p_amount >= (v_avg_amount * COALESCE(v_settings.unusual_expense_multiplier, 2.00)) THEN
      SELECT name INTO v_cat_name FROM public.transaction_categories WHERE id = p_category_id;
      INSERT INTO public.notifications (user_id, type, severity, title, message, reference_id, reference_type)
      VALUES (
        p_user_id,
        'unusual_expense',
        'warning',
        'Despesa fora do padrão habitual',
        format('Registo de %s MT em %s é significativamente superior à sua média habitual (%s MT).', p_amount, COALESCE(v_cat_name, 'Despesa'), v_avg_amount),
        p_tx_id,
        'transaction'
      );
    END IF;
  END IF;

  -- C) Verificar saldo disponível baixo na conta
  SELECT name, available_balance
  INTO v_acc_name, v_avail
  FROM public.v_account_balances
  WHERE id = p_account_id AND user_id = p_user_id;

  IF FOUND AND v_avail < COALESCE(v_settings.low_balance_threshold, 1000.00) THEN
    INSERT INTO public.notifications (user_id, type, severity, title, message, reference_id, reference_type)
    VALUES (
      p_user_id,
      'low_balance',
      CASE WHEN v_avail < 0 THEN 'critical' ELSE 'warning' END,
      CASE WHEN v_avail < 0 THEN 'Saldo disponível negativo: ' || v_acc_name ELSE 'Saldo disponível baixo: ' || v_acc_name END,
      format('A conta %s tem agora %s MT de saldo disponível.', v_acc_name, v_avail),
      p_account_id,
      'account'
    );
  END IF;
END;
$$;

-- ============================================================================
-- 4. RPCs ATÓMICAS DE MOVIMENTAÇÕES FINANCEIRAS
-- ============================================================================

-- 4.1 Criar Entrada (com Dízimo de 10% activado por predefinição)
CREATE OR REPLACE FUNCTION public.create_income_transaction(
  p_account_id UUID,
  p_category_id UUID,
  p_amount NUMERIC(14, 2),
  p_description TEXT,
  p_transaction_date DATE DEFAULT CURRENT_DATE,
  p_notes TEXT DEFAULT '',
  p_apply_tithe BOOLEAN DEFAULT TRUE,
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
  v_tithe_rate NUMERIC(5, 4) := 0.1000;
  v_tithe_amount NUMERIC(14, 2) := 0.00;
  v_tithe_id UUID := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'O valor da entrada deve ser superior a zero.';
  END IF;

  -- Verificar se a conta pertence ao utilizador
  IF NOT EXISTS (SELECT 1 FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid) THEN
    RAISE EXCEPTION 'Conta de destino inválida.';
  END IF;

  -- Taxa de dízimo configurada (padrão 10%)
  SELECT COALESCE(default_tithe_rate, 0.1000) INTO v_tithe_rate
  FROM public.user_settings WHERE user_id = v_uid;

  INSERT INTO public.transactions (
    user_id, account_id, category_id, type, amount, description, notes,
    transaction_date, apply_tithe, idempotency_key
  )
  VALUES (
    v_uid, p_account_id, p_category_id, 'income', ROUND(p_amount, 2),
    TRIM(COALESCE(p_description, '')), COALESCE(p_notes, ''),
    COALESCE(p_transaction_date, CURRENT_DATE), COALESCE(p_apply_tithe, TRUE),
    p_idempotency_key
  )
  RETURNING * INTO v_tx;

  IF COALESCE(p_apply_tithe, TRUE) THEN
    v_tithe_amount := ROUND(v_tx.amount * v_tithe_rate, 2);
    INSERT INTO public.tithe_reservations (
      user_id, transaction_id, account_id, base_amount, tithe_rate, reserved_amount, status
    )
    VALUES (
      v_uid, v_tx.id, p_account_id, v_tx.amount, v_tithe_rate, v_tithe_amount, 'active'
    )
    RETURNING id INTO v_tithe_id;
  END IF;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'transaction', v_tx.id, 'create',
    format('Entrada registada: %s MT (%s)', v_tx.amount, COALESCE(NULLIF(v_tx.description, ''), 'Sem descrição')),
    jsonb_build_object(
      'transaction', to_jsonb(v_tx),
      'tithe_reserved', v_tithe_amount
    )
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'transaction', to_jsonb(v_tx),
    'tithe_reservation_id', v_tithe_id,
    'tithe_reserved', v_tithe_amount,
    'available_added', (v_tx.amount - v_tithe_amount)
  );
END;
$$;

-- 4.2 Editar Entrada (recalcula dízimo, preserva histórico de auditoria e detecta excesso pago)
CREATE OR REPLACE FUNCTION public.update_income_transaction(
  p_transaction_id UUID,
  p_account_id UUID,
  p_category_id UUID,
  p_amount NUMERIC(14, 2),
  p_description TEXT,
  p_transaction_date DATE,
  p_notes TEXT DEFAULT '',
  p_apply_tithe BOOLEAN DEFAULT TRUE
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
  v_old_tithe public.tithe_reservations%ROWTYPE;
  v_tithe_rate NUMERIC(5, 4) := 0.1000;
  v_new_tithe NUMERIC(14, 2) := 0.00;
  v_total_reserved NUMERIC(14, 2);
  v_total_paid NUMERIC(14, 2);
  v_overpaid NUMERIC(14, 2) := 0.00;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'O valor deve ser superior a zero.';
  END IF;

  SELECT * INTO v_old_tx
  FROM public.transactions
  WHERE id = p_transaction_id AND user_id = v_uid AND type = 'income'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entrada não encontrada.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid) THEN
    RAISE EXCEPTION 'Conta de destino inválida.';
  END IF;

  SELECT * INTO v_old_tithe
  FROM public.tithe_reservations
  WHERE transaction_id = p_transaction_id AND user_id = v_uid;

  SELECT COALESCE(default_tithe_rate, 0.1000) INTO v_tithe_rate
  FROM public.user_settings WHERE user_id = v_uid;

  UPDATE public.transactions
  SET
    account_id = p_account_id,
    category_id = p_category_id,
    amount = ROUND(p_amount, 2),
    description = TRIM(COALESCE(p_description, '')),
    transaction_date = p_transaction_date,
    notes = COALESCE(p_notes, ''),
    apply_tithe = COALESCE(p_apply_tithe, FALSE)
  WHERE id = p_transaction_id AND user_id = v_uid
  RETURNING * INTO v_new_tx;

  IF COALESCE(p_apply_tithe, FALSE) THEN
    v_new_tithe := ROUND(v_new_tx.amount * COALESCE(v_old_tithe.tithe_rate, v_tithe_rate), 2);
    IF v_old_tithe.id IS NOT NULL THEN
      UPDATE public.tithe_reservations
      SET
        account_id = p_account_id,
        base_amount = v_new_tx.amount,
        reserved_amount = v_new_tithe,
        status = 'active'
      WHERE id = v_old_tithe.id;
    ELSE
      INSERT INTO public.tithe_reservations (
        user_id, transaction_id, account_id, base_amount, tithe_rate, reserved_amount, status
      )
      VALUES (
        v_uid, v_new_tx.id, p_account_id, v_new_tx.amount, v_tithe_rate, v_new_tithe, 'active'
      );
    END IF;
  ELSE
    IF v_old_tithe.id IS NOT NULL THEN
      UPDATE public.tithe_reservations
      SET reserved_amount = 0.00, status = 'cancelled', notes = 'Dízimo desactivado na edição da entrada.'
      WHERE id = v_old_tithe.id;
    END IF;
  END IF;

  -- Verificar consistência com pagamentos de dízimo já efectuados (nunca apagar pagamentos!)
  SELECT COALESCE(SUM(reserved_amount), 0)::NUMERIC(14, 2)
  INTO v_total_reserved
  FROM public.tithe_reservations
  WHERE user_id = v_uid AND status = 'active';

  SELECT COALESCE(SUM(amount), 0)::NUMERIC(14, 2)
  INTO v_total_paid
  FROM public.tithe_payments
  WHERE user_id = v_uid;

  IF v_total_paid > v_total_reserved THEN
    v_overpaid := v_total_paid - v_total_reserved;
    INSERT INTO public.notifications (user_id, type, severity, title, message, reference_id, reference_type)
    VALUES (
      v_uid,
      'tithe_reconciliation',
      'warning',
      'Reconciliação de dízimo necessária',
      format('Após editar esta entrada, os pagamentos de dízimo já efectuados (%s MT) excedem o total reservado (%s MT) em %s MT. Os pagamentos existentes foram preservados como crédito.', v_total_paid, v_total_reserved, v_overpaid),
      v_new_tx.id,
      'transaction'
    );
  END IF;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, before_data, after_data)
  VALUES (
    v_uid, 'transaction', v_new_tx.id, 'update',
    format('Entrada editada: %s MT → %s MT (Dízimo: %s MT → %s MT)', v_old_tx.amount, v_new_tx.amount, COALESCE(v_old_tithe.reserved_amount, 0), v_new_tithe),
    jsonb_build_object('transaction', to_jsonb(v_old_tx), 'tithe_reserved', COALESCE(v_old_tithe.reserved_amount, 0)),
    jsonb_build_object('transaction', to_jsonb(v_new_tx), 'tithe_reserved', v_new_tithe, 'tithe_credit', v_overpaid)
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'transaction', to_jsonb(v_new_tx),
    'tithe_reserved', v_new_tithe,
    'tithe_reconciliation_warning', (v_overpaid > 0),
    'tithe_credit', v_overpaid
  );
END;
$$;

-- 4.3 Criar Despesa (permite saldo negativo, emite alertas automáticos)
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
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF p_account_id IS NULL THEN
    RAISE EXCEPTION 'A conta ou carteira de origem é obrigatória.';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'O valor da despesa deve ser superior a zero.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid) THEN
    RAISE EXCEPTION 'Conta de origem inválida.';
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

-- 4.4 Editar Despesa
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

-- 4.5 Eliminar Movimentação com Reconciliação Explícita de Dízimo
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

        -- Reconciliação explícita: preserva pagamentos já feitos, marca reserva como reconciliada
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

-- 4.6 Registar Pagamento de Dízimo (parcial ou total, sem duplicar despesa nem criar nova reserva)
CREATE OR REPLACE FUNCTION public.create_tithe_payment(
  p_account_id UUID,
  p_amount NUMERIC(14, 2),
  p_payment_date DATE DEFAULT CURRENT_DATE,
  p_notes TEXT DEFAULT '',
  p_reserve_account_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_reserve_acc UUID := COALESCE(p_reserve_account_id, p_account_id);
  v_tx public.transactions%ROWTYPE;
  v_payment public.tithe_payments%ROWTYPE;
  v_acc_tithe_reserved NUMERIC(14, 2);
  v_best_reserve_acc UUID;
  v_summary RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'O valor do pagamento do dízimo deve ser superior a zero.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid) THEN
    RAISE EXCEPTION 'Conta de pagamento inválida.';
  END IF;

  -- Se o utilizador não indicou explicitamente de qual conta abater a reserva,
  -- usar a própria conta de pagamento se tiver reserva; caso contrário, a conta com maior reserva pendente.
  IF p_reserve_account_id IS NULL THEN
    SELECT tithe_reserved INTO v_acc_tithe_reserved
    FROM public.v_account_balances WHERE id = p_account_id AND user_id = v_uid;

    IF COALESCE(v_acc_tithe_reserved, 0) < p_amount THEN
      SELECT id INTO v_best_reserve_acc
      FROM public.v_account_balances
      WHERE user_id = v_uid AND tithe_reserved > 0
      ORDER BY tithe_reserved DESC
      LIMIT 1;
      IF v_best_reserve_acc IS NOT NULL AND COALESCE(v_acc_tithe_reserved, 0) = 0 THEN
        v_reserve_acc := v_best_reserve_acc;
      END IF;
    END IF;
  END IF;

  -- 1. Registar saída real da conta seleccionada (type = 'tithe_payment' => NÃO é despesa duplicada nem gera dízimo!)
  INSERT INTO public.transactions (
    user_id, account_id, category_id, type, amount, description, notes, transaction_date, apply_tithe
  )
  VALUES (
    v_uid, p_account_id, NULL, 'tithe_payment', ROUND(p_amount, 2),
    'Pagamento de Dízimo', COALESCE(p_notes, ''), COALESCE(p_payment_date, CURRENT_DATE), FALSE
  )
  RETURNING * INTO v_tx;

  -- 2. Registar em tithe_payments ligado à transacção real
  INSERT INTO public.tithe_payments (
    user_id, account_id, reserve_account_id, transaction_id, amount, payment_date, notes
  )
  VALUES (
    v_uid, p_account_id, v_reserve_acc, v_tx.id, v_tx.amount, v_tx.transaction_date, COALESCE(p_notes, '')
  )
  RETURNING * INTO v_payment;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'tithe_payment', v_payment.id, 'create',
    format('Pagamento de dízimo registado: %s MT', v_payment.amount),
    to_jsonb(v_payment)
  );

  SELECT * INTO v_summary FROM public.v_tithe_summary WHERE user_id = v_uid;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'payment', to_jsonb(v_payment),
    'transaction', to_jsonb(v_tx),
    'summary', to_jsonb(v_summary)
  );
END;
$$;

-- 4.7 Eliminar Pagamento de Dízimo (reverte saída real e restaura pendente atomicamente)
CREATE OR REPLACE FUNCTION public.delete_tithe_payment(p_payment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_pay public.tithe_payments%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;

  SELECT * INTO v_pay
  FROM public.tithe_payments
  WHERE id = p_payment_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pagamento de dízimo não encontrado.';
  END IF;

  DELETE FROM public.tithe_payments WHERE id = p_payment_id AND user_id = v_uid;

  IF v_pay.transaction_id IS NOT NULL THEN
    DELETE FROM public.transactions WHERE id = v_pay.transaction_id AND user_id = v_uid;
  END IF;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, before_data)
  VALUES (
    v_uid, 'tithe_payment', v_pay.id, 'delete',
    format('Pagamento de dízimo eliminado: %s MT', v_pay.amount),
    to_jsonb(v_pay)
  );

  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- 4.8 Transferência Atómica entre Contas (com Taxa como Despesa Financeira e Reserva de Dízimo opcional)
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
  p_notes TEXT DEFAULT ''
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
  v_total_debited NUMERIC(14, 2);
  v_net_received NUMERIC(14, 2);
  v_from_name TEXT;
  v_to_name TEXT;
  v_from_tithe NUMERIC(14, 2);
  v_fee_cat_id UUID;
  v_transfer public.transfers%ROWTYPE;
  v_fee_tx public.transactions%ROWTYPE;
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

  SELECT name, tithe_reserved INTO v_from_name, v_from_tithe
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

  IF v_tithe_move > v_net_received THEN
    RAISE EXCEPTION 'A reserva de dízimo acompanhada não pode exceder o valor recebido no destino.';
  END IF;

  INSERT INTO public.transfers (
    user_id, from_account_id, to_account_id, amount, fee_amount, fee_mode,
    fee_rule_id, total_debited, net_received, tithe_reserve_transferred,
    transfer_date, description, notes
  )
  VALUES (
    v_uid, p_from_account_id, p_to_account_id, v_amount, v_fee, p_fee_mode,
    p_fee_rule_id, v_total_debited, v_net_received, v_tithe_move,
    COALESCE(p_transfer_date, CURRENT_DATE),
    COALESCE(NULLIF(TRIM(p_description), ''), format('Transferência %s → %s', v_from_name, v_to_name)),
    COALESCE(p_notes, '')
  )
  RETURNING * INTO v_transfer;

  -- Se houver taxa > 0, registar atomicamente como despesa financeira na conta de origem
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
  END IF;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'transfer', v_transfer.id, 'create',
    format('Transferência %s → %s: %s MT (Taxa: %s MT, Recebido: %s MT)', v_from_name, v_to_name, v_amount, v_fee, v_net_received),
    jsonb_build_object('transfer', to_jsonb(v_transfer), 'fee_transaction_id', v_fee_tx.id)
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'transfer', to_jsonb(v_transfer),
    'fee_transaction', CASE WHEN v_fee > 0 THEN to_jsonb(v_fee_tx) ELSE NULL END
  );
END;
$$;

-- 4.9 Eliminar Transferência (elimina em cascata a taxa associada e regista auditoria)
CREATE OR REPLACE FUNCTION public.delete_transfer(p_transfer_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_tr public.transfers%ROWTYPE;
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

  -- A FK ON DELETE CASCADE em transactions.transfer_id remove automaticamente a despesa de taxa associada
  DELETE FROM public.transfers WHERE id = p_transfer_id AND user_id = v_uid;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, before_data)
  VALUES (
    v_uid, 'transfer', v_tr.id, 'delete',
    format('Transferência eliminada: %s MT (Taxa: %s MT)', v_tr.amount, v_tr.fee_amount),
    to_jsonb(v_tr)
  );

  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- 4.10 Alocação / Retirada de Poupança (reserva virtual associada a conta real)
CREATE OR REPLACE FUNCTION public.record_savings_allocation(
  p_goal_id UUID,
  p_account_id UUID,
  p_allocation_type TEXT,
  p_amount NUMERIC(14, 2),
  p_allocation_date DATE DEFAULT CURRENT_DATE,
  p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amount NUMERIC(14, 2) := ROUND(COALESCE(p_amount, 0), 2);
  v_goal_name TEXT;
  v_goal_acc_balance NUMERIC(14, 2);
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

  SELECT name INTO v_goal_name
  FROM public.savings_goals WHERE id = p_goal_id AND user_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Objectivo de poupança não encontrado.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid) THEN
    RAISE EXCEPTION 'Conta inválida.';
  END IF;

  IF p_allocation_type = 'withdrawal' THEN
    SELECT COALESCE(SUM(CASE WHEN allocation_type = 'deposit' THEN amount ELSE -amount END), 0)::NUMERIC(14, 2)
    INTO v_goal_acc_balance
    FROM public.savings_allocations
    WHERE user_id = v_uid AND goal_id = p_goal_id AND account_id = p_account_id;

    IF v_amount > v_goal_acc_balance THEN
      RAISE EXCEPTION 'O valor a retirar (% MT) excede o saldo reservado deste objectivo nesta conta (% MT).', v_amount, v_goal_acc_balance;
    END IF;
  END IF;

  INSERT INTO public.savings_allocations (
    user_id, goal_id, account_id, allocation_type, amount, allocation_date, notes
  )
  VALUES (
    v_uid, p_goal_id, p_account_id, p_allocation_type, v_amount,
    COALESCE(p_allocation_date, CURRENT_DATE), COALESCE(p_notes, '')
  )
  RETURNING * INTO v_alloc;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'savings_allocation', v_alloc.id, 'create',
    format('%s de poupança (%s): %s MT', CASE WHEN p_allocation_type = 'deposit' THEN 'Reserva' ELSE 'Retirada' END, v_goal_name, v_amount),
    to_jsonb(v_alloc)
  );

  RETURN jsonb_build_object('ok', TRUE, 'allocation', to_jsonb(v_alloc));
END;
$$;

-- 4.11 Confirmar Movimentação Recorrente (só entra nas contas após confirmação explícita!)
CREATE OR REPLACE FUNCTION public.confirm_recurring_transaction(
  p_recurring_id UUID,
  p_execution_date DATE DEFAULT CURRENT_DATE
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

  IF v_rec.type = 'income' THEN
    v_result := public.create_income_transaction(
      v_rec.account_id, v_rec.category_id, v_rec.amount, v_rec.description,
      COALESCE(p_execution_date, CURRENT_DATE), v_rec.notes, v_rec.apply_tithe, NULL
    );
  ELSE
    v_result := public.create_expense_transaction(
      v_rec.account_id, v_rec.category_id, v_rec.amount, v_rec.description,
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

-- 4.12 Cópia de Segurança Completa (Snapshot JSONB na nuvem protegido por RLS)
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
    'version', '1.0',
    'created_at', NOW(),
    'currency', 'MT',
    'financial_accounts', COALESCE((SELECT jsonb_agg(t) FROM public.financial_accounts t WHERE user_id = v_uid), '[]'::jsonb),
    'transaction_categories', COALESCE((SELECT jsonb_agg(t) FROM public.transaction_categories t WHERE user_id = v_uid), '[]'::jsonb),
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

-- 4.13 Restauro de Cópia de Segurança (exige confirmação explícita!)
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

  -- Limpar tabelas financeiras do utilizador por ordem de dependências FK
  DELETE FROM public.tithe_payments WHERE user_id = v_uid;
  DELETE FROM public.tithe_reservations WHERE user_id = v_uid;
  DELETE FROM public.savings_allocations WHERE user_id = v_uid;
  DELETE FROM public.savings_goals WHERE user_id = v_uid;
  DELETE FROM public.budget_categories WHERE user_id = v_uid;
  DELETE FROM public.monthly_budgets WHERE user_id = v_uid;
  DELETE FROM public.financial_plans WHERE user_id = v_uid;
  DELETE FROM public.transactions WHERE user_id = v_uid;
  DELETE FROM public.recurring_transactions WHERE user_id = v_uid;
  DELETE FROM public.transfers WHERE user_id = v_uid;
  DELETE FROM public.transfer_fee_rules WHERE user_id = v_uid;
  DELETE FROM public.transaction_categories WHERE user_id = v_uid;
  DELETE FROM public.financial_accounts WHERE user_id = v_uid;

  -- Restaurar na ordem correcta das chaves estrangeiras (forçando user_id = v_uid)
  INSERT INTO public.financial_accounts (id, user_id, name, account_type, initial_balance, currency, color, icon, is_active, sort_order, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, x->>'name', x->>'account_type', (x->>'initial_balance')::NUMERIC(14,2), COALESCE(x->>'currency','MT'), COALESCE(x->>'color','#1e3a5f'), COALESCE(x->>'icon','wallet'), COALESCE((x->>'is_active')::BOOLEAN, TRUE), COALESCE((x->>'sort_order')::INT, 0), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'financial_accounts', '[]'::jsonb)) x;

  INSERT INTO public.transaction_categories (id, user_id, name, type, icon, color, is_system, is_active, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, x->>'name', x->>'type', COALESCE(x->>'icon','tag'), COALESCE(x->>'color','#334155'), COALESCE((x->>'is_system')::BOOLEAN, FALSE), COALESCE((x->>'is_active')::BOOLEAN, TRUE), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'transaction_categories', '[]'::jsonb)) x;

  INSERT INTO public.transfer_fee_rules (id, user_id, name, from_account_id, to_account_id, from_account_type, to_account_type, min_amount, max_amount, fee_type, fixed_fee, percentage_fee, default_fee_mode, is_active, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, x->>'name', NULLIF(x->>'from_account_id','')::UUID, NULLIF(x->>'to_account_id','')::UUID, NULLIF(x->>'from_account_type',''), NULLIF(x->>'to_account_type',''), COALESCE((x->>'min_amount')::NUMERIC(14,2),0), NULLIF(x->>'max_amount','')::NUMERIC(14,2), COALESCE(x->>'fee_type','fixed'), COALESCE((x->>'fixed_fee')::NUMERIC(14,2),0), COALESCE((x->>'percentage_fee')::NUMERIC(6,4),0), COALESCE(x->>'default_fee_mode','additional'), COALESCE((x->>'is_active')::BOOLEAN, TRUE), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'transfer_fee_rules', '[]'::jsonb)) x;

  INSERT INTO public.transfers (id, user_id, from_account_id, to_account_id, amount, fee_amount, fee_mode, fee_rule_id, total_debited, net_received, tithe_reserve_transferred, transfer_date, description, notes, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, (x->>'from_account_id')::UUID, (x->>'to_account_id')::UUID, (x->>'amount')::NUMERIC(14,2), COALESCE((x->>'fee_amount')::NUMERIC(14,2),0), COALESCE(x->>'fee_mode','additional'), NULLIF(x->>'fee_rule_id','')::UUID, (x->>'total_debited')::NUMERIC(14,2), (x->>'net_received')::NUMERIC(14,2), COALESCE((x->>'tithe_reserve_transferred')::NUMERIC(14,2),0), (x->>'transfer_date')::DATE, COALESCE(x->>'description',''), COALESCE(x->>'notes',''), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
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

  INSERT INTO public.savings_goals (id, user_id, name, target_amount, target_date, description, icon, color, is_active, created_at, updated_at)
  SELECT (x->>'id')::UUID, v_uid, x->>'name', (x->>'target_amount')::NUMERIC(14,2), NULLIF(x->>'target_date','')::DATE, COALESCE(x->>'description',''), COALESCE(x->>'icon','piggy-bank'), COALESCE(x->>'color','#0f766e'), COALESCE((x->>'is_active')::BOOLEAN, TRUE), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW()), NOW()
  FROM jsonb_array_elements(COALESCE(v_snap->'savings_goals', '[]'::jsonb)) x;

  INSERT INTO public.savings_allocations (id, user_id, goal_id, account_id, allocation_type, amount, allocation_date, notes, created_at)
  SELECT (x->>'id')::UUID, v_uid, (x->>'goal_id')::UUID, (x->>'account_id')::UUID, x->>'allocation_type', (x->>'amount')::NUMERIC(14,2), (x->>'allocation_date')::DATE, COALESCE(x->>'notes',''), COALESCE((x->>'created_at')::TIMESTAMPTZ, NOW())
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
