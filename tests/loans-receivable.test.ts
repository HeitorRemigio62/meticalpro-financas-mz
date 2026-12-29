import { describe, it, expect, beforeAll } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = process.env.VITE_SUPABASE_URL || '';
const SUPABASE_URL = rawUrl.startsWith('http') ? rawUrl : 'http://127.0.0.1:54321';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';

function makeClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

describe('Módulo Empréstimos Concedidos — 8 Cenários Obrigatórios + RLS', () => {
  const clientA = makeClient();
  const clientB = makeClient();
  const runId = Date.now();
  const emailA = `teste.emprestimos.a.${runId}@financas.mz`;
  const emailB = `teste.emprestimos.b.${runId}@financas.mz`;
  const password = 'PasswordSegura2027!';

  let bciId = '';
  let mpesaId = '';
  let salaryCatId = '';
  let loanId = '';
  let overdueLoanId = '';
  let dueSoonLoanId = '';

  async function getAccount(id: string) {
    const { data, error } = await clientA
      .from('v_account_balances')
      .select('*')
      .eq('id', id)
      .single();
    if (error) throw error;
    return data;
  }

  async function getLoan(id: string) {
    const { data, error } = await clientA
      .from('v_loans_summary')
      .select('*')
      .eq('id', id)
      .single();
    if (error) throw error;
    return data;
  }

  beforeAll(async () => {
    const { data: uA, error: errA } = await clientA.auth.signUp({ email: emailA, password });
    if (errA || !uA.user) throw new Error(`Falha registo A: ${errA?.message}`);
    await clientA.rpc('ensure_user_initialized');

    const { data: uB, error: errB } = await clientB.auth.signUp({ email: emailB, password });
    if (errB || !uB.user) throw new Error(`Falha registo B: ${errB?.message}`);
    await clientB.rpc('ensure_user_initialized');

    const { data: accs } = await clientA.from('financial_accounts').select('id, name');
    bciId = accs?.find((a) => a.name === 'BCI')?.id ?? '';
    mpesaId = accs?.find((a) => a.name === 'M-Pesa')?.id ?? '';
    expect(bciId).toBeTruthy();
    expect(mpesaId).toBeTruthy();

    const { data: cats } = await clientA.from('transaction_categories').select('id, name, type');
    salaryCatId = cats?.find((c) => c.type === 'income' && c.name === 'Salário')?.id ?? '';
    expect(salaryCatId).toBeTruthy();

    // Saldo base de 20.000 MT no BCI sem dízimo para manter números limpos
    const { error: incErr } = await clientA.rpc('create_income_transaction', {
      p_account_id: bciId,
      p_category_id: salaryCatId,
      p_amount: 20000,
      p_description: 'Salário base empréstimos',
      p_transaction_date: '2026-12-01',
      p_notes: '',
      p_apply_tithe: false,
    });
    expect(incErr).toBeNull();
  });

  it('1 & 2. Emprestar 10.000 MT a uma pessoa diminui a carteira em 10.000 MT sem contar como despesa comum', async () => {
    const { data, error } = await clientA.rpc('create_loan', {
      p_account_id: bciId,
      p_borrower_name: 'Carlos Tembe',
      p_borrower_contact: '+258841234567',
      p_principal_amount: 10000,
      p_loan_date: '2026-12-10',
      p_expected_return_date: '2027-01-30',
      p_description: 'Apoio viatura',
      p_notes: 'Pagamento combinado em 2 prestações',
    });
    expect(error).toBeNull();
    expect(data?.ok).toBe(true);
    loanId = data.loan.id;

    const bci = await getAccount(bciId);
    expect(Number(bci.real_balance)).toBe(10000);
    expect(Number(bci.available_balance)).toBe(10000);
    expect(Number(bci.total_expenses)).toBe(0);
    expect(Number(bci.total_loan_disbursements)).toBe(10000);

    const loan = await getLoan(loanId);
    expect(Number(loan.principal_amount)).toBe(10000);
    expect(Number(loan.returned_amount)).toBe(0);
    expect(Number(loan.remaining_amount)).toBe(10000);
    expect(loan.status).toBe('pending');
  });

  it('3 & 4. Devolução parcial de 4.000 MT aumenta carteira em 4.000 MT, reduz pendente para 6.000 MT e não cria rendimento novo', async () => {
    const { data, error } = await clientA.rpc('record_loan_repayment', {
      p_loan_id: loanId,
      p_account_id: bciId,
      p_amount: 4000,
      p_repayment_date: '2026-12-18',
      p_notes: 'Primeira prestação',
    });
    expect(error).toBeNull();
    expect(data?.ok).toBe(true);
    expect(Number(data?.returned_amount)).toBe(4000);
    expect(Number(data?.remaining_amount)).toBe(6000);

    const bci = await getAccount(bciId);
    expect(Number(bci.real_balance)).toBe(14000);
    expect(Number(bci.total_income)).toBe(20000); // não aumentou rendimentos novos!
    expect(Number(bci.total_loan_repayments)).toBe(4000);

    const loan = await getLoan(loanId);
    expect(Number(loan.returned_amount)).toBe(4000);
    expect(Number(loan.remaining_amount)).toBe(6000);
    expect(loan.status).toBe('partial');

    // Validar bloqueio caso valor recebido exceda o pendente (ex.: 7.000 MT > 6.000 MT) sem confirmação explícita
    const { error: overpayErr } = await clientA.rpc('record_loan_repayment', {
      p_loan_id: loanId,
      p_account_id: bciId,
      p_amount: 7000,
      p_repayment_date: '2026-12-19',
      p_confirm_overpay: false,
    });
    expect(overpayErr).not.toBeNull();
    expect(overpayErr?.message).toContain('excede o montante ainda por receber');
  });

  it('5 & 6. Devolução dos restantes 6.000 MT passa empréstimo para Devolvido (repaid)', async () => {
    const { data, error } = await clientA.rpc('record_loan_repayment', {
      p_loan_id: loanId,
      p_account_id: mpesaId,
      p_amount: 6000,
      p_repayment_date: '2026-12-20',
      p_notes: 'Liquidação final via M-Pesa',
    });
    expect(error).toBeNull();
    expect(data?.ok).toBe(true);
    expect(Number(data?.remaining_amount)).toBe(0);

    const mpesa = await getAccount(mpesaId);
    expect(Number(mpesa.real_balance)).toBe(6000);

    const bci = await getAccount(bciId);
    expect(Number(bci.real_balance)).toBe(14000);

    const loan = await getLoan(loanId);
    expect(Number(loan.returned_amount)).toBe(10000);
    expect(Number(loan.remaining_amount)).toBe(0);
    expect(loan.status).toBe('repaid');
  });

  it('7. Histórico, movimentações e relatórios permanecem correctos e protegidos ao editar', async () => {
    // Editar observações e contacto do empréstimo -> NÃO apaga devoluções nem movimentações
    const { error: updErr } = await clientA.rpc('update_loan_details', {
      p_loan_id: loanId,
      p_borrower_name: 'Carlos Tembe',
      p_borrower_contact: '+258849999999',
      p_expected_return_date: '2027-01-30',
      p_description: 'Apoio viatura (Liquidado)',
      p_notes: 'Histórico mantido',
      p_reminder_enabled: true,
      p_reminder_days_before: 3,
      p_reminder_on_due_date: true,
      p_reminder_when_overdue: true,
      p_is_closed: true,
    });
    expect(updErr).toBeNull();

    const { data: repayments } = await clientA
      .from('loan_repayments')
      .select('*')
      .eq('loan_id', loanId);
    expect(repayments?.length).toBe(2);

    const { data: loanTxs } = await clientA
      .from('transactions')
      .select('*')
      .eq('loan_id', loanId);
    expect(loanTxs?.length).toBe(3); // 1 loan_disbursement + 2 loan_repayment
    expect(loanTxs?.filter((t) => t.type === 'loan_disbursement').length).toBe(1);
    expect(loanTxs?.filter((t) => t.type === 'loan_repayment').length).toBe(2);

    // Tentar apagar uma movimentação de empréstimo via delete_transaction_safe -> bloqueado!
    const { error: delTxErr } = await clientA.rpc('delete_transaction_safe', {
      p_transaction_id: loanTxs![0].id,
      p_reconcile_tithe: false,
    });
    expect(delTxErr).not.toBeNull();
    expect(delTxErr?.message).toContain('Empréstimos');

    // Confirmar RLS: Utilizador B não consegue ver empréstimos do Utilizador A
    const { data: bLoans } = await clientB.from('v_loans_summary').select('*');
    expect(bLoans?.length).toBe(0);
  });

  it('8. Lembretes e estados de atraso / próximo vencimento e paragem ao devolver', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000 * 2).toISOString().slice(0, 10);
    const inTwoDays = new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10);

    // Empréstimo em atraso
    const { data: ovRes, error: ovErr } = await clientA.rpc('create_loan', {
      p_account_id: bciId,
      p_borrower_name: 'Maria Sitoe',
      p_borrower_contact: '+258821112222',
      p_principal_amount: 2500,
      p_loan_date: '2026-11-01',
      p_expected_return_date: yesterday,
      p_description: 'Empréstimo em atraso teste',
      p_reminder_enabled: true,
      p_reminder_days_before: 3,
      p_reminder_on_due_date: true,
      p_reminder_when_overdue: true,
    });
    expect(ovErr).toBeNull();
    overdueLoanId = ovRes.loan.id;

    // Empréstimo próximo do vencimento
    const { data: dsRes, error: dsErr } = await clientA.rpc('create_loan', {
      p_account_id: bciId,
      p_borrower_name: 'João Mondlane',
      p_borrower_contact: '+258863334444',
      p_principal_amount: 1500,
      p_loan_date: today,
      p_expected_return_date: inTwoDays,
      p_description: 'Empréstimo próximo vencimento teste',
      p_reminder_enabled: true,
      p_reminder_days_before: 3,
      p_reminder_on_due_date: true,
      p_reminder_when_overdue: true,
    });
    expect(dsErr).toBeNull();
    dueSoonLoanId = dsRes.loan.id;

    const ovView = await getLoan(overdueLoanId);
    const dsView = await getLoan(dueSoonLoanId);
    expect(ovView.status).toBe('overdue');
    expect(dsView.status).toBe('due_soon');

    // Sincronizar lembretes
    const { data: syncRes, error: syncErr } = await clientA.rpc('sync_loan_notifications', {
      p_today: today,
    });
    expect(syncErr).toBeNull();
    expect(Number(syncRes?.created)).toBeGreaterThanOrEqual(2);

    const { data: notifs } = await clientA
      .from('notifications')
      .select('*')
      .eq('reference_type', 'loan');
    const ovNotif = notifs?.find((n) => n.reference_id === overdueLoanId);
    const dsNotif = notifs?.find((n) => n.reference_id === dueSoonLoanId);
    expect(ovNotif?.message).toContain('Maria Sitoe');
    expect(dsNotif?.message).toContain('João Mondlane');
    // Empréstimo já devolvido (loanId) NÃO deve gerar notificação!
    expect(notifs?.some((n) => n.reference_id === loanId)).toBe(false);

    // Devolver integralmente Maria Sitoe e confirmar que notificações pendentes param e são encerradas
    await clientA.rpc('record_loan_repayment', {
      p_loan_id: overdueLoanId,
      p_account_id: bciId,
      p_amount: 2500,
      p_repayment_date: today,
    });
    const ovAfter = await getLoan(overdueLoanId);
    expect(ovAfter.status).toBe('repaid');

    const { data: ovNotifAfter } = await clientA
      .from('notifications')
      .select('is_read')
      .eq('reference_id', overdueLoanId)
      .single();
    expect(ovNotifAfter?.is_read).toBe(true);
  });
});
