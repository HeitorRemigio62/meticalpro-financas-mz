-- ============================================================================
-- MIGRATION 009: TAXAS NO PAGAMENTO DE DÍZIMO
-- - Suporta taxa opcional (adicional ou descontada) ao pagar o dízimo
-- - Regista a taxa como despesa financeira ("Taxas financeiras", is_transfer_fee = TRUE)
-- - Mantém o valor líquido entregue como liquidação do dízimo sem duplicar reservas
-- - Reverte pagamento + taxa atomicamente em delete_tithe_payment
-- ============================================================================

-- 1. NOVAS COLUNAS EM TITHE_PAYMENTS
ALTER TABLE public.tithe_payments
  ADD COLUMN IF NOT EXISTS fee_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (fee_amount >= 0),
  ADD COLUMN IF NOT EXISTS fee_mode TEXT NOT NULL DEFAULT 'additional' CHECK (fee_mode IN ('additional', 'deducted')),
  ADD COLUMN IF NOT EXISTS fee_transaction_id UUID UNIQUE REFERENCES public.transactions(id) ON DELETE SET NULL;

-- 2. SUBSTITUIR CREATE_TITHE_PAYMENT (DROP DA ASSINATURA ANTIGA PARA EVITAR AMBIGUIDADE)
DROP FUNCTION IF EXISTS public.create_tithe_payment(UUID, NUMERIC, DATE, TEXT, UUID);

CREATE OR REPLACE FUNCTION public.create_tithe_payment(
  p_account_id UUID,
  p_amount NUMERIC(14, 2),
  p_payment_date DATE DEFAULT CURRENT_DATE,
  p_notes TEXT DEFAULT '',
  p_reserve_account_id UUID DEFAULT NULL,
  p_fee_amount NUMERIC(14, 2) DEFAULT 0.00,
  p_fee_mode TEXT DEFAULT 'additional'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_reserve_acc UUID := COALESCE(p_reserve_account_id, p_account_id);
  v_acc_name TEXT;
  v_amount NUMERIC(14, 2) := ROUND(COALESCE(p_amount, 0), 2);
  v_fee NUMERIC(14, 2) := ROUND(COALESCE(p_fee_amount, 0), 2);
  v_fee_mode TEXT := COALESCE(NULLIF(TRIM(p_fee_mode), ''), 'additional');
  v_tithe_settled NUMERIC(14, 2);
  v_tx public.transactions%ROWTYPE;
  v_fee_tx public.transactions%ROWTYPE;
  v_fee_cat_id UUID;
  v_payment public.tithe_payments%ROWTYPE;
  v_acc_tithe_reserved NUMERIC(14, 2);
  v_best_reserve_acc UUID;
  v_summary RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida';
  END IF;

  IF v_amount <= 0 THEN
    RAISE EXCEPTION 'O valor do pagamento do dízimo deve ser superior a zero.';
  END IF;

  IF v_fee < 0 THEN
    RAISE EXCEPTION 'O valor da taxa não pode ser negativo.';
  END IF;

  IF v_fee_mode NOT IN ('additional', 'deducted') THEN
    RAISE EXCEPTION 'Modo de cobrança da taxa inválido.';
  END IF;

  IF v_fee_mode = 'deducted' AND v_fee >= v_amount THEN
    RAISE EXCEPTION 'Quando a taxa é descontada do valor, deve ser inferior ao valor indicado.';
  END IF;

  v_tithe_settled := CASE
    WHEN v_fee_mode = 'deducted' THEN ROUND(v_amount - v_fee, 2)
    ELSE v_amount
  END;

  SELECT name INTO v_acc_name
  FROM public.financial_accounts
  WHERE id = p_account_id AND user_id = v_uid AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conta de pagamento inválida ou eliminada.';
  END IF;

  -- Se o utilizador não indicou explicitamente de qual conta abater a reserva,
  -- usar a própria conta de pagamento se tiver reserva; caso contrário, a conta com maior reserva pendente.
  IF p_reserve_account_id IS NULL THEN
    SELECT tithe_reserved INTO v_acc_tithe_reserved
    FROM public.v_account_balances WHERE id = p_account_id AND user_id = v_uid;

    IF COALESCE(v_acc_tithe_reserved, 0) < v_tithe_settled THEN
      SELECT id INTO v_best_reserve_acc
      FROM public.v_account_balances
      WHERE user_id = v_uid AND deleted_at IS NULL AND tithe_reserved > 0
      ORDER BY tithe_reserved DESC
      LIMIT 1;
      IF v_best_reserve_acc IS NOT NULL AND COALESCE(v_acc_tithe_reserved, 0) = 0 THEN
        v_reserve_acc := v_best_reserve_acc;
      END IF;
    END IF;
  ELSIF EXISTS (
    SELECT 1 FROM public.financial_accounts
    WHERE id = p_reserve_account_id AND user_id = v_uid AND deleted_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'A carteira seleccionada para abater a reserva já foi eliminada.';
  END IF;

  -- 1. Registar saída real do dízimo (type = 'tithe_payment' => NÃO é despesa duplicada nem gera nova reserva!)
  INSERT INTO public.transactions (
    user_id, account_id, category_id, type, amount, description, notes, transaction_date, apply_tithe
  )
  VALUES (
    v_uid, p_account_id, NULL, 'tithe_payment', v_tithe_settled,
    'Pagamento de Dízimo', COALESCE(p_notes, ''), COALESCE(p_payment_date, CURRENT_DATE), FALSE
  )
  RETURNING * INTO v_tx;

  -- 2. Se existir taxa > 0, registar como despesa financeira ("Taxas financeiras")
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
      transaction_date, apply_tithe, is_transfer_fee
    )
    VALUES (
      v_uid, p_account_id, v_fee_cat_id, 'expense', v_fee,
      format('Taxa de pagamento de dízimo (%s)', v_acc_name),
      COALESCE(p_notes, ''),
      v_tx.transaction_date, FALSE, TRUE
    )
    RETURNING * INTO v_fee_tx;
  END IF;

  -- 3. Registar em tithe_payments ligado ao pagamento e à taxa (quando aplicável)
  INSERT INTO public.tithe_payments (
    user_id, account_id, reserve_account_id, transaction_id, fee_transaction_id,
    amount, fee_amount, fee_mode, payment_date, notes
  )
  VALUES (
    v_uid, p_account_id, v_reserve_acc, v_tx.id, v_fee_tx.id,
    v_tx.amount, v_fee, v_fee_mode, v_tx.transaction_date, COALESCE(p_notes, '')
  )
  RETURNING * INTO v_payment;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_uid, 'tithe_payment', v_payment.id, 'create',
    CASE
      WHEN v_fee > 0 THEN format('Pagamento de dízimo registado: %s MT (Taxa: %s MT)', v_payment.amount, v_fee)
      ELSE format('Pagamento de dízimo registado: %s MT', v_payment.amount)
    END,
    to_jsonb(v_payment)
  );

  SELECT * INTO v_summary FROM public.v_tithe_summary WHERE user_id = v_uid;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'payment', to_jsonb(v_payment),
    'transaction', to_jsonb(v_tx),
    'fee_transaction', CASE WHEN v_fee_tx.id IS NOT NULL THEN to_jsonb(v_fee_tx) ELSE NULL END,
    'summary', to_jsonb(v_summary)
  );
END;
$$;

-- 3. ACTUALIZAR DELETE_TITHE_PAYMENT (REVERTER PAGAMENTO + TAXA ATOMICAMENTE)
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

  IF v_pay.fee_transaction_id IS NOT NULL THEN
    DELETE FROM public.transactions WHERE id = v_pay.fee_transaction_id AND user_id = v_uid;
  END IF;

  INSERT INTO public.audit_logs (user_id, entity_type, entity_id, action, summary, before_data)
  VALUES (
    v_uid, 'tithe_payment', v_pay.id, 'delete',
    CASE
      WHEN COALESCE(v_pay.fee_amount, 0) > 0 THEN
        format('Pagamento de dízimo eliminado: %s MT (Taxa: %s MT)', v_pay.amount, v_pay.fee_amount)
      ELSE
        format('Pagamento de dízimo eliminado: %s MT', v_pay.amount)
    END,
    to_jsonb(v_pay)
  );

  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- 4. PROTEGER TAXA DE PAGAMENTO DE DÍZIMO CONTRA APAGAMENTO ISOLADO EM DELETE_TRANSACTION_SAFE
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
    IF EXISTS (
      SELECT 1 FROM public.tithe_payments
      WHERE fee_transaction_id = p_transaction_id AND user_id = v_uid
    ) THEN
      RAISE EXCEPTION 'Esta taxa pertence a um pagamento de dízimo. Elimine ou reverta o pagamento de dízimo correspondente.';
    END IF;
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
