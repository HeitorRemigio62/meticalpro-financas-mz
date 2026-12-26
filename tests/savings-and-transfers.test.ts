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

describe('Parte 5 — 22 Testes Obrigatórios: Poupanças por Objectivos e Taxas de Transferência', () => {
  const client = makeClient();
  const runId = Date.now();
  const email = `poupan.teste.${runId}@financas.mz`;
  const password = 'PasswordSegura2027!';

  let bciId = '';
  let mpesaId = '';
  let cashId = '';
  let computerGoalId = '';
  let secondGoalId = '';
  let mpesaDepositId = '';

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
      available: Number(data.available_balance),
      expenses: Number(data.total_expenses),
      income: Number(data.total_income),
      fees: Number(data.total_transfer_fees),
    };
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
      status: data.status as string,
    };
  }

  async function getGoalAccounts(goalId: string) {
    const { data, error } = await client
      .from('v_savings_goal_accounts')
      .select('*')
      .eq('goal_id', goalId);
    if (error) throw error;
    return (data ?? []).map((r) => ({
      accountId: r.account_id as string,
      accountName: r.account_name as string,
      reserved: Number(r.reserved_amount),
    }));
  }

  beforeAll(async () => {
    const sign = await client.auth.signUp({
      email,
      password,
      options: { data: { full_name: 'Tester Poupanças' } },
    });
    expect(sign.error).toBeNull();

    const { data: accounts } = await client.from('v_account_balances').select('*');
    bciId = accounts!.find((a) => a.name === 'BCI')!.id;
    mpesaId = accounts!.find((a) => a.name === 'M-Pesa')!.id;
    cashId = accounts!.find((a) => a.name === 'Dinheiro físico')!.id;

    // Saldos iniciais: BCI = 25.000 MT, M-Pesa = 15.000 MT, Dinheiro físico = 0 MT
    await client.from('financial_accounts').update({ initial_balance: 25000 }).eq('id', bciId);
    await client.from('financial_accounts').update({ initial_balance: 15000 }).eq('id', mpesaId);
  });

  // =========================================================================
  // TESTES DE POUPANÇAS (1 a 10)
  // =========================================================================

  it('1. Criar um objectivo com meta de 50.000 MT', async () => {
    const { data, error } = await client
      .from('savings_goals')
      .insert({
        user_id: (await client.auth.getUser()).data.user!.id,
        name: 'Comprar um computador',
        category: 'Comprar algo importante',
        target_amount: 50000,
        status: 'active',
        description: 'Portátil de trabalho',
      })
      .select()
      .single();
    expect(error).toBeNull();
    computerGoalId = data!.id;

    const goal = await getGoal(computerGoalId);
    expect(goal.accumulated).toBe(0);
    expect(goal.remaining).toBe(50000);
    expect(goal.progress).toBe(0);
  });

  it('2. Adicionar 10.000 MT do BCI: saldo real não diminui, saldo disponível diminui', async () => {
    const bciBefore = await getAcc(bciId);

    const { error } = await client.rpc('record_savings_allocation', {
      p_goal_id: computerGoalId,
      p_account_id: bciId,
      p_allocation_type: 'deposit',
      p_amount: 10000,
      p_notes: 'Primeira reserva BCI',
      p_idempotency_key: `k-bci-${runId}`,
    });
    expect(error).toBeNull();

    const bciAfter = await getAcc(bciId);
    expect(bciAfter.real).toBe(bciBefore.real); // 25.000 mantém-se!
    expect(bciBefore.available - bciAfter.available).toBe(10000);
    expect(bciAfter.savings - bciBefore.savings).toBe(10000);
  });

  it('3. Adicionar mais 5.000 MT do M-Pesa ao mesmo objectivo', async () => {
    const mpesaBefore = await getAcc(mpesaId);
    const { data, error } = await client.rpc('record_savings_allocation', {
      p_goal_id: computerGoalId,
      p_account_id: mpesaId,
      p_allocation_type: 'deposit',
      p_amount: 5000,
      p_notes: 'Reforço M-Pesa',
      p_idempotency_key: `k-mpesa-${runId}`,
    });
    expect(error).toBeNull();
    mpesaDepositId = data.allocation.id;

    const mpesaAfter = await getAcc(mpesaId);
    expect(mpesaAfter.real).toBe(mpesaBefore.real);
    expect(mpesaBefore.available - mpesaAfter.available).toBe(5000);
  });

  it('4. Total poupado é 15.000 MT e distribuição por carteira está correcta', async () => {
    const goal = await getGoal(computerGoalId);
    expect(goal.accumulated).toBe(15000);
    expect(goal.remaining).toBe(35000);
    expect(goal.progress).toBe(30);

    const dist = await getGoalAccounts(computerGoalId);
    expect(dist.find((d) => d.accountId === bciId)?.reserved).toBe(10000);
    expect(dist.find((d) => d.accountId === mpesaId)?.reserved).toBe(5000);
  });

  it('5. Levantar 3.000 MT para o BCI: valor reservado diminui e disponível aumenta', async () => {
    const bciBefore = await getAcc(bciId);

    const { error } = await client.rpc('record_savings_allocation', {
      p_goal_id: computerGoalId,
      p_account_id: bciId,
      p_allocation_type: 'withdrawal',
      p_amount: 3000,
      p_notes: 'Levantamento parcial',
    });
    expect(error).toBeNull();

    const bciAfter = await getAcc(bciId);
    const goal = await getGoal(computerGoalId);
    expect(bciAfter.real).toBe(bciBefore.real);
    expect(bciAfter.available - bciBefore.available).toBe(3000);
    expect(bciBefore.savings - bciAfter.savings).toBe(3000);
    expect(goal.accumulated).toBe(12000);
  });

  it('6. Contribuições de poupança não aparecem como despesas', async () => {
    const bci = await getAcc(bciId);
    const mpesa = await getAcc(mpesaId);
    expect(bci.expenses).toBe(0);
    expect(mpesa.expenses).toBe(0);
  });

  it('7. Levantamentos de poupança não aparecem como rendimentos', async () => {
    const bci = await getAcc(bciId);
    expect(bci.income).toBe(0);
  });

  it('8. Tentar reservar o mesmo dinheiro duas vezes: sistema impede duplicação', async () => {
    // 8a. Replay da mesma chave idempotente NÃO duplica reserva
    const before = await getGoal(computerGoalId);
    const { data: replay } = await client.rpc('record_savings_allocation', {
      p_goal_id: computerGoalId,
      p_account_id: mpesaId,
      p_allocation_type: 'deposit',
      p_amount: 5000,
      p_idempotency_key: `k-mpesa-${runId}`,
    });
    expect(replay.idempotent_replay).toBe(true);
    const afterReplay = await getGoal(computerGoalId);
    expect(afterReplay.accumulated).toBe(before.accumulated);

    // 8b. Tentar reservar acima do saldo disponível (reutilizar dinheiro já reservado) falha!
    const { data: g2 } = await client
      .from('savings_goals')
      .insert({
        user_id: (await client.auth.getUser()).data.user!.id,
        name: 'Segundo Objectivo',
        target_amount: 30000,
      })
      .select()
      .single();
    secondGoalId = g2!.id;

    // M-Pesa tem 15.000 real, 5.000 já reservados -> 10.000 disponíveis. Tentar reservar 12.000 falha!
    const { error: dupErr } = await client.rpc('record_savings_allocation', {
      p_goal_id: secondGoalId,
      p_account_id: mpesaId,
      p_allocation_type: 'deposit',
      p_amount: 12000,
    });
    expect(dupErr).not.toBeNull();
  });

  it('9. Transferir dinheiro reservado entre carteiras mantém valor acumulado e actualiza distribuição', async () => {
    // Transferir 2.000 MT do BCI para M-Pesa acompanhando 2.000 MT da reserva de poupança do computador
    const goalBefore = await getGoal(computerGoalId);
    const distBefore = await getGoalAccounts(computerGoalId);
    const bciSavedBefore = distBefore.find((d) => d.accountId === bciId)!.reserved; // 7.000
    const mpesaSavedBefore = distBefore.find((d) => d.accountId === mpesaId)!.reserved; // 5.000

    const { error } = await client.rpc('create_transfer', {
      p_from_account_id: bciId,
      p_to_account_id: mpesaId,
      p_amount: 2000,
      p_fee_amount: 0,
      p_fee_mode: 'additional',
      p_savings_moves: [{ goal_id: computerGoalId, amount: 2000 }],
      p_description: 'Mover reserva BCI → M-Pesa',
    });
    expect(error).toBeNull();

    const goalAfter = await getGoal(computerGoalId);
    const distAfter = await getGoalAccounts(computerGoalId);
    expect(goalAfter.accumulated).toBe(goalBefore.accumulated); // 12.000 inalterado!
    expect(distAfter.find((d) => d.accountId === bciId)!.reserved).toBe(bciSavedBefore - 2000); // 5.000
    expect(distAfter.find((d) => d.accountId === mpesaId)!.reserved).toBe(mpesaSavedBefore + 2000); // 7.000
  });

  it('10. Editar e anular contribuição recalcula saldos e reservas correctamente', async () => {
    // Editar contribuição M-Pesa de 5.000 para 6.000 MT
    const { error: editErr } = await client.rpc('update_savings_allocation', {
      p_allocation_id: mpesaDepositId,
      p_account_id: mpesaId,
      p_amount: 6000,
      p_allocation_date: new Date().toISOString().slice(0, 10),
      p_notes: 'Contribuição ajustada',
    });
    expect(editErr).toBeNull();

    let goal = await getGoal(computerGoalId);
    expect(goal.accumulated).toBe(13000);

    // Anular essa contribuição de 6.000 MT (M-Pesa tem 8.000 MT reservados nesse objectivo, logo >= 6.000)
    const { error: delErr } = await client.rpc('delete_savings_allocation', {
      p_allocation_id: mpesaDepositId,
    });
    expect(delErr).toBeNull();

    goal = await getGoal(computerGoalId);
    expect(goal.accumulated).toBe(7000);
  });

  // =========================================================================
  // TESTES DE TAXAS DE TRANSFERÊNCIA (11 a 18)
  // =========================================================================

  it('11. Transferir 2.000 MT M-Pesa → BCI com taxa adicional de 50 MT', async () => {
    const mpesaBefore = await getAcc(mpesaId);
    const bciBefore = await getAcc(bciId);

    const { error } = await client.rpc('create_transfer', {
      p_from_account_id: mpesaId,
      p_to_account_id: bciId,
      p_amount: 2000,
      p_fee_amount: 50,
      p_fee_mode: 'additional',
    });
    expect(error).toBeNull();

    const mpesaAfter = await getAcc(mpesaId);
    const bciAfter = await getAcc(bciId);
    expect(mpesaBefore.real - mpesaAfter.real).toBe(2050);
    expect(bciAfter.real - bciBefore.real).toBe(2000);
    expect(mpesaAfter.fees - mpesaBefore.fees).toBe(50);
  });

  it('12. Transferir 2.000 MT com taxa de 50 MT descontada do valor', async () => {
    const mpesaBefore = await getAcc(mpesaId);
    const bciBefore = await getAcc(bciId);

    const { error } = await client.rpc('create_transfer', {
      p_from_account_id: mpesaId,
      p_to_account_id: bciId,
      p_amount: 2000,
      p_fee_amount: 50,
      p_fee_mode: 'deducted',
    });
    expect(error).toBeNull();

    const mpesaAfter = await getAcc(mpesaId);
    const bciAfter = await getAcc(bciId);
    expect(mpesaBefore.real - mpesaAfter.real).toBe(2000);
    expect(bciAfter.real - bciBefore.real).toBe(1950);
    expect(mpesaAfter.fees - mpesaBefore.fees).toBe(50);
  });

  it('13. Transferência sem taxa actualiza origem e destino pelo mesmo valor', async () => {
    const bciBefore = await getAcc(bciId);
    const mpesaBefore = await getAcc(mpesaId);

    const { error } = await client.rpc('create_transfer', {
      p_from_account_id: bciId,
      p_to_account_id: mpesaId,
      p_amount: 1000,
      p_fee_amount: 0,
      p_fee_mode: 'additional',
    });
    expect(error).toBeNull();

    const bciAfter = await getAcc(bciId);
    const mpesaAfter = await getAcc(mpesaId);
    expect(bciBefore.real - bciAfter.real).toBe(1000);
    expect(mpesaAfter.real - mpesaBefore.real).toBe(1000);
  });

  it('14. Testar taxas automáticas fixas e percentuais', () => {
    const mpesaAcc = { id: 'mpesa', account_type: 'mobile_wallet' } as AccountBalance;
    const bciAcc = { id: 'bci', account_type: 'bank' } as AccountBalance;

    const fixedRule = {
      id: 'r1',
      is_active: true,
      from_account_id: 'mpesa',
      to_account_id: 'bci',
      from_account_type: null,
      to_account_type: null,
      min_amount: 0,
      max_amount: 5000,
      fee_type: 'fixed',
      fixed_fee: 50,
      percentage_fee: 0,
      default_fee_mode: 'additional',
    } as TransferFeeRule;

    const pctRule = {
      ...fixedRule,
      id: 'r2',
      min_amount: 5001,
      max_amount: null,
      fee_type: 'percentage',
      fixed_fee: 0,
      percentage_fee: 1.5,
      default_fee_mode: 'deducted',
    } as TransferFeeRule;

    const res1 = matchTransferFeeRule([fixedRule, pctRule], mpesaAcc, bciAcc, 2000);
    expect(res1.calculatedFee).toBe(50);
    expect(res1.feeMode).toBe('additional');

    const res2 = matchTransferFeeRule([fixedRule, pctRule], mpesaAcc, bciAcc, 10000);
    expect(res2.calculatedFee).toBe(150);
    expect(res2.feeMode).toBe('deducted');
  });

  it('15. Testar introdução manual de taxa personalizada', async () => {
    const bciBefore = await getAcc(bciId);
    const { data, error } = await client.rpc('create_transfer', {
      p_from_account_id: bciId,
      p_to_account_id: mpesaId,
      p_amount: 500,
      p_fee_amount: 17.5,
      p_fee_mode: 'additional',
      p_fee_rule_id: null,
      p_description: 'Taxa manual personalizada',
    });
    expect(error).toBeNull();
    expect(Number(data.transfer.fee_amount)).toBe(17.5);
    expect(Number(data.fee_transaction.amount)).toBe(17.5);

    const bciAfter = await getAcc(bciId);
    expect(bciBefore.real - bciAfter.real).toBe(517.5);
  });

  it('16. Confirmar que as taxas aparecem nas despesas financeiras', async () => {
    const { data: feeTxs } = await client
      .from('transactions')
      .select('*, transaction_categories(name)')
      .eq('is_transfer_fee', true);
    expect(feeTxs!.length).toBeGreaterThanOrEqual(3);
    for (const tx of feeTxs!) {
      expect(tx.type).toBe('expense');
      expect((tx.transaction_categories as { name: string }).name).toBe('Taxas financeiras');
    }
  });

  it('17. Nenhuma transferência é duplicada como rendimento ou despesa comum', async () => {
    const { data: nonFeeTxs } = await client
      .from('transactions')
      .select('*')
      .not('transfer_id', 'is', null)
      .eq('is_transfer_fee', false);
    expect(nonFeeTxs).toEqual([]);
  });

  it('18. Transferência com saldo insuficiente permite continuar e deixa saldo negativo', async () => {
    const cashBefore = await getAcc(cashId);
    expect(cashBefore.real).toBe(0);

    const { error } = await client.rpc('create_transfer', {
      p_from_account_id: cashId,
      p_to_account_id: mpesaId,
      p_amount: 400,
      p_fee_amount: 0,
      p_fee_mode: 'additional',
    });
    expect(error).toBeNull();

    const cashAfter = await getAcc(cashId);
    expect(cashAfter.real).toBe(-400);
    expect(cashAfter.available).toBe(-400);
  });

  // =========================================================================
  // TESTES DE INTEGRAÇÃO POUPANÇA + DÍZIMO + TAXAS (19 a 22)
  // =========================================================================

  it('19 & 20. Transferir de carteira com reservas de poupança e dízimo actualiza ambas', async () => {
    // Registar entrada de 10.000 MT no Dinheiro físico (com 1.000 MT de dízimo)
    await client.rpc('create_income_transaction', {
      p_account_id: cashId,
      p_category_id: null,
      p_amount: 10000,
      p_description: 'Entrada com dízimo',
      p_apply_tithe: true,
    });
    // Reservar 3.000 MT em secondGoalId no Dinheiro físico
    await client.rpc('record_savings_allocation', {
      p_goal_id: secondGoalId,
      p_account_id: cashId,
      p_allocation_type: 'deposit',
      p_amount: 3000,
    });

    const cashBefore = await getAcc(cashId);
    const bciBefore = await getAcc(bciId);

    // Transferir 5.000 MT do Dinheiro físico -> BCI levando 1.000 MT dízimo + 2.000 MT poupança
    const { error } = await client.rpc('create_transfer', {
      p_from_account_id: cashId,
      p_to_account_id: bciId,
      p_amount: 5000,
      p_fee_amount: 0,
      p_fee_mode: 'additional',
      p_tithe_reserve_transferred: 1000,
      p_savings_moves: [{ goal_id: secondGoalId, amount: 2000 }],
    });
    expect(error).toBeNull();

    const cashAfter = await getAcc(cashId);
    const bciAfter = await getAcc(bciId);
    expect(cashBefore.tithe - cashAfter.tithe).toBe(1000);
    expect(bciAfter.tithe - bciBefore.tithe).toBe(1000);
    expect(cashBefore.savings - cashAfter.savings).toBe(2000);
    expect(bciAfter.savings - bciBefore.savings).toBe(2000);
  });

  it('21. Taxas não provocam dupla utilização de dinheiro reservado', async () => {
    // No Dinheiro físico restam 1.000 MT reservados em secondGoalId.
    // Tentar transferir 1.000 MT movendo 1.000 MT de secondGoalId E pagando taxa de 50 MT do MESMO secondGoalId deve FALHAR!
    const { error: doubleUseErr } = await client.rpc('create_transfer', {
      p_from_account_id: cashId,
      p_to_account_id: bciId,
      p_amount: 1000,
      p_fee_amount: 50,
      p_fee_mode: 'additional',
      p_savings_moves: [{ goal_id: secondGoalId, amount: 1000 }],
      p_fee_reserve_source: 'savings',
      p_fee_savings_goal_id: secondGoalId,
    });
    expect(doubleUseErr).not.toBeNull();

    // Transferir 950 MT movendo 950 MT e pagando 50 MT de taxa da reserva (950 + 50 = 1.000 MT) DEVE funcionar!
    const goalBefore = await getGoal(secondGoalId);
    const { error: validErr } = await client.rpc('create_transfer', {
      p_from_account_id: cashId,
      p_to_account_id: bciId,
      p_amount: 950,
      p_fee_amount: 50,
      p_fee_mode: 'additional',
      p_savings_moves: [{ goal_id: secondGoalId, amount: 950 }],
      p_fee_reserve_source: 'savings',
      p_fee_savings_goal_id: secondGoalId,
    });
    expect(validErr).toBeNull();

    const goalAfter = await getGoal(secondGoalId);
    expect(goalBefore.accumulated - goalAfter.accumulated).toBe(50);
  });

  it('22. Consistência final: Saldo disponível = Saldo real - Dízimo - Poupanças em todas as carteiras', async () => {
    const { data: allAccs, error } = await client.from('v_account_balances').select('*');
    expect(error).toBeNull();
    for (const a of allAccs!) {
      const real = Number(a.real_balance);
      const tithe = Number(a.tithe_reserved);
      const sav = Number(a.savings_reserved);
      const avail = Number(a.available_balance);
      expect(Math.round((real - tithe - sav) * 100)).toBe(Math.round(avail * 100));
    }
  });
});
