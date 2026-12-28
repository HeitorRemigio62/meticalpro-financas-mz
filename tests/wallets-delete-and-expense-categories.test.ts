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

const EXPECTED_6_EXPENSE_CATEGORIES = [
  'Transporte',
  'Alimentação',
  'Casa',
  'Outro',
  'Compras pessoais',
  'Entretenimento e lazer',
];

describe('Eliminação Lógica de Carteiras e 6 Categorias Obrigatórias de Despesas (13 Cenários)', () => {
  const client = makeClient();
  const runId = Date.now();
  const email = `teste.carteiras.cats.${runId}@financas.mz`;
  const password = 'PasswordSegura2027!';

  let cashId = '';
  let mpesaId = '';
  let emolaId = '';
  let bciId = '';
  let bimId = '';
  let fnbId = '';
  let mozaId = '';
  let reserveWalletId = '';
  let titheWalletId = '';

  let incomeSalaryCatId = '';
  let expenseCatsByName = new Map<string, string>();
  let firstHistoryTxId = '';

  async function getAccount(id: string) {
    const { data, error } = await client
      .from('v_account_balances')
      .select('*')
      .eq('id', id)
      .single();
    if (error) throw error;
    return data;
  }

  beforeAll(async () => {
    const { data, error } = await client.auth.signUp({ email, password });
    if (error || !data.user) {
      throw new Error(`Falha ao registar utilizador de teste: ${error?.message}`);
    }
    await client.rpc('ensure_user_initialized');

    const { data: accs } = await client.from('financial_accounts').select('*');
    cashId = accs?.find((a) => a.name === 'Dinheiro físico')?.id ?? '';
    mpesaId = accs?.find((a) => a.name === 'M-Pesa')?.id ?? '';
    emolaId = accs?.find((a) => a.name === 'e-Mola')?.id ?? '';
    bciId = accs?.find((a) => a.name === 'BCI')?.id ?? '';
    bimId = accs?.find((a) => a.name === 'BIM')?.id ?? '';
    fnbId = accs?.find((a) => a.name === 'FNB')?.id ?? '';
    mozaId = accs?.find((a) => a.name === 'Moza Banco')?.id ?? '';

    expect(cashId).toBeTruthy();
    expect(mpesaId).toBeTruthy();
    expect(emolaId).toBeTruthy();
    expect(bciId).toBeTruthy();
    expect(bimId).toBeTruthy();
    expect(fnbId).toBeTruthy();
    expect(mozaId).toBeTruthy();

    const { data: cats } = await client.from('transaction_categories').select('*');
    incomeSalaryCatId = cats?.find((c) => c.type === 'income' && c.name === 'Salário')?.id ?? '';
    expect(incomeSalaryCatId).toBeTruthy();

    for (const c of cats ?? []) {
      if (c.type === 'expense' && !c.is_system && c.is_active) {
        expenseCatsByName.set(c.name, c.id);
      }
    }
  });

  // --- CATEGORIAS DE DESPESAS ---
  it('9. Sistema cria exactamente as 6 categorias activas de despesa sem categorias antigas activas', async () => {
    expect(Array.from(expenseCatsByName.keys()).sort()).toEqual(
      [...EXPECTED_6_EXPENSE_CATEGORIES].sort()
    );
  });

  it('10. Tentativa de registar despesa sem categoria é bloqueada com mensagem exacta', async () => {
    const { error } = await client.rpc('create_expense_transaction', {
      p_account_id: bciId,
      p_category_id: null,
      p_amount: 250,
      p_description: 'Despesa sem categoria',
      p_transaction_date: '2026-12-20',
      p_notes: '',
    });
    expect(error).not.toBeNull();
    expect(error?.message).toContain('Seleccione uma categoria para continuar.');
  });

  it('11. Registo de despesa com cada uma das 6 categorias conclui correctamente', async () => {
    // Primeiro creditar saldo no BCI para cobrir despesas
    await client.rpc('create_income_transaction', {
      p_account_id: bciId,
      p_category_id: incomeSalaryCatId,
      p_amount: 10000,
      p_description: 'Salário base teste categorias',
      p_transaction_date: '2026-12-01',
      p_notes: '',
      p_apply_tithe: false,
    });

    for (const catName of EXPECTED_6_EXPENSE_CATEGORIES) {
      const catId = expenseCatsByName.get(catName)!;
      const { data, error } = await client.rpc('create_expense_transaction', {
        p_account_id: bciId,
        p_category_id: catId,
        p_amount: 100,
        p_description: `Teste ${catName}`,
        p_transaction_date: '2026-12-05',
        p_notes: '',
      });
      expect(error).toBeNull();
      expect(data?.ok).toBe(true);
      expect(data?.transaction?.category_id).toBe(catId);
    }

    const bci = await getAccount(bciId);
    expect(Number(bci.real_balance)).toBe(9400);
  });

  it('12. Edição de despesa antiga preserva categoria original (mesmo arquivada) até ser alterada', async () => {
    const userRes = await client.auth.getUser();
    const userId = userRes.data.user!.id;

    // Simular categoria legada desactivada com despesa histórica já registada
    const { data: legacyCat, error: legErr } = await client
      .from('transaction_categories')
      .insert({
        user_id: userId,
        name: 'Comunicação Antiga Teste',
        type: 'expense',
        color: '#0891b2',
        is_system: false,
        is_active: false,
      })
      .select()
      .single();
    expect(legErr).toBeNull();

    const { data: oldTxRes, error: txErr } = await client.rpc('create_expense_transaction', {
      p_account_id: bciId,
      p_category_id: legacyCat!.id,
      p_amount: 400,
      p_description: 'Recarga Internet Histórica',
      p_transaction_date: '2026-12-06',
      p_notes: '',
    });
    expect(txErr).toBeNull();
    const txId = oldTxRes.transaction.id as string;
    firstHistoryTxId = txId;

    // Actualizar apenas o valor/descrição mantendo a categoria histórica original
    const { data: upd1, error: upd1Err } = await client.rpc('update_expense_transaction', {
      p_transaction_id: txId,
      p_account_id: bciId,
      p_category_id: legacyCat!.id,
      p_amount: 450,
      p_description: 'Recarga Internet Histórica Editada',
      p_transaction_date: '2026-12-06',
      p_notes: '',
    });
    expect(upd1Err).toBeNull();
    expect(upd1.transaction.category_id).toBe(legacyCat!.id);

    // Tentar remover categoria ao editar -> deve bloquear!
    const { error: nullEditErr } = await client.rpc('update_expense_transaction', {
      p_transaction_id: txId,
      p_account_id: bciId,
      p_category_id: null,
      p_amount: 450,
      p_description: 'Recarga sem categoria',
      p_transaction_date: '2026-12-06',
      p_notes: '',
    });
    expect(nullEditErr).not.toBeNull();
    expect(nullEditErr?.message).toContain('Seleccione uma categoria para continuar.');

    // Alterar manualmente para nova categoria 'Casa'
    const casaCatId = expenseCatsByName.get('Casa')!;
    const { data: upd2, error: upd2Err } = await client.rpc('update_expense_transaction', {
      p_transaction_id: txId,
      p_account_id: bciId,
      p_category_id: casaCatId,
      p_amount: 450,
      p_description: 'Recarga Internet Histórica Editada',
      p_transaction_date: '2026-12-06',
      p_notes: '',
    });
    expect(upd2Err).toBeNull();
    expect(upd2.transaction.category_id).toBe(casaCatId);
  });

  it('13. Pagamento de despesa planeada exige categoria obrigatória e associa correctamente', async () => {
    const userRes = await client.auth.getUser();
    const userId = userRes.data.user!.id;

    // Criar despesa planeada sem categoria
    const { data: plannedNoCat, error: pErr } = await client
      .from('planned_monthly_expenses')
      .insert({
        user_id: userId,
        year: 2026,
        month: 12,
        name: 'Seguro Sem Categoria',
        expected_amount: 500,
        category_id: null,
        due_date: '2026-12-20',
      })
      .select()
      .single();
    expect(pErr).toBeNull();

    // Tentar pagar sem passar categoria -> bloqueado
    const { error: failPayErr } = await client.rpc('pay_planned_expense', {
      p_planned_expense_id: plannedNoCat!.id,
      p_account_id: bciId,
      p_category_id: null,
      p_amount: 500,
      p_description: 'Seguro Sem Categoria',
      p_payment_date: '2026-12-20',
    });
    expect(failPayErr).not.toBeNull();
    expect(failPayErr?.message).toContain('Seleccione uma categoria para continuar.');

    // Pagar escolhendo categoria 'Outro' -> concluído com categoria associada
    const outroCatId = expenseCatsByName.get('Outro')!;
    const { data: okPay, error: okPayErr } = await client.rpc('pay_planned_expense', {
      p_planned_expense_id: plannedNoCat!.id,
      p_account_id: bciId,
      p_category_id: outroCatId,
      p_amount: 500,
      p_description: 'Seguro Sem Categoria',
      p_payment_date: '2026-12-20',
    });
    expect(okPayErr).toBeNull();
    expect(okPay.status).toBe('paid');
    expect(okPay.transaction.category_id).toBe(outroCatId);
  });

  // --- GESTÃO DE CARTEIRAS (ELIMINAÇÃO LÓGICA) ---
  it('1 & 2. Carteira com saldo positivo bloqueia eliminação com mensagem exacta', async () => {
    const bciBefore = await getAccount(bciId);
    expect(Number(bciBefore.real_balance)).toBeGreaterThan(0);

    const { error } = await client.rpc('delete_financial_account', {
      p_account_id: bciId,
    });
    expect(error).not.toBeNull();
    expect(error?.message).toBe(
      'Não é possível eliminar esta carteira porque ainda possui dinheiro. Transfira ou utilize o saldo antes de eliminar.'
    );
  });

  it('4. Carteira com saldo aparente zero mas com reserva de dízimo/poupança pendente bloqueia eliminação', async () => {
    // 1) Entrada no Moza Banco de 1.000 MT com dízimo (100 MT reservado)
    await client.rpc('create_income_transaction', {
      p_account_id: mozaId,
      p_category_id: incomeSalaryCatId,
      p_amount: 1000,
      p_description: 'Entrada com dízimo no Moza',
      p_transaction_date: '2026-12-10',
      p_notes: '',
      p_apply_tithe: true,
    });

    // 2) Transferir todos os 1.000 MT para BCI sem mover a reserva de dízimo -> saldo real fica 0 MT, mas tithe_reserved = 100 MT
    const { error: trErr } = await client.rpc('create_transfer', {
      p_from_account_id: mozaId,
      p_to_account_id: bciId,
      p_amount: 1000,
      p_fee_amount: 0,
      p_fee_mode: 'additional',
      p_tithe_reserve_transferred: 0,
      p_transfer_date: '2026-12-11',
      p_description: 'Esvaziar Moza deixando dízimo associado',
    });
    expect(trErr).toBeNull();

    const moza = await getAccount(mozaId);
    expect(Number(moza.real_balance)).toBe(0);
    expect(Number(moza.tithe_reserved)).toBe(100);

    const { error: delBlockedErr } = await client.rpc('delete_financial_account', {
      p_account_id: mozaId,
    });
    expect(delBlockedErr).not.toBeNull();
    expect(delBlockedErr?.message).toContain('reservas ou obrigações financeiras pendentes');

    // Agora testar bloqueio com poupança pendente mesmo após transferência/esvaziamento:
    // Reembolsar Moza com 500 MT, reservar 500 MT num objectivo no FNB
    await client.rpc('create_transfer', {
      p_from_account_id: bciId,
      p_to_account_id: fnbId,
      p_amount: 500,
      p_fee_amount: 0,
      p_fee_mode: 'additional',
      p_transfer_date: '2026-12-11',
    });
    const { data: goals } = await client.from('savings_goals').select('id').limit(1);
    const goalId = goals![0].id;
    await client.rpc('record_savings_allocation', {
      p_goal_id: goalId,
      p_account_id: fnbId,
      p_allocation_type: 'deposit',
      p_amount: 500,
      p_allocation_date: '2026-12-11',
    });
    // Transferir os 500 MT do FNB sem mover a reserva -> FNB fica real = 0, savings_reserved = 500
    await client.rpc('create_transfer', {
      p_from_account_id: fnbId,
      p_to_account_id: bciId,
      p_amount: 500,
      p_fee_amount: 0,
      p_fee_mode: 'additional',
      p_transfer_date: '2026-12-12',
    });
    const fnbCheck = await getAccount(fnbId);
    expect(Number(fnbCheck.real_balance)).toBe(0);
    expect(Number(fnbCheck.savings_reserved)).toBe(500);

    const { error: fnbDelErr } = await client.rpc('delete_financial_account', {
      p_account_id: fnbId,
    });
    expect(fnbDelErr).not.toBeNull();
    expect(fnbDelErr?.message).toContain('reservas ou obrigações financeiras pendentes');

    // Libertar reserva no FNB e validar que agora pode ser eliminado!
    await client.rpc('record_savings_allocation', {
      p_goal_id: goalId,
      p_account_id: fnbId,
      p_allocation_type: 'withdrawal',
      p_amount: 500,
      p_allocation_date: '2026-12-12',
    });
    const { data: fnbOk, error: fnbOkErr } = await client.rpc('delete_financial_account', {
      p_account_id: fnbId,
    });
    expect(fnbOkErr).toBeNull();
    expect(fnbOk?.ok).toBe(true);
  });

  it('3, 5, 6 & 7. Carteira com saldo zero e histórico é eliminada logicamente, sai das operações e preserva histórico e relatórios', async () => {
    // Criar histórico em M-Pesa (entrada 2.000 MT sem dízimo -> despesa 500 MT -> transferir restante 1.500 MT para BCI -> saldo fica 0 MT)
    await client.rpc('create_income_transaction', {
      p_account_id: mpesaId,
      p_category_id: incomeSalaryCatId,
      p_amount: 2000,
      p_description: 'Recebimento M-Pesa Histórico',
      p_transaction_date: '2026-12-12',
      p_notes: '',
      p_apply_tithe: false,
    });
    const alimentacaoId = expenseCatsByName.get('Alimentação')!;
    await client.rpc('create_expense_transaction', {
      p_account_id: mpesaId,
      p_category_id: alimentacaoId,
      p_amount: 500,
      p_description: 'Compra M-Pesa Histórica',
      p_transaction_date: '2026-12-12',
      p_notes: '',
    });
    await client.rpc('create_transfer', {
      p_from_account_id: mpesaId,
      p_to_account_id: bciId,
      p_amount: 1500,
      p_fee_amount: 0,
      p_fee_mode: 'additional',
      p_transfer_date: '2026-12-12',
      p_description: 'Zerar M-Pesa antes de eliminar',
    });

    // Capturar totais históricos antes de eliminar
    const { data: txBefore } = await client.from('transactions').select('*');
    const { data: trBefore } = await client.from('transfers').select('*');
    const totalIncomeBefore = (txBefore ?? [])
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + Number(t.amount), 0);
    const totalExpensesBefore = (txBefore ?? [])
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + Number(t.amount), 0);

    const mpesaBefore = await getAccount(mpesaId);
    expect(Number(mpesaBefore.real_balance)).toBe(0);

    // 3. Eliminar M-Pesa com histórico e saldo zero
    const { data: delMpesa, error: delErr } = await client.rpc('delete_financial_account', {
      p_account_id: mpesaId,
    });
    expect(delErr).toBeNull();
    expect(delMpesa?.ok).toBe(true);

    const mpesaAfter = await getAccount(mpesaId);
    expect(mpesaAfter.is_deleted).toBe(true);
    expect(mpesaAfter.is_active).toBe(false);

    // 5. Garantir que carteira eliminada é rejeitada em novas operações
    const { error: incBlocked } = await client.rpc('create_income_transaction', {
      p_account_id: mpesaId,
      p_category_id: incomeSalaryCatId,
      p_amount: 100,
      p_description: 'Tentativa entrada em eliminada',
      p_apply_tithe: false,
    });
    expect(incBlocked).not.toBeNull();
    expect(incBlocked?.message).toContain('eliminada');

    const { error: expBlocked } = await client.rpc('create_expense_transaction', {
      p_account_id: mpesaId,
      p_category_id: alimentacaoId,
      p_amount: 100,
      p_description: 'Tentativa despesa em eliminada',
    });
    expect(expBlocked).not.toBeNull();
    expect(expBlocked?.message).toContain('eliminada');

    const { error: trBlocked } = await client.rpc('create_transfer', {
      p_from_account_id: bciId,
      p_to_account_id: mpesaId,
      p_amount: 100,
      p_fee_amount: 0,
      p_fee_mode: 'additional',
    });
    expect(trBlocked).not.toBeNull();
    expect(trBlocked?.message).toContain('eliminada');

    // Confirmar que ensure_user_initialized NÃO ressuscita M-Pesa
    await client.rpc('ensure_user_initialized');
    const { data: activeWallets } = await client
      .from('v_account_balances')
      .select('id')
      .eq('is_deleted', false);
    expect(activeWallets?.some((w) => w.id === mpesaId)).toBe(false);

    // 6 & 7. Histórico e totais dos relatórios permanecem 100% intactos
    const { data: txAfter } = await client.from('transactions').select('*');
    const { data: trAfter } = await client.from('transfers').select('*');
    expect(txAfter?.length).toBe(txBefore?.length);
    expect(trAfter?.length).toBe(trBefore?.length);
    expect(txAfter?.some((t) => t.id === firstHistoryTxId)).toBe(true);

    const totalIncomeAfter = (txAfter ?? [])
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + Number(t.amount), 0);
    const totalExpensesAfter = (txAfter ?? [])
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + Number(t.amount), 0);
    expect(totalIncomeAfter).toBe(totalIncomeBefore);
    expect(totalExpensesAfter).toBe(totalExpensesBefore);
  });

  it('8. Eliminação funciona em todos os tipos de carteira: física, móvel, bancária, reserva/poupança e dízimo', async () => {
    const userRes = await client.auth.getUser();
    const userId = userRes.data.user!.id;

    // Criar carteira de poupança/reserva e carteira de dízimo personalizadas (0 MT)
    const { data: resW, error: rErr } = await client
      .from('financial_accounts')
      .insert({
        user_id: userId,
        name: 'Reserva Teste Eliminação',
        account_type: 'other',
        initial_balance: 0,
        is_reserve_wallet: true,
        reserve_purpose: 'savings',
      })
      .select('id')
      .single();
    expect(rErr).toBeNull();
    reserveWalletId = resW!.id;

    const { data: titW, error: tErr } = await client
      .from('financial_accounts')
      .insert({
        user_id: userId,
        name: 'Carteira Dízimo Teste',
        account_type: 'other',
        initial_balance: 0,
        is_reserve_wallet: true,
        reserve_purpose: 'tithe',
      })
      .select('id')
      .single();
    expect(tErr).toBeNull();
    titheWalletId = titW!.id;

    // Eliminar: e-Mola (móvel), BIM (bancária), Dinheiro físico (cash), Reserva (savings), Dízimo (tithe)
    for (const walletId of [cashId, emolaId, bimId, reserveWalletId, titheWalletId]) {
      const { data, error } = await client.rpc('delete_financial_account', {
        p_account_id: walletId,
      });
      expect(error).toBeNull();
      expect(data?.ok).toBe(true);
    }
  });
});
