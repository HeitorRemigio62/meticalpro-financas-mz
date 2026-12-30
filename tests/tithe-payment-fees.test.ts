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

describe('Taxas no Pagamento de Dízimo — Contabilidade e Reversão Atómica', () => {
  const client = makeClient();
  const runId = Date.now();
  const email = `teste.dizimo.taxa.${runId}@financas.mz`;
  const password = 'PasswordSegura2027!';

  let bciId = '';
  let salaryCatId = '';
  let secondPaymentId = '';
  let firstFeeTxId = '';

  beforeAll(async () => {
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: { data: { full_name: 'QA Taxa Dízimo' } },
    });
    expect(error).toBeNull();
    expect(data.user).toBeTruthy();

    await client.rpc('initialize_user_defaults');

    const { data: accounts } = await client.from('v_account_balances').select('*');
    bciId = accounts!.find((a) => a.name === 'BCI')!.id;

    const { data: cats } = await client.from('transaction_categories').select('*');
    salaryCatId = cats!.find((c) => c.type === 'income' && c.name === 'Salário')!.id;

    // Registar entrada de 10.000 MT no BCI com 10% dízimo (1.000 MT reservado)
    const { error: incErr } = await client.rpc('create_income_transaction', {
      p_account_id: bciId,
      p_category_id: salaryCatId,
      p_amount: 10000,
      p_description: 'Salário base para teste de taxa de dízimo',
      p_transaction_date: '2026-12-30',
      p_notes: '',
      p_apply_tithe: true,
    });
    expect(incErr).toBeNull();
  });

  it('1. Pagamento parcial de dízimo com taxa adicional: abate dízimo exacto, debita taxa e regista em Taxas financeiras', async () => {
    const { data, error } = await client.rpc('create_tithe_payment', {
      p_account_id: bciId,
      p_amount: 400,
      p_payment_date: '2026-12-30',
      p_notes: 'Entrega parcial M-Pesa',
      p_reserve_account_id: bciId,
      p_fee_amount: 25,
      p_fee_mode: 'additional',
    });

    expect(error).toBeNull();
    expect(data.ok).toBe(true);
    expect(Number(data.payment.amount)).toBe(400);
    expect(Number(data.payment.fee_amount)).toBe(25);
    expect(data.payment.fee_mode).toBe('additional');
    expect(data.fee_transaction).toBeTruthy();
    expect(data.fee_transaction.is_transfer_fee).toBe(true);
    firstFeeTxId = data.fee_transaction.id;

    const { data: acc } = await client
      .from('v_account_balances')
      .select('*')
      .eq('id', bciId)
      .single();

    expect(Number(acc!.real_balance)).toBe(9575); // 10000 - 400 - 25
    expect(Number(acc!.tithe_reserved)).toBe(600); // 1000 - 400
    expect(Number(acc!.available_balance)).toBe(8975); // 9575 - 600
    expect(Number(acc!.total_transfer_fees)).toBe(25);
  });

  it('2. Impede apagar isoladamente a transacção da taxa de pagamento de dízimo', async () => {
    const { error } = await client.rpc('delete_transaction_safe', {
      p_transaction_id: firstFeeTxId,
      p_reconcile_tithe: false,
    });
    expect(error).toBeTruthy();
    expect(error!.message).toContain('pagamento de dízimo');
  });

  it('3. Pagamento com taxa descontada do valor: abate apenas o líquido no dízimo e debita o total indicado', async () => {
    const { data, error } = await client.rpc('create_tithe_payment', {
      p_account_id: bciId,
      p_amount: 600,
      p_payment_date: '2026-12-30',
      p_notes: 'Taxa descontada',
      p_reserve_account_id: bciId,
      p_fee_amount: 30,
      p_fee_mode: 'deducted',
    });

    expect(error).toBeNull();
    expect(Number(data.payment.amount)).toBe(570); // 600 - 30
    expect(Number(data.payment.fee_amount)).toBe(30);
    secondPaymentId = data.payment.id;

    const { data: acc } = await client
      .from('v_account_balances')
      .select('*')
      .eq('id', bciId)
      .single();

    expect(Number(acc!.real_balance)).toBe(8975); // 9575 - 570 - 30
    expect(Number(acc!.tithe_reserved)).toBe(30); // 600 - 570
    expect(Number(acc!.total_transfer_fees)).toBe(55); // 25 + 30
  });

  it('4. Reverter pagamento de dízimo apaga atomicamente o pagamento e a respectiva taxa financeira', async () => {
    const { error } = await client.rpc('delete_tithe_payment', {
      p_payment_id: secondPaymentId,
    });
    expect(error).toBeNull();

    const { data: acc } = await client
      .from('v_account_balances')
      .select('*')
      .eq('id', bciId)
      .single();

    expect(Number(acc!.real_balance)).toBe(9575);
    expect(Number(acc!.tithe_reserved)).toBe(600);
    expect(Number(acc!.total_transfer_fees)).toBe(25);
  });
});
