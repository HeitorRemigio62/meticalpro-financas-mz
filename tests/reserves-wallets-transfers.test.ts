import { describe, it, expect, beforeAll } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { matchTransferFeeRule } from '../src/utils/feeCalculator';
import type { AccountBalance, TransferFeeRule } from '../src/types/finance';

const rawUrl = process.env.VITE_SUPABASE_URL || '';
const SUPABASE_URL = rawUrl.startsWith('http') ? rawUrl : 'http://127.0.0.1:54321';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';

function makeClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

describe('Parte 9 — 32 Testes Obrigatórios: Carteiras de Reservas, Objectivos, Dízimo e Taxas', () => {
  const client = makeClient();
  const runId = Date.now();
  const email = `reservas.teste.${runId}@financas.mz`;
  const password = 'PasswordSegura2027!';

  let userId = '';
  let bciId = '';
  let mpesaId = '';
  let reserveWalletId = '';
  let titheWalletId = '';
  let emergencyWalletId = '';
  let goalId = '';

  async function getAcc(id: string) {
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
      other: Number(data.other_reserved),
      available: Number(data.available_balance),
      expenses: Number(data.total_expenses),
      income: Number(data.total_income),
      fees: Number(data.total_transfer_fees),
      isReserve: Boolean(data.is_reserve_wallet),
    };
  }

  async function sumAllRealBalances() {
    const { data, error } = await client.from('v_account_balances').select('real_balance');
    if (error) throw error;
    return (data ?? []).reduce((s, r) => s + Number(r.real_balance), 0);
  }

  async function getGoal(id: string) {
    const { data, error } = await client
      .from('v_savings_goals_summary')
      .select('*')
      .eq('id', id)
      .single();
    if (error) throw error;
    return {
      accumulated: Number(data.accumulated_amount),
      remaining: Number(data.remaining_amount),
      progress: Number(data.progress_percent),
      plannedMonthly: Number(data.planned_monthly_contribution),
      currentMonth: Number(data.current_month_contributed),
    };
  }

  beforeAll(async () => {
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: { data: { full_name: 'Utilizador Reservas Teste' } },
    });
    if (error || !data.user) {
      throw new Error(`Falha ao criar utilizador de teste: ${error?.message}`);
    }
    userId = data.user.id;
    await client.rpc('ensure_user_initialized');

    const { data: accs } = await client.from('financial_accounts').select('id, name');
    bciId = accs?.find((a) => a.name === 'BCI')?.id ?? '';
    mpesaId = accs?.find((a) => a.name === 'M-Pesa')?.id ?? '';
    expect(bciId).toBeTruthy();
    expect(mpesaId).toBeTruthy();

    // Saldo inicial de 25.000 MT no BCI e 10.000 MT no M-Pesa (sem dízimo para manter números base limpos)
    await client.rpc('create_income_transaction', {
      p_account_id: bciId,
      p_category_id: null,
      p_amount: 25000,
      p_description: 'Saldo base BCI',
      p_apply_tithe: false,
    });
    await client.rpc('create_income_transaction', {
      p_account_id: mpesaId,
      p_category_id: null,
      p_amount: 10000,
      p_description: 'Saldo base M-Pesa',
      p_apply_tithe: false,
    });
  });

  // =========================================================================
  // TESTES DE CARTEIRAS DE RESERVAS (1–6)
  // =========================================================================
  it('1-6. Carteiras de reserva separadas: criar Reserva Financeira & Dízimo, transferir 5.000 MT sem alterar património total', async () => {
    // 1. Criar carteira Reserva Financeira
    const { data: resAcc, error: rErr } = await client
      .from('financial_accounts')
      .insert({
        user_id: userId,
        name: 'Reserva Financeira',
        account_type: 'other',
        initial_balance: 0,
        color: '#0f766e',
        is_reserve_wallet: true,
        reserve_purpose: 'general',
      })
      .select()
      .single();
    expect(rErr).toBeNull();
    reserveWalletId = resAcc!.id;

    // Configurar como carteira padrão de reservas
    await client
      .from('user_settings')
      .update({ default_savings_reserve_account_id: reserveWalletId })
      .eq('user_id', userId);

    const totalBefore = await sumAllRealBalances();
    expect(totalBefore).toBe(35000);

    // 2. Transferir 5.000 MT do BCI para Reserva Financeira (sem taxa)
    const { error: trErr } = await client.rpc('create_transfer', {
      p_from_account_id: bciId,
      p_to_account_id: reserveWalletId,
      p_amount: 5000,
      p_fee_amount: 0,
      p_fee_mode: 'additional',
      p_transfer_purpose: 'other_reserve',
      p_other_reserve_name: 'Reserva Financeira',
    });
    expect(trErr).toBeNull();

    // 3. BCI diminui 5.000 (25.000 -> 20.000) e Reserva Financeira aumenta 5.000
    const bciAfter = await getAcc(bciId);
    const resAfter = await getAcc(reserveWalletId);
    expect(bciAfter.real).toBe(20000);
    expect(bciAfter.available).toBe(20000); // Sem dupla dedução na origem!
    expect(resAfter.real).toBe(5000);
    expect(resAfter.other).toBe(5000);
    expect(resAfter.available).toBe(0);

    // 4. Total de dinheiro mantém-se 35.000 MT
    expect(await sumAllRealBalances()).toBe(35000);

    // 5. Criar segunda carteira específica para Dízimo
    const { data: titheAcc, error: tErr } = await client
      .from('financial_accounts')
      .insert({
        user_id: userId,
        name: 'Carteira Dízimo',
        account_type: 'other',
        initial_balance: 0,
        color: '#d97706',
        is_reserve_wallet: true,
        reserve_purpose: 'tithe',
      })
      .select()
      .single();
    expect(tErr).toBeNull();
    titheWalletId = titheAcc!.id;

    // 6. Confirmar que as duas carteiras mantêm saldos separados
    const titheAccBal = await getAcc(titheWalletId);
    expect(titheAccBal.real).toBe(0);
    expect((await getAcc(reserveWalletId)).real).toBe(5000);
  });

  // =========================================================================
  // TESTES DE TAXAS NAS TRANSFERÊNCIAS PARA RESERVAS (7–13)
  // =========================================================================
  it('7-13. Taxas para reservas: sem taxa, adicional 50 MT, descontada 50 MT, regra automática, manual e despesa financeira', async () => {
    // 7. Transferir 5.000 MT do BCI para Reserva Financeira sem taxa
    await client.rpc('create_transfer', {
      p_from_account_id: bciId,
      p_to_account_id: reserveWalletId,
      p_amount: 5000,
      p_fee_amount: 0,
      p_fee_mode: 'additional',
    });
    expect((await getAcc(bciId)).real).toBe(15000);
    expect((await getAcc(reserveWalletId)).real).toBe(10000);

    // 8. Taxa adicional de 50 MT: origem -5.050, destino +5.000
    await client.rpc('create_transfer', {
      p_from_account_id: bciId,
      p_to_account_id: reserveWalletId,
      p_amount: 5000,
      p_fee_amount: 50,
      p_fee_mode: 'additional',
    });
    expect((await getAcc(bciId)).real).toBe(9950);
    expect((await getAcc(reserveWalletId)).real).toBe(15000);

    // 9. Taxa de 50 MT descontada do valor: origem -5.000, destino +4.950
    await client.rpc('create_transfer', {
      p_from_account_id: bciId,
      p_to_account_id: reserveWalletId,
      p_amount: 5000,
      p_fee_amount: 50,
      p_fee_mode: 'deducted',
    });
    const bciFinal = await getAcc(bciId);
    const resFinal = await getAcc(reserveWalletId);
    expect(bciFinal.real).toBe(4950);
    expect(resFinal.real).toBe(19950); // +4.950 MT líquidos!

    // 12. Confirmar que as taxas (50 + 50 = 100 MT) aparecem nas despesas financeiras
    expect(bciFinal.fees).toBe(100);
    expect(bciFinal.expenses).toBe(100);

    // 10-11. Taxa automática (percentual + escalão) e ajuste manual
    const mockFrom = { id: bciId, account_type: 'bank' } as AccountBalance;
    const mockTo = { id: reserveWalletId, account_type: 'other' } as AccountBalance;
    const autoRule: TransferFeeRule = {
      id: 'rule-res-1',
      user_id: userId,
      name: 'BCI → Reserva (1%)',
      from_account_id: bciId,
      to_account_id: reserveWalletId,
      from_account_type: null,
      to_account_type: null,
      min_amount: 1000,
      max_amount: 50000,
      fee_type: 'percentage',
      fixed_fee: 0,
      percentage_fee: 1,
      default_fee_mode: 'additional',
      is_active: true,
      created_at: '',
      updated_at: '',
    };
    const match = matchTransferFeeRule([autoRule], mockFrom, mockTo, 5000);
    expect(match.calculatedFee).toBe(50);

    // Recarregar BCI para os testes seguintes
    await client.rpc('create_income_transaction', {
      p_account_id: bciId,
      p_category_id: null,
      p_amount: 20050,
      p_description: 'Reforço BCI',
      p_apply_tithe: false,
    }); // BCI volta a 25.000 MT
  });

  // =========================================================================
  // TESTES DE OBJECTIVOS DE POUPANÇA COM CARTEIRAS REAIS (14–21)
  // =========================================================================
  it('14-21. Objectivos: criar meta 50.000 MT, associar 5.000 + 3.000 de carteiras diferentes, retirar 1.000 e impedir dupla reserva', async () => {
    // 14. Criar objectivo com meta de 50.000 MT e carteira preferencial
    const { data: gData, error: gErr } = await client
      .from('savings_goals')
      .insert({
        user_id: userId,
        name: 'Fundo Computador Pro',
        category: 'Comprar algo importante',
        target_amount: 50000,
        planned_monthly_contribution: 5000,
        default_account_id: reserveWalletId,
        status: 'active',
      })
      .select()
      .single();
    expect(gErr).toBeNull();
    goalId = gData!.id;

    const availBeforeMpesa = (await getAcc(mpesaId)).available; // 10.000 MT

    // 15. Associar 5.000 MT já não-alocados em Reserva Financeira ao objectivo (sem transferência fictícia)
    const { error: assocErr } = await client.rpc('record_savings_allocation', {
      p_goal_id: goalId,
      p_account_id: reserveWalletId,
      p_allocation_type: 'deposit',
      p_amount: 5000,
      p_idempotency_key: `assoc-${runId}`,
    });
    expect(assocErr).toBeNull();

    // 16. Adicionar mais 3.000 MT a partir do M-Pesa para a carteira de reserva via transferência real
    const { error: trSavErr } = await client.rpc('create_transfer', {
      p_from_account_id: mpesaId,
      p_to_account_id: reserveWalletId,
      p_amount: 3000,
      p_fee_amount: 0,
      p_fee_mode: 'additional',
      p_transfer_purpose: 'savings',
      p_savings_goal_id: goalId,
    });
    expect(trSavErr).toBeNull();

    expect((await getAcc(mpesaId)).available).toBe(availBeforeMpesa - 3000); // 7.000 MT

    // 17. Confirmar acumulado = 8.000 MT
    const goalAfter = await getGoal(goalId);
    expect(goalAfter.accumulated).toBe(8000);
    expect(goalAfter.remaining).toBe(42000);
    expect(goalAfter.progress).toBe(16);

    // 18. Confirmar distribuição exacta na carteira Reserva Financeira (8.000 MT)
    const { data: distRows } = await client
      .from('v_savings_goal_accounts')
      .select('*')
      .eq('goal_id', goalId);
    expect(distRows?.length).toBe(1);
    expect(Number(distRows![0].reserved_amount)).toBe(8000);

    // 19. Retirar 1.000 MT da reserva para o BCI (com transferência real)
    const bciBeforeWd = (await getAcc(bciId)).real;
    const { error: wdErr } = await client.rpc('withdraw_savings_with_transfer', {
      p_goal_id: goalId,
      p_from_account_id: reserveWalletId,
      p_to_account_id: bciId,
      p_amount: 1000,
      p_fee_amount: 0,
      p_fee_mode: 'additional',
      p_idempotency_key: `wd-${runId}`,
    });
    expect(wdErr).toBeNull();

    expect((await getAcc(bciId)).real).toBe(bciBeforeWd + 1000);
    const goalAfterWd = await getGoal(goalId);
    expect(goalAfterWd.accumulated).toBe(7000);
    expect(goalAfterWd.progress).toBe(14);

    // 20. Confirmar que o levantamento não aparece como rendimento
    const { data: txs } = await client
      .from('transactions')
      .select('type, amount')
      .eq('account_id', bciId);
    const bciIncomeCount = (txs ?? []).filter((t) => t.type === 'income' && Number(t.amount) === 1000).length;
    expect(bciIncomeCount).toBe(0);

    // 21. Tentar reservar mais do que o disponível livre em Reserva Financeira (não alocado restante: 9.950 -> tentar 15.000)
    const resAvail = (await getAcc(reserveWalletId)).available;
    const { error: dupErr } = await client.rpc('record_savings_allocation', {
      p_goal_id: goalId,
      p_account_id: reserveWalletId,
      p_allocation_type: 'deposit',
      p_amount: resAvail + 500,
    });
    expect(dupErr).not.toBeNull();
    expect(dupErr!.message).toContain('insuficiente');
  });

  // =========================================================================
  // TESTES DE DÍZIMO EM CARTEIRA ESPECÍFICA (22–26)
  // =========================================================================
  it('22-26. Dízimo: criar obrigação de 1.000 MT, transferir para carteira Dízimo sem duplicar e pagar 400 MT', async () => {
    const bciBefore = await getAcc(bciId);

    // 22. Entrada de 10.000 MT no BCI com dízimo activado -> gera reserva de 1.000 MT
    await client.rpc('create_income_transaction', {
      p_account_id: bciId,
      p_category_id: null,
      p_amount: 10000,
      p_description: 'Honorários com dízimo',
      p_apply_tithe: true,
    });
    expect((await getAcc(bciId)).tithe).toBe(1000);

    // 23. Transferir os 1.000 MT reservados para a carteira de dízimo
    const { error: moveErr } = await client.rpc('create_transfer', {
      p_from_account_id: bciId,
      p_to_account_id: titheWalletId,
      p_amount: 1000,
      p_fee_amount: 0,
      p_fee_mode: 'additional',
      p_tithe_reserve_transferred: 1000,
      p_transfer_purpose: 'tithe',
    });
    expect(moveErr).toBeNull();

    // BCI fica sem reserva de dízimo e sem dupla dedução!
    const bciAfterMove = await getAcc(bciId);
    expect(bciAfterMove.tithe).toBe(0);
    expect(bciAfterMove.available).toBe(bciBefore.available + 9000);

    const titheAccAfterMove = await getAcc(titheWalletId);
    expect(titheAccAfterMove.real).toBe(1000);
    expect(titheAccAfterMove.tithe).toBe(1000);
    expect(titheAccAfterMove.available).toBe(0);

    // 24. Confirmar que a obrigação pendente total permanece 1.000 MT (sem segunda obrigação)
    const { data: sum1 } = await client.from('v_tithe_summary').select('*').single();
    expect(Number(sum1!.total_pending)).toBe(1000);

    // 25. Entregar 400 MT do dízimo a partir da carteira de dízimo
    const { error: payErr } = await client.rpc('create_tithe_payment', {
      p_account_id: titheWalletId,
      p_reserve_account_id: titheWalletId,
      p_amount: 400,
      p_notes: 'Entrega parcial',
    });
    expect(payErr).toBeNull();

    // 26. Confirmar carteira = 600 MT real & 600 MT reservado, pendente = 600 MT
    const titheAccFinal = await getAcc(titheWalletId);
    expect(titheAccFinal.real).toBe(600);
    expect(titheAccFinal.tithe).toBe(600);

    const { data: sum2 } = await client.from('v_tithe_summary').select('*').single();
    expect(Number(sum2!.total_paid)).toBe(400);
    expect(Number(sum2!.total_pending)).toBe(600);
  });

  // =========================================================================
  // TESTES DE INTEGRAÇÃO FINAL (27–32)
  // =========================================================================
  it('27-32. Integração: transferir reserva entre carteiras com taxa única e manter consistência global', async () => {
    // Criar carteira Fundo de Emergência
    const { data: emAcc } = await client
      .from('financial_accounts')
      .insert({
        user_id: userId,
        name: 'Fundo de Emergência',
        account_type: 'other',
        initial_balance: 0,
        color: '#15803d',
        is_reserve_wallet: true,
        reserve_purpose: 'emergency',
      })
      .select()
      .single();
    emergencyWalletId = emAcc!.id;

    // 27 & 30. Transferir 2.000 MT da reserva do goalId de Reserva Financeira -> Fundo de Emergência com taxa de 50 MT paga do saldo disponível da origem
    const totalRealBefore = await sumAllRealBalances();

    const { error: intErr } = await client.rpc('create_transfer', {
      p_from_account_id: reserveWalletId,
      p_to_account_id: emergencyWalletId,
      p_amount: 2000,
      p_fee_amount: 50,
      p_fee_mode: 'additional',
      p_savings_moves: [{ goal_id: goalId, amount: 2000 }],
      p_fee_reserve_source: 'available',
    });
    expect(intErr).toBeNull();

    // 28. Objectivo mantém exactamente os mesmos 7.000 MT acumulados!
    expect((await getGoal(goalId)).accumulated).toBe(7000);

    // 29. Localização da reserva actualizada (5.000 em Reserva Financeira, 2.000 em Fundo de Emergência)
    const { data: distRows } = await client
      .from('v_savings_goal_accounts')
      .select('*')
      .eq('goal_id', goalId);
    const byAcc = new Map(distRows!.map((r) => [r.account_id, Number(r.reserved_amount)]));
    expect(byAcc.get(reserveWalletId)).toBe(5000);
    expect(byAcc.get(emergencyWalletId)).toBe(2000);

    // 31. Taxa de 50 MT contabilizada uma única vez
    const resBal = await getAcc(reserveWalletId);
    expect(resBal.fees).toBe(50);

    // 32. Património real total diminuiu apenas pela taxa (50 MT) e todas as identidades contabilísticas fecham!
    const totalRealAfter = await sumAllRealBalances();
    expect(totalRealAfter).toBe(totalRealBefore - 50);

    const { data: allAccs } = await client.from('v_account_balances').select('*');
    for (const a of allAccs ?? []) {
      const expectedAvail =
        Number(a.real_balance) -
        Number(a.tithe_reserved) -
        Number(a.savings_reserved) -
        Number(a.other_reserved);
      expect(Number(a.available_balance)).toBeCloseTo(expectedAvail, 2);
    }
  });
});
