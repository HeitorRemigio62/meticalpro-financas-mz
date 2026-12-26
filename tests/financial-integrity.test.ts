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

describe('Integridade Financeira & 10 Cenários Obrigatórios (PostgreSQL + RLS + RPCs)', () => {
  const clientA = makeClient();
  const clientB = makeClient();

  const runId = Date.now();
  const emailA = `teste.user.a.${runId}@financas.mz`;
  const emailB = `teste.user.b.${runId}@financas.mz`;
  const password = 'PasswordSegura2027!';

  let bciId = '';
  let mpesaId = '';
  let cashId = '';
  let incomeCatId = '';
  let expenseCatId = '';
  let savingsGoalId = '';
  let firstIncomeTxId = '';

  async function getAccount(client: SupabaseClient, id: string) {
    const { data, error } = await client
      .from('v_account_balances')
      .select('*')
      .eq('id', id)
      .single();
    if (error) throw error;
    return {
      real: Number(data.real_balance),
      tithe: Number(data.tithe_reserved),
      savings: Number(data.savings_reserved),
      available: Number(data.available_balance),
      expenses: Number(data.total_expenses),
      transferFees: Number(data.total_transfer_fees),
    };
  }

  async function getTitheSummary(client: SupabaseClient) {
    const { data, error } = await client.from('v_tithe_summary').select('*').single();
    if (error) throw error;
    return {
      reserved: Number(data.total_reserved),
      paid: Number(data.total_paid),
      pending: Number(data.total_pending),
      credit: Number(data.tithe_credit),
    };
  }

  async function getTotalRealMoney(client: SupabaseClient) {
    const { data, error } = await client.from('v_account_balances').select('real_balance');
    if (error) throw error;
    return Math.round(data.reduce((acc, r) => acc + Number(r.real_balance), 0) * 100) / 100;
  }

  beforeAll(async () => {
    const signA = await clientA.auth.signUp({
      email: emailA,
      password,
      options: { data: { full_name: 'Utilizador Teste A' } },
    });
    expect(signA.error).toBeNull();
    expect(signA.data.user).toBeTruthy();

    const signB = await clientB.auth.signUp({
      email: emailB,
      password,
      options: { data: { full_name: 'Utilizador Teste B' } },
    });
    expect(signB.error).toBeNull();
    expect(signB.data.user).toBeTruthy();

    const { data: accounts, error: accErr } = await clientA
      .from('v_account_balances')
      .select('*')
      .order('sort_order');
    expect(accErr).toBeNull();
    expect(accounts?.length).toBe(7);

    bciId = accounts!.find((a) => a.name === 'BCI')!.id;
    mpesaId = accounts!.find((a) => a.name === 'M-Pesa')!.id;
    cashId = accounts!.find((a) => a.name === 'Dinheiro físico')!.id;

    // Definir saldo inicial de 5.000 MT no M-Pesa para testes de transferências/despesas
    const { error: initErr } = await clientA
      .from('financial_accounts')
      .update({ initial_balance: 5000 })
      .eq('id', mpesaId);
    expect(initErr).toBeNull();

    const { data: cats } = await clientA.from('transaction_categories').select('*');
    incomeCatId = cats!.find((c) => c.type === 'income' && c.name === 'Salário')!.id;
    expenseCatId = cats!.find((c) => c.type === 'expense' && c.name === 'Alimentação')!.id;

    const { data: goals } = await clientA.from('savings_goals').select('*');
    savingsGoalId = goals!.find((g) => g.name === 'Reserva de emergência')!.id;
  });

  it('TESTE 1 — Entrada com dízimo (10.000 MT no BCI)', async () => {
    const before = await getAccount(clientA, bciId);
    const { data, error } = await clientA.rpc('create_income_transaction', {
      p_account_id: bciId,
      p_category_id: incomeCatId,
      p_amount: 10000,
      p_description: 'Salário mensal',
      p_apply_tithe: true,
    });
    expect(error).toBeNull();
    expect(data.ok).toBe(true);
    expect(Number(data.tithe_reserved)).toBe(1000);
    firstIncomeTxId = data.transaction.id;

    const after = await getAccount(clientA, bciId);
    expect(after.real - before.real).toBe(10000);
    expect(after.tithe - before.tithe).toBe(1000);
    expect(after.available - before.available).toBe(9000);
  });

  it('TESTE 2 — Entrada sem dízimo (2.000 MT no BCI)', async () => {
    const before = await getAccount(clientA, bciId);
    const titheBefore = await getTitheSummary(clientA);

    const { data, error } = await clientA.rpc('create_income_transaction', {
      p_account_id: bciId,
      p_category_id: incomeCatId,
      p_amount: 2000,
      p_description: 'Reembolso sem dízimo',
      p_apply_tithe: false,
    });
    expect(error).toBeNull();
    expect(Number(data.tithe_reserved)).toBe(0);

    const after = await getAccount(clientA, bciId);
    const titheAfter = await getTitheSummary(clientA);
    expect(after.real - before.real).toBe(2000);
    expect(after.tithe).toBe(before.tithe);
    expect(after.available - before.available).toBe(2000);
    expect(titheAfter.reserved).toBe(titheBefore.reserved);
  });

  it('TESTE 3 — Pagamento parcial de dízimo (400 MT no BCI)', async () => {
    const before = await getAccount(clientA, bciId);
    const titheBefore = await getTitheSummary(clientA);

    const { data, error } = await clientA.rpc('create_tithe_payment', {
      p_account_id: bciId,
      p_amount: 400,
      p_notes: 'Entrega parcial na igreja',
    });
    expect(error).toBeNull();
    expect(data.ok).toBe(true);

    const after = await getAccount(clientA, bciId);
    const titheAfter = await getTitheSummary(clientA);

    expect(before.real - after.real).toBe(400);
    expect(titheBefore.pending - titheAfter.pending).toBe(400);
    expect(titheAfter.paid - titheBefore.paid).toBe(400);
    expect(titheAfter.reserved).toBe(titheBefore.reserved); // Sem nova reserva!
    expect(after.expenses).toBe(before.expenses); // Sem duplicação em despesas comuns!
    expect(after.available).toBe(before.available); // Estava reservado -> disponível mantém-se!
  });

  it('TESTE 4 — Transferência com taxa adicional (2.000 MT M-Pesa → BCI + 50 MT taxa)', async () => {
    const mpesaBefore = await getAccount(clientA, mpesaId);
    const bciBefore = await getAccount(clientA, bciId);
    const totalBefore = await getTotalRealMoney(clientA);
    const titheBefore = await getTitheSummary(clientA);

    const { data, error } = await clientA.rpc('create_transfer', {
      p_from_account_id: mpesaId,
      p_to_account_id: bciId,
      p_amount: 2000,
      p_fee_amount: 50,
      p_fee_mode: 'additional',
      p_description: 'Reforço conta BCI',
    });
    expect(error).toBeNull();
    expect(data.ok).toBe(true);

    const mpesaAfter = await getAccount(clientA, mpesaId);
    const bciAfter = await getAccount(clientA, bciId);
    const totalAfter = await getTotalRealMoney(clientA);
    const titheAfter = await getTitheSummary(clientA);

    expect(mpesaBefore.real - mpesaAfter.real).toBe(2050);
    expect(bciAfter.real - bciBefore.real).toBe(2000);
    expect(mpesaAfter.transferFees - mpesaBefore.transferFees).toBe(50);
    expect(totalBefore - totalAfter).toBe(50);
    expect(titheAfter.reserved).toBe(titheBefore.reserved); // Transferência não gera dízimo!
  });

  it('TESTE 5 — Despesa (100 MT no M-Pesa)', async () => {
    const before = await getAccount(clientA, mpesaId);

    const { data, error } = await clientA.rpc('create_expense_transaction', {
      p_account_id: mpesaId,
      p_category_id: expenseCatId,
      p_amount: 100,
      p_description: 'Lanche e pão',
    });
    expect(error).toBeNull();
    expect(data.ok).toBe(true);

    const after = await getAccount(clientA, mpesaId);
    expect(before.real - after.real).toBe(100);
    expect(after.expenses - before.expenses).toBe(100);
  });

  it('TESTE 6 — Reserva de poupança (1.000 MT no BCI)', async () => {
    const before = await getAccount(clientA, bciId);

    const { data, error } = await clientA.rpc('record_savings_allocation', {
      p_goal_id: savingsGoalId,
      p_account_id: bciId,
      p_allocation_type: 'deposit',
      p_amount: 1000,
      p_notes: 'Reserva mensal de emergência',
    });
    expect(error).toBeNull();
    expect(data.ok).toBe(true);

    const after = await getAccount(clientA, bciId);
    expect(after.real).toBe(before.real); // Saldo real permanece igual!
    expect(before.available - after.available).toBe(1000); // Disponível diminui 1.000 MT!
    expect(after.savings - before.savings).toBe(1000);

    const { data: goal } = await clientA
      .from('v_savings_goals_summary')
      .select('*')
      .eq('id', savingsGoalId)
      .single();
    expect(Number(goal!.accumulated_amount)).toBe(1000);
    expect(Number(goal!.progress_percent)).toBeGreaterThan(0);
  });

  it('TESTE 7 — Saldo insuficiente (permite continuar e apresenta saldo negativo)', async () => {
    const before = await getAccount(clientA, cashId);
    expect(before.available).toBe(0);

    const { data, error } = await clientA.rpc('create_expense_transaction', {
      p_account_id: cashId,
      p_category_id: expenseCatId,
      p_amount: 350,
      p_description: 'Despesa acima do saldo',
    });
    expect(error).toBeNull();
    expect(data.ok).toBe(true);

    const after = await getAccount(clientA, cashId);
    expect(after.real).toBe(-350);
    expect(after.available).toBe(-350);
  });

  it('TESTE 8 — Isolamento dos dados entre dois utilizadores (Row Level Security)', async () => {
    const { data: accountsA } = await clientA.from('financial_accounts').select('id, user_id');
    const { data: accountsB } = await clientB.from('financial_accounts').select('id, user_id');

    expect(accountsA!.length).toBe(7);
    expect(accountsB!.length).toBe(7);

    const idsA = new Set(accountsA!.map((a) => a.id));
    for (const accB of accountsB!) {
      expect(idsA.has(accB.id)).toBe(false);
    }

    // User B não pode ver nenhuma transacção do User A
    const { data: txB } = await clientB.from('transactions').select('*');
    expect(txB).toEqual([]);

    // User B tenta ler explicitamente uma conta de User A -> retorna 0 linhas
    const { data: leakAttempt } = await clientB
      .from('financial_accounts')
      .select('*')
      .eq('id', bciId);
    expect(leakAttempt).toEqual([]);

    // User B tenta inserir transacção na conta do User A -> rejeitado!
    const { error: crossInsertErr } = await clientB.rpc('create_expense_transaction', {
      p_account_id: bciId,
      p_category_id: null,
      p_amount: 50,
      p_description: 'Tentativa não autorizada',
    });
    expect(crossInsertErr).not.toBeNull();
  });

  it('TESTE 9 — Edição de entrada com dízimo + reconciliação e auditoria', async () => {
    // Editar a entrada inicial de 10.000 MT para 3.000 MT (dízimo passa de 1.000 para 300,
    // mas já foram pagos 400 MT no Teste 3 -> deve alertar crédito de 100 MT sem apagar o pagamento!)
    const { data, error } = await clientA.rpc('update_income_transaction', {
      p_transaction_id: firstIncomeTxId,
      p_account_id: bciId,
      p_category_id: incomeCatId,
      p_amount: 3000,
      p_description: 'Salário mensal corrigido',
      p_transaction_date: new Date().toISOString().slice(0, 10),
      p_notes: 'Ajuste de valor',
      p_apply_tithe: true,
    });
    expect(error).toBeNull();
    expect(data.ok).toBe(true);
    expect(Number(data.tithe_reserved)).toBe(300);
    expect(data.tithe_reconciliation_warning).toBe(true);
    expect(Number(data.tithe_credit)).toBe(100);

    // Pagamento anterior de 400 MT permanece intacto!
    const titheAfter = await getTitheSummary(clientA);
    expect(titheAfter.reserved).toBe(300);
    expect(titheAfter.paid).toBe(400);
    expect(titheAfter.pending).toBe(0);
    expect(titheAfter.credit).toBe(100);

    // Histórico de auditoria registado
    const { data: logs } = await clientA
      .from('audit_logs')
      .select('*')
      .eq('entity_id', firstIncomeTxId)
      .eq('action', 'update');
    expect(logs!.length).toBeGreaterThanOrEqual(1);

    // Tentar eliminar entrada quando há pagamento associado exige reconciliação explícita!
    const { data: delAttempt } = await clientA.rpc('delete_transaction_safe', {
      p_transaction_id: firstIncomeTxId,
      p_reconcile_tithe: false,
    });
    expect(delAttempt.ok).toBe(false);
    expect(delAttempt.reconciliation_required).toBe(true);
  });

  it('TESTE 10 — Transferência simples entre contas (sem criar entrada nem despesa)', async () => {
    const bciBefore = await getAccount(clientA, bciId);
    const mpesaBefore = await getAccount(clientA, mpesaId);
    const { count: txCountBefore } = await clientA
      .from('transactions')
      .select('*', { count: 'exact', head: true });

    const { data, error } = await clientA.rpc('create_transfer', {
      p_from_account_id: bciId,
      p_to_account_id: mpesaId,
      p_amount: 500,
      p_fee_amount: 0,
      p_fee_mode: 'additional',
      p_description: 'Transferência simples BCI → M-Pesa',
    });
    expect(error).toBeNull();
    expect(data.ok).toBe(true);

    const bciAfter = await getAccount(clientA, bciId);
    const mpesaAfter = await getAccount(clientA, mpesaId);
    const { count: txCountAfter } = await clientA
      .from('transactions')
      .select('*', { count: 'exact', head: true });

    expect(bciBefore.real - bciAfter.real).toBe(500);
    expect(mpesaAfter.real - mpesaBefore.real).toBe(500);
    expect(txCountAfter).toBe(txCountBefore); // Nenhuma entrada ou despesa comum criada!
  });

  it('BÓNUS — Cópia de segurança exige confirmação explícita para restauro', async () => {
    const { data: backupRes, error: bkErr } = await clientA.rpc('create_user_backup', {
      p_backup_type: 'manual',
      p_notes: 'Backup de teste',
    });
    expect(bkErr).toBeNull();
    expect(backupRes.ok).toBe(true);

    // Sem confirmação explícita deve falhar
    const { error: refuseErr } = await clientA.rpc('restore_user_backup', {
      p_backup_id: backupRes.backup.id,
      p_confirm_overwrite: false,
    });
    expect(refuseErr).not.toBeNull();

    // Com confirmação explícita restaura com sucesso
    const { data: restoreRes, error: restErr } = await clientA.rpc('restore_user_backup', {
      p_backup_id: backupRes.backup.id,
      p_confirm_overwrite: true,
    });
    expect(restErr).toBeNull();
    expect(restoreRes.ok).toBe(true);
  });
});
