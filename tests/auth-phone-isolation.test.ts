import { describe, it, expect, beforeAll } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  extractMzNationalDigits,
  formatMzNationalDisplay,
  formatMzPhoneFull,
  normalizeMzPhone,
} from '../src/lib/phone';

const rawUrl = process.env.VITE_SUPABASE_URL || '';
const SUPABASE_URL = rawUrl.startsWith('http') ? rawUrl : 'http://127.0.0.1:54321';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';

function makeClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

describe('Secção 9 — Testes Obrigatórios: Autenticação (+258 / E-mail), Troca de Conta e Isolamento', () => {
  const runSuffix = String(Date.now()).slice(-7); // 7 dígitos únicos
  const phone1National = `84${runSuffix}`;
  const phone1E164 = `+258${phone1National}`;
  const email1 = `conta1.${runSuffix}@financas.mz`;

  const phone2National = `85${runSuffix}`;
  const phone2E164 = `+258${phone2National}`;
  const email2 = `conta2.${runSuffix}@financas.mz`;

  const password = 'PasswordSegura2027!';

  let user1Id = '';
  let user2Id = '';
  let user1BciId = '';
  let user1TxId = '';

  const isCloud = !SUPABASE_URL.includes('127.0.0.1') && !SUPABASE_URL.includes('localhost');

  beforeAll(async () => {
    const client = makeClient();
    const { data: avail, error } = await client.rpc('is_mz_phone_available', {
      p_phone: phone1E164,
    });
    expect(error).toBeNull();
    expect(avail).toBe(true);
  });

  it('3, 4 & 7a. Normalização exclusiva +258 sem selector internacional e validação de números inválidos/incompletos', () => {
    // 3. Prefixo +258 automático
    const ok1 = normalizeMzPhone('84 123 4567');
    expect(ok1.valid).toBe(true);
    expect(ok1.e164).toBe('+258841234567');
    expect(formatMzNationalDisplay('841234567')).toBe('84 123 4567');
    expect(formatMzPhoneFull('+258841234567')).toBe('+258 84 123 4567');
    expect(extractMzNationalDigits('+258841234567')).toBe('841234567');

    // 4 & 7a. Rejeitar incompletos, operadoras inválidas e outros códigos de país
    expect(normalizeMzPhone('84 123').valid).toBe(false);
    expect(normalizeMzPhone('81 123 4567').valid).toBe(false);
    expect(normalizeMzPhone('+27821234567').valid).toBe(false);
    expect(normalizeMzPhone('+351912345678').valid).toBe(false);
    expect(normalizeMzPhone('0027821234567').valid).toBe(false);
  });

  it('5 & 7b. Registar Conta 1 com e-mail e telemóvel (+258) na mesma conta e impedir duplicação do número', async () => {
    const c1 = makeClient();
    const { data: signUpRes, error: signUpErr } = await c1.auth.signUp({
      email: email1,
      password,
      options: {
        data: {
          full_name: 'Utilizador Conta Um',
          phone: phone1E164,
        },
      },
    });
    expect(signUpErr).toBeNull();
    expect(signUpRes.user?.id).toBeTruthy();
    user1Id = signUpRes.user!.id;

    await c1.rpc('ensure_user_initialized');
    const { data: prof } = await c1
      .from('profiles')
      .select('id, email, phone, full_name, phone_verified')
      .eq('id', user1Id)
      .single();

    expect(prof?.email).toBe(email1);
    expect(prof?.phone).toBe(phone1E164);

    // Impedir duplicação: is_mz_phone_available deve retornar false para outra conta
    const anonClient = makeClient();
    const { data: avail } = await anonClient.rpc('is_mz_phone_available', {
      p_phone: phone1E164,
    });
    expect(avail).toBe(false);

    // Tentar criar conta separada com o mesmo número +258 deve ser rejeitado pela constraint UNIQUE
    const { error: dupSignUpErr } = await anonClient.auth.signUp({
      email: `dup.${runSuffix}@financas.mz`,
      password,
      options: {
        data: {
          full_name: 'Duplicado',
          phone: phone1E164,
        },
      },
    });
    expect(dupSignUpErr).not.toBeNull();
  });

  it('1, 2 & 6. Entrar com e-mail e entrar com telemóvel (+258) dão acesso à MESMA conta', async () => {
    // 1. Login por e-mail e palavra-passe
    const cEmail = makeClient();
    const { data: emailLogin, error: emailErr } = await cEmail.auth.signInWithPassword({
      email: email1,
      password,
    });
    expect(emailErr).toBeNull();
    expect(emailLogin.user?.id).toBe(user1Id);

    // Criar movimentação financeira na Conta 1 para testar persistência e isolamento adiante
    const { data: accs } = await cEmail.from('financial_accounts').select('id, name');
    user1BciId = accs?.find((a) => a.name === 'BCI')?.id ?? '';
    expect(user1BciId).toBeTruthy();

    const { data: incRes, error: incErr } = await cEmail.rpc('create_income_transaction', {
      p_account_id: user1BciId,
      p_category_id: null,
      p_amount: 15000,
      p_description: 'Salário Conta 1',
      p_transaction_date: '2026-12-20',
      p_notes: 'Isolamento teste',
      p_apply_tithe: false,
    });
    expect(incErr).toBeNull();
    user1TxId = incRes.transaction.id;

    // 2 & 6. Login por telemóvel (+258) e palavra-passe através da Edge Function phone-login (em produção Supabase Cloud)
    if (isCloud) {
      const cPhone = makeClient();
      const { data: fnData, error: fnErr } = await cPhone.functions.invoke('phone-login', {
        body: { phone: phone1E164, password },
      });
      expect(fnErr).toBeNull();
      expect(fnData?.session?.access_token).toBeTruthy();

      const { data: sessData, error: sessErr } = await cPhone.auth.setSession({
        access_token: fnData.session.access_token,
        refresh_token: fnData.session.refresh_token,
      });
      expect(sessErr).toBeNull();
      expect(sessData.user?.id).toBe(user1Id); // EXACTAMENTE A MESMA CONTA!

      // Palavra-passe errada por telemóvel deve devolver erro 401 sem enumerar contas
      const { data: badData, error: badErr } = await cPhone.functions.invoke('phone-login', {
        body: { phone: phone1E164, password: 'ErradaPassword123' },
      });
      expect(badErr || badData?.error).toBeTruthy();
    }
  });

  it('8 & 9. Verificar estado real do fornecedor SMS/OTP no Supabase Auth (sem simular SMS)', async () => {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: SUPABASE_ANON_KEY },
    });
    expect(res.ok).toBe(true);
    const settings = (await res.json()) as {
      external?: { email?: boolean; phone?: boolean };
      sms_provider?: string;
    };
    expect(settings.external?.email).toBe(true);
    expect(typeof settings.external?.phone).toBe('boolean');

    // Se SMS/Phone não estiver activo, garantir que signInWithOtp por telefone falha honestamente no servidor
    if (!settings.external?.phone) {
      const c = makeClient();
      const { error } = await c.auth.signInWithOtp({
        phone: phone1E164,
        options: { shouldCreateUser: false },
      });
      expect(error).not.toBeNull();
    }
  });

  it('10, 11, 12, 13, 14 & 15. Terminar sessão, entrar na Conta 2 no mesmo dispositivo, validar isolamento total e regresso intacto à Conta 1', async () => {
    // Usar um cliente com armazenamento em memória simulando o mesmo dispositivo
    const memStorage = new Map<string, string>();
    const deviceClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: false,
        storage: {
          getItem: (k) => memStorage.get(k) ?? null,
          setItem: (k, v) => {
            memStorage.set(k, v);
          },
          removeItem: (k) => {
            memStorage.delete(k);
          },
        },
      },
    });

    // Entrar na Conta 1 neste dispositivo
    await deviceClient.auth.signInWithPassword({ email: email1, password });
    const { data: u1Before } = await deviceClient.from('transactions').select('id, amount');
    expect(u1Before?.length).toBe(1);
    expect(Number(u1Before?.[0].amount)).toBe(15000);

    // 10. Terminar sessão
    await deviceClient.auth.signOut();
    const { data: afterOut } = await deviceClient.auth.getSession();
    expect(afterOut.session).toBeNull();

    // 11. Registar / entrar com a Conta 2 no mesmo dispositivo
    const { data: s2, error: e2 } = await deviceClient.auth.signUp({
      email: email2,
      password,
      options: {
        data: {
          full_name: 'Utilizador Conta Dois',
          phone: phone2E164,
        },
      },
    });
    expect(e2).toBeNull();
    user2Id = s2.user!.id;
    expect(user2Id).not.toBe(user1Id);

    await deviceClient.rpc('ensure_user_initialized');

    // 12 & 15. Conta 2 não pode ver nem alterar nenhum dado financeiro da Conta 1
    const { data: u2Txs } = await deviceClient.from('transactions').select('id');
    expect(u2Txs?.length).toBe(0);

    const { data: hijackTry } = await deviceClient
      .from('transactions')
      .select('*')
      .eq('id', user1TxId);
    expect(hijackTry?.length).toBe(0);

    const { data: u2Bci } = await deviceClient
      .from('v_account_balances')
      .select('real_balance')
      .eq('name', 'BCI')
      .single();
    expect(Number(u2Bci?.real_balance)).toBe(0);

    // Terminar sessão da Conta 2 e voltar à Conta 1 (13 & 14)
    await deviceClient.auth.signOut();
    const { error: reloginErr } = await deviceClient.auth.signInWithPassword({
      email: email1,
      password,
    });
    expect(reloginErr).toBeNull();

    const { data: u1After } = await deviceClient.from('transactions').select('id, amount');
    expect(u1After?.length).toBe(1);
    expect(Number(u1After?.[0].amount)).toBe(15000);

    const { data: u1BciAfter } = await deviceClient
      .from('v_account_balances')
      .select('real_balance')
      .eq('name', 'BCI')
      .single();
    expect(Number(u1BciAfter?.real_balance)).toBe(15000);
  }, 20000);
});
