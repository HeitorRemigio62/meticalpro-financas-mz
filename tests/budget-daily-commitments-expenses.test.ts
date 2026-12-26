import { describe, it, expect, beforeAll } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { calculateDailySpendingLimit } from '../src/lib/dailyLimit';
import { getCommitmentsForMonth } from '../src/lib/commitments';
import { generateMonthlyDiagnostic } from '../src/lib/monthlyDiagnostic';
import type {
  AccountBalance,
  FinancialCommitment,
  PlannedExpensePayment,
  PlannedMonthlyExpense,
  SavingsAllocation,
  SavingsGoalSummary,
  TransactionCategory,
  TransactionRecord,
  UserSettings,
} from '../src/types/finance';

const rawUrl = process.env.VITE_SUPABASE_URL || '';
const SUPABASE_URL = rawUrl.startsWith('http') ? rawUrl : 'http://127.0.0.1:54321';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';

function makeClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

describe('Secção 8 — 18 Testes Obrigatórios: Orçamento, Limite Diário, Compromissos, Diagnóstico e Despesas do Mês', () => {
  const client = makeClient();
  const runId = Date.now();
  const email = `planeamento.despesas.${runId}@financas.mz`;
  const password = 'PasswordSegura2027!';

  let userId = '';
  let bciId = '';
  let mpesaId = '';
  let foodCatId = '';
  let transportCatId = '';
  let salaryCatId = '';

  let incomeTxId = '';
  let goalId = '';
  let recurringCommitmentId = '';
  let singlePlannedId = '';
  let partialPlannedId = '';
  let cancelledPlannedId = '';

  async function getAccount(id: string): Promise<AccountBalance> {
    const { data, error } = await client
      .from('v_account_balances')
      .select('*')
      .eq('id', id)
      .single();
    if (error) throw error;
    return data as AccountBalance;
  }

  beforeAll(async () => {
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: { data: { full_name: 'Utilizador Planeamento Teste' } },
    });
    if (error || !data.user) {
      throw new Error(`Falha ao registar utilizador de teste: ${error?.message}`);
    }
    userId = data.user.id;
    await client.rpc('ensure_user_initialized');

    const { data: accs } = await client.from('financial_accounts').select('id, name');
    bciId = accs?.find((a) => a.name === 'BCI')?.id ?? '';
    mpesaId = accs?.find((a) => a.name === 'M-Pesa')?.id ?? '';
    expect(bciId).toBeTruthy();
    expect(mpesaId).toBeTruthy();

    const { data: cats } = await client.from('transaction_categories').select('id, name, type');
    foodCatId = cats?.find((c) => c.type === 'expense' && c.name === 'Alimentação')?.id ?? '';
    transportCatId = cats?.find((c) => c.type === 'expense' && c.name === 'Transporte')?.id ?? '';
    salaryCatId = cats?.find((c) => c.type === 'income' && c.name === 'Salário')?.id ?? '';
    expect(foodCatId).toBeTruthy();
    expect(salaryCatId).toBeTruthy();
  });

  it('1 & 2. Registar entrada de 20.000 MT com distribuição planeada sem criar movimentações reais extra', async () => {
    const { data: incRes, error: incErr } = await client.rpc('create_income_transaction', {
      p_account_id: bciId,
      p_category_id: salaryCatId,
      p_amount: 20000,
      p_description: 'Salário Dezembro Teste',
      p_transaction_date: '2026-12-01',
      p_notes: 'Entrada base',
      p_apply_tithe: true,
    });
    expect(incErr).toBeNull();
    incomeTxId = incRes.transaction.id;

    const { data: distRes, error: distErr } = await client.rpc('save_income_distribution', {
      p_transaction_id: incomeTxId,
      p_template_id: null,
      p_tithe_planned: 2000,
      p_expenses_planned: 8000,
      p_savings_planned: 4000,
      p_investments_planned: 2000,
      p_free_planned: 4000,
      p_notes: 'Distribuição 20k',
    });
    expect(distErr).toBeNull();
    expect(distRes.ok).toBe(true);

    // Soma errada deve ser rejeitada pela base de dados
    const { error: badSumErr } = await client.rpc('save_income_distribution', {
      p_transaction_id: incomeTxId,
      p_tithe_planned: 1000,
      p_expenses_planned: 8000,
      p_savings_planned: 4000,
      p_investments_planned: 2000,
      p_free_planned: 4000,
    });
    expect(badSumErr).not.toBeNull();

    // Confirmar que o planeamento não criou despesas nem outras transacções reais além da entrada
    const { data: txs } = await client.from('transactions').select('id, type, amount');
    expect(txs?.length).toBe(1);
    expect(txs?.[0].type).toBe('income');

    const bci = await getAccount(bciId);
    expect(Number(bci.real_balance)).toBe(20000);
    expect(Number(bci.tithe_reserved)).toBe(2000);
    expect(Number(bci.available_balance)).toBe(18000);
  });

  it('3. Registar despesa real e confirmar actualização do realizado vs orçamento sem duplicação', async () => {
    const { error } = await client.rpc('create_expense_transaction', {
      p_account_id: bciId,
      p_category_id: transportCatId,
      p_amount: 500,
      p_description: 'Chapa diário',
      p_transaction_date: '2026-12-05',
      p_notes: '',
    });
    expect(error).toBeNull();

    const { data: dists } = await client
      .from('income_distributions')
      .select('expenses_planned')
      .eq('transaction_id', incomeTxId)
      .single();
    expect(Number(dists?.expenses_planned)).toBe(8000);

    const { data: expTxs } = await client
      .from('transactions')
      .select('amount')
      .eq('type', 'expense');
    const realizedExpenses = (expTxs ?? []).reduce((s, r) => s + Number(r.amount), 0);
    expect(realizedExpenses).toBe(500);
  });

  it('4. Calcular limite diário considerando despesas pendentes e próxima entrada prevista', async () => {
    const bci = await getAccount(bciId);
    const { data: txs } = await client.from('transactions').select('*');

    const settings: UserSettings = {
      id: 'set-1',
      user_id: userId,
      theme: 'light',
      default_tithe_enabled: true,
      default_tithe_rate: 0.1,
      daily_reminder_enabled: false,
      daily_reminder_time: '20:00:00',
      weekly_review_enabled: true,
      monthly_summary_enabled: true,
      tithe_reminder_enabled: true,
      low_balance_threshold: 500,
      default_reserve_account_id: null,
      default_savings_reserve_account_id: null,
      default_tithe_reserve_account_id: null,
      next_expected_income_date: '2026-12-20', // 10 dias depois de 2026-12-10
      next_expected_income_amount: 20000,
      commitment_reminder_days: 3,
      created_at: '',
      updated_at: '',
    };

    const mockPlanned: PlannedMonthlyExpense[] = [
      {
        id: 'p1',
        user_id: userId,
        year: 2026,
        month: 12,
        commitment_id: null,
        name: 'Internet',
        expected_amount: 2500,
        category_id: foodCatId,
        due_date: '2026-12-15',
        planned_account_id: null,
        is_recurring: true,
        recurrence_frequency: 'monthly',
        status: 'pending',
        paid_amount: 0,
        remaining_amount: 2500,
        payment_count: 0,
        notes: '',
        created_at: '',
        updated_at: '',
      },
    ];

    // Saldo disponível = 17.500 MT; pendente até 2026-12-20 = 2.500 MT => spendable = 15.000 MT / 10 dias = 1.500 MT/dia
    const result = calculateDailySpendingLimit({
      accounts: [bci],
      transactions: (txs ?? []) as TransactionRecord[],
      plannedExpenses: mockPlanned,
      plannedExpensePayments: [],
      commitments: [],
      recurringTransactions: [],
      settings,
      today: '2026-12-10',
    });

    expect(result.nextIncomeSource).toBe('manual');
    expect(result.daysUntilNextIncome).toBe(10);
    expect(result.totalPendingObligations).toBe(2500);
    expect(result.spendableTotal).toBe(15000);
    expect(result.recommendedDailyLimit).toBe(1500);
  });

  it('5. Criar objectivo financeiro com meta e contribuição mensal pretendida', async () => {
    const { data, error } = await client
      .from('savings_goals')
      .insert({
        user_id: userId,
        name: 'Fundo de Emergência Familiar',
        category: 'Reserva de emergência',
        target_amount: 50000,
        planned_monthly_contribution: 4000,
        start_date: '2026-12-01',
        target_date: '2027-12-01',
        status: 'active',
        description: 'Meta anual de reserva',
      })
      .select()
      .single();
    expect(error).toBeNull();
    goalId = data.id;

    // Depositar 4.000 MT no objectivo sem reduzir o saldo real
    const { error: allocErr } = await client.rpc('record_savings_allocation', {
      p_goal_id: goalId,
      p_account_id: bciId,
      p_allocation_type: 'deposit',
      p_amount: 4000,
      p_allocation_date: '2026-12-06',
      p_notes: 'Contribuição Dezembro',
    });
    expect(allocErr).toBeNull();

    const bci = await getAccount(bciId);
    expect(Number(bci.real_balance)).toBe(19500); // 20000 - 500 despesa
    expect(Number(bci.savings_reserved)).toBe(4000);
    expect(Number(bci.available_balance)).toBe(13500); // 19500 - 2000 dízimo - 4000 poupança
  });

  it('7. Criar compromisso recorrente e confirmar projecção nos meses correspondentes sem duplicação', async () => {
    const { data, error } = await client
      .from('financial_commitments')
      .insert({
        user_id: userId,
        name: 'Internet Fibra Mensal',
        expected_amount: 1500,
        category_id: foodCatId,
        due_date: '2026-12-10',
        frequency: 'monthly',
        account_id: bciId,
        status: 'pending',
        notes: 'Pago todo dia 10',
      })
      .select()
      .single();
    expect(error).toBeNull();
    recurringCommitmentId = data.id;

    // Projectar em Janeiro de 2027 e Fevereiro de 2027
    const commitmentsList: FinancialCommitment[] = [data as FinancialCommitment];
    const jan2027 = getCommitmentsForMonth(commitmentsList, [], 2027, 1, '2027-01-05');
    const feb2027 = getCommitmentsForMonth(commitmentsList, [], 2027, 2, '2027-02-05');

    expect(jan2027.length).toBe(1);
    expect(jan2027[0].occurrenceDate).toBe('2027-01-10');
    expect(feb2027.length).toBe(1);
    expect(feb2027[0].occurrenceDate).toBe('2027-02-10');

    // Enviar compromisso para Despesas do mês de Dezembro 2026 e validar bloqueio de duplicação no mesmo mês
    const { error: sendErr1 } = await client.from('planned_monthly_expenses').insert({
      user_id: userId,
      year: 2026,
      month: 12,
      commitment_id: recurringCommitmentId,
      name: data.name,
      expected_amount: data.expected_amount,
      category_id: data.category_id,
      due_date: '2026-12-10',
      planned_account_id: data.account_id,
      is_recurring: true,
      recurrence_frequency: 'monthly',
    });
    expect(sendErr1).toBeNull();

    const { error: sendErrDup } = await client.from('planned_monthly_expenses').insert({
      user_id: userId,
      year: 2026,
      month: 12,
      commitment_id: recurringCommitmentId,
      name: data.name,
      expected_amount: data.expected_amount,
      category_id: data.category_id,
      due_date: '2026-12-10',
    });
    expect(sendErrDup).not.toBeNull(); // UNIQUE index uq_planned_expense_month_commitment protege contra duplicação
  });

  it('8. Criar cinco despesas planeadas e confirmar que o total mensal corresponde à soma dos valores', async () => {
    // Já criámos 1 (Internet 1.500 MT via compromisso). Adicionamos mais 4: 2.000 + 3.000 + 2.500 + 500 = 9.500 MT
    const { data, error } = await client
      .from('planned_monthly_expenses')
      .insert([
        {
          user_id: userId,
          year: 2026,
          month: 12,
          name: 'Transporte Mensal',
          expected_amount: 2000,
          category_id: transportCatId,
          due_date: '2026-12-12',
          is_recurring: true,
          recurrence_frequency: 'monthly',
        },
        {
          user_id: userId,
          year: 2026,
          month: 12,
          name: 'Alimentação Mensal',
          expected_amount: 3000,
          category_id: foodCatId,
          due_date: '2026-12-15',
          is_recurring: false,
          recurrence_frequency: 'once',
        },
        {
          user_id: userId,
          year: 2026,
          month: 12,
          name: 'Mensalidade Curso',
          expected_amount: 2500,
          category_id: foodCatId,
          due_date: '2026-12-18',
          is_recurring: true,
          recurrence_frequency: 'monthly',
        },
        {
          user_id: userId,
          year: 2026,
          month: 12,
          name: 'Comunicação',
          expected_amount: 500,
          category_id: foodCatId,
          due_date: '2026-12-20',
          is_recurring: false,
          recurrence_frequency: 'once',
        },
      ])
      .select();

    expect(error).toBeNull();
    expect(data?.length).toBe(4);
    singlePlannedId = data?.find((d) => d.name === 'Transporte Mensal')?.id ?? '';
    partialPlannedId = data?.find((d) => d.name === 'Alimentação Mensal')?.id ?? '';
    cancelledPlannedId = data?.find((d) => d.name === 'Comunicação')?.id ?? '';

    const { data: viewRows } = await client
      .from('v_planned_monthly_expenses')
      .select('*')
      .eq('year', 2026)
      .eq('month', 12)
      .neq('status', 'cancelled');

    expect(viewRows?.length).toBe(5);
    const totalPlanned = (viewRows ?? []).reduce((s, r) => s + Number(r.expected_amount), 0);
    expect(totalPlanned).toBe(9500);
  });

  it('9, 10, 11, 12 & 13. Pagar despesa planeada: exige carteira obrigatória, cria 1 movimentação real e muda estado para paid', async () => {
    // 11. Sem carteira deve falhar na RPC
    const { error: missingWalletErr } = await client.rpc('pay_planned_expense', {
      p_planned_expense_id: singlePlannedId,
      p_account_id: null,
      p_category_id: transportCatId,
      p_amount: 2000,
      p_description: 'Transporte Mensal',
      p_payment_date: '2026-12-12',
    });
    expect(missingWalletErr).not.toBeNull();

    const { data: beforeTx } = await client
      .from('transactions')
      .select('id')
      .eq('type', 'expense');
    const beforeCount = beforeTx?.length ?? 0;

    // Pagar 2.000 MT via BCI com chave de idempotência
    const idemKey = `pay-single-${runId}`;
    const { data: payRes, error: payErr } = await client.rpc('pay_planned_expense', {
      p_planned_expense_id: singlePlannedId,
      p_account_id: bciId,
      p_category_id: transportCatId,
      p_amount: 2000,
      p_description: 'Transporte Mensal',
      p_payment_date: '2026-12-12',
      p_notes: 'Pagamento completo',
      p_idempotency_key: idemKey,
    });
    expect(payErr).toBeNull();
    expect(payRes.status).toBe('paid');

    // Replay idempotente não cria segunda despesa
    const { data: replayRes } = await client.rpc('pay_planned_expense', {
      p_planned_expense_id: singlePlannedId,
      p_account_id: bciId,
      p_category_id: transportCatId,
      p_amount: 2000,
      p_description: 'Transporte Mensal',
      p_payment_date: '2026-12-12',
      p_idempotency_key: idemKey,
    });
    expect(replayRes.idempotent_replay).toBe(true);

    // 12. Apenas UMA movimentação real criada
    const { data: afterTx } = await client
      .from('transactions')
      .select('id')
      .eq('type', 'expense');
    expect(afterTx?.length).toBe(beforeCount + 1);

    // 13. Estado na vista passa a paid
    const { data: updated } = await client
      .from('v_planned_monthly_expenses')
      .select('*')
      .eq('id', singlePlannedId)
      .single();
    expect(updated?.status).toBe('paid');
    expect(Number(updated?.paid_amount)).toBe(2000);
    expect(Number(updated?.remaining_amount)).toBe(0);
  });

  it('14, 15 & 16. Pagamentos parciais: 1.000 MT -> partial (falta 2.000 MT) -> 2.000 MT -> paid + saldos actualizados', async () => {
    // 14. Primeira parcela: 1.000 MT de 3.000 MT
    const { data: p1, error: err1 } = await client.rpc('pay_planned_expense', {
      p_planned_expense_id: partialPlannedId,
      p_account_id: bciId,
      p_category_id: foodCatId,
      p_amount: 1000,
      p_description: 'Alimentação Mensal (Parcela 1)',
      p_payment_date: '2026-12-15',
    });
    expect(err1).toBeNull();
    expect(p1.status).toBe('partial');

    const { data: midRow } = await client
      .from('v_planned_monthly_expenses')
      .select('*')
      .eq('id', partialPlannedId)
      .single();
    expect(midRow?.status).toBe('partial');
    expect(Number(midRow?.paid_amount)).toBe(1000);
    expect(Number(midRow?.remaining_amount)).toBe(2000);
    expect(Number(midRow?.payment_count)).toBe(1);

    // Tentar pagar acima do previsto (2.500 MT > 2.000 restantes) sem confirmação deve falhar
    const { error: overErr } = await client.rpc('pay_planned_expense', {
      p_planned_expense_id: partialPlannedId,
      p_account_id: bciId,
      p_category_id: foodCatId,
      p_amount: 2500,
      p_description: 'Excesso',
      p_payment_date: '2026-12-16',
      p_confirm_overpay: false,
    });
    expect(overErr).not.toBeNull();

    // 15. Segunda parcela: 2.000 MT para concluir os 3.000 MT
    const { data: p2, error: err2 } = await client.rpc('pay_planned_expense', {
      p_planned_expense_id: partialPlannedId,
      p_account_id: bciId,
      p_category_id: foodCatId,
      p_amount: 2000,
      p_description: 'Alimentação Mensal (Parcela 2)',
      p_payment_date: '2026-12-18',
    });
    expect(err2).toBeNull();
    expect(p2.status).toBe('paid');

    const { data: finalRow } = await client
      .from('v_planned_monthly_expenses')
      .select('*')
      .eq('id', partialPlannedId)
      .single();
    expect(finalRow?.status).toBe('paid');
    expect(Number(finalRow?.paid_amount)).toBe(3000);
    expect(Number(finalRow?.remaining_amount)).toBe(0);
    expect(Number(finalRow?.payment_count)).toBe(2);

    // 16. Saldos do BCI reflectem exactamente 20.000 entrada - 500 - 2.000 - 1.000 - 2.000 = 14.500 real
    const bci = await getAccount(bciId);
    expect(Number(bci.real_balance)).toBe(14500);
    // Disponível = 14.500 - 2.000 dízimo - 4.000 poupança = 8.500 MT
    expect(Number(bci.available_balance)).toBe(8500);
  });

  it('18. Despesas canceladas não são contabilizadas como pagas nem pendentes', async () => {
    const { error: cancelErr } = await client
      .from('planned_monthly_expenses')
      .update({ status: 'cancelled' })
      .eq('id', cancelledPlannedId);
    expect(cancelErr).toBeNull();

    // Tentar pagar despesa cancelada deve ser bloqueado
    const { error: payCancelledErr } = await client.rpc('pay_planned_expense', {
      p_planned_expense_id: cancelledPlannedId,
      p_account_id: bciId,
      p_category_id: foodCatId,
      p_amount: 500,
      p_description: 'Comunicação',
      p_payment_date: '2026-12-20',
    });
    expect(payCancelledErr).not.toBeNull();

    const { data: activeRows } = await client
      .from('v_planned_monthly_expenses')
      .select('*')
      .eq('year', 2026)
      .eq('month', 12)
      .neq('status', 'cancelled');

    const totalActiveExpected = (activeRows ?? []).reduce(
      (s, r) => s + Number(r.expected_amount),
      0
    );
    expect(totalActiveExpected).toBe(9000); // 9500 - 500 cancelada
  });

  it('17. Copiar despesas para Janeiro 2027 sem duplicar pagamentos anteriores nem cancelar originais', async () => {
    const { data: copyRes, error: copyErr } = await client.rpc(
      'copy_planned_expenses_to_month',
      {
        p_from_year: 2026,
        p_from_month: 12,
        p_to_year: 2027,
        p_to_month: 1,
        p_only_recurring: true,
      }
    );
    expect(copyErr).toBeNull();
    expect(Number(copyRes.copied_count)).toBe(3); // Internet + Transporte + Mensalidade (recorrentes)

    const { data: janRows } = await client
      .from('v_planned_monthly_expenses')
      .select('*')
      .eq('year', 2027)
      .eq('month', 1);

    expect(janRows?.length).toBe(3);
    for (const r of janRows ?? []) {
      expect(r.status).toBe('pending');
      expect(Number(r.paid_amount)).toBe(0);
      expect(Number(r.payment_count)).toBe(0);
    }
  });

  it('6. Gerar Diagnóstico Financeiro Mensal com dados reais da base de dados', async () => {
    const bci = await getAccount(bciId);
    const mpesa = await getAccount(mpesaId);
    const { data: cats } = await client.from('transaction_categories').select('*');
    const { data: txs } = await client.from('transactions').select('*');
    const { data: goals } = await client.from('v_savings_goals_summary').select('*');
    const { data: allocs } = await client.from('savings_allocations').select('*');
    const { data: planned } = await client.from('v_planned_monthly_expenses').select('*');
    const { data: comms } = await client.from('financial_commitments').select('*');

    const report = generateMonthlyDiagnostic({
      year: 2026,
      month: 12,
      accounts: [bci, mpesa],
      categories: (cats ?? []) as TransactionCategory[],
      transactions: (txs ?? []) as TransactionRecord[],
      tithePayments: [],
      savingsGoals: (goals ?? []) as SavingsGoalSummary[],
      savingsAllocations: (allocs ?? []) as SavingsAllocation[],
      monthlyBudgets: [],
      budgetCategories: [],
      financialPlans: [],
      incomeDistributions: [],
      plannedExpenses: (planned ?? []) as PlannedMonthlyExpense[],
      commitments: (comms ?? []) as FinancialCommitment[],
    });

    expect(report.summary.totalIncome).toBe(20000);
    expect(report.summary.totalExpenses).toBe(5500); // 500 + 2000 + 1000 + 2000
    expect(report.summary.totalSaved).toBe(4000);
    expect(report.summary.totalTitheReserved).toBe(2000);
    expect(report.expensesAnalysis.realExpensesTotal).toBe(5500);
    expect(report.expensesAnalysis.plannedExpensesTotal).toBe(9000);
    expect(report.savingsAnalysis.goalsWithContributions.length).toBe(1);
    expect(report.insights.length).toBeGreaterThan(0);
  });
});
