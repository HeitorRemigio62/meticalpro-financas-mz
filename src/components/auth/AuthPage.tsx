import React, { useState } from 'react';
import {
  Lock,
  Mail,
  Phone,
  User,
  ShieldCheck,
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Info,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { extractMzNationalDigits, formatMzNationalDisplay, normalizeMzPhone } from '../../lib/phone';

type AuthMode = 'login' | 'register' | 'reset';
type LoginChannel = 'email' | 'phone';
type ResetChannel = 'email' | 'phone';

export const AuthPage: React.FC = () => {
  const {
    authCapabilities,
    signIn,
    signInWithPhone,
    signUp,
    verifyPhoneOtp,
    sendPhoneRecoveryOtp,
    signInWithGoogle,
    resetPassword,
    updatePassword,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');
  const [loginChannel, setLoginChannel] = useState<LoginChannel>('email');
  const [resetChannel, setResetChannel] = useState<ResetChannel>('email');

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Fluxo OTP SMS real (apenas quando o fornecedor SMS está activo no Supabase Auth)
  const [otpPendingPhone, setOtpPendingPhone] = useState<string | null>(null);
  const [otpContext, setOtpContext] = useState<'register' | 'recovery' | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [recoveryVerified, setRecoveryVerified] = useState(false);
  const [newRecoveryPassword, setNewRecoveryPassword] = useState('');
  const [confirmRecoveryPassword, setConfirmRecoveryPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const resetMessages = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handlePhoneInputChange = (val: string) => {
    setPhoneDigits(extractMzNationalDigits(val));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);

    try {
      // Passo 1: Se estamos à espera de verificação SMS real
      if (otpPendingPhone && otpContext === 'register') {
        const res = await verifyPhoneOtp(otpPendingPhone, otpCode, 'phone_change');
        if (res.error) {
          setErrorMsg(res.error);
        } else {
          setOtpPendingPhone(null);
          setOtpContext(null);
          setSuccessMsg('Telemóvel verificado por SMS! A abrir o seu painel...');
        }
        return;
      }

      if (otpPendingPhone && otpContext === 'recovery' && !recoveryVerified) {
        const res = await verifyPhoneOtp(otpPendingPhone, otpCode, 'sms');
        if (res.error) {
          setErrorMsg(res.error);
        } else {
          setRecoveryVerified(true);
          setSuccessMsg('Código SMS confirmado! Defina a sua nova palavra-passe abaixo.');
        }
        return;
      }

      if (recoveryVerified) {
        if (newRecoveryPassword.length < 6) {
          setErrorMsg('A nova palavra-passe deve ter pelo menos 6 caracteres.');
          return;
        }
        if (newRecoveryPassword !== confirmRecoveryPassword) {
          setErrorMsg('As palavras-passe não coincidem.');
          return;
        }
        const res = await updatePassword(newRecoveryPassword);
        if (res.error) {
          setErrorMsg(res.error);
        } else {
          setRecoveryVerified(false);
          setOtpPendingPhone(null);
          setOtpContext(null);
          setMode('login');
          setSuccessMsg('Palavra-passe actualizada com sucesso! Sessão iniciada.');
        }
        return;
      }

      // Passo 2: Fluxos principais (Entrar / Criar conta / Recuperar)
      if (mode === 'login') {
        if (loginChannel === 'email') {
          const res = await signIn(email, password);
          if (res.error) setErrorMsg(res.error);
        } else {
          const res = await signInWithPhone(phoneDigits, password);
          if (res.error) setErrorMsg(res.error);
        }
      } else if (mode === 'register') {
        if (!fullName.trim()) {
          setErrorMsg('Indique o seu nome completo.');
          return;
        }
        const norm = normalizeMzPhone(phoneDigits);
        if (!norm.valid) {
          setErrorMsg(norm.error || 'Número de telemóvel (+258) inválido.');
          return;
        }
        if (password.length < 6) {
          setErrorMsg('A palavra-passe deve ter pelo menos 6 caracteres.');
          return;
        }
        if (password !== confirmPassword) {
          setErrorMsg('As palavras-passe não coincidem.');
          return;
        }

        const res = await signUp({
          fullName,
          email,
          phone: phoneDigits,
          password,
        });
        if (res.error) {
          setErrorMsg(res.error);
        } else if (res.requiresPhoneOtp && res.normalizedPhone) {
          setOtpPendingPhone(res.normalizedPhone);
          setOtpContext('register');
          setSuccessMsg(
            `Enviámos um código de verificação SMS para +258 ${formatMzNationalDisplay(
              phoneDigits
            )}. Introduza-o abaixo para confirmar o telemóvel.`
          );
        } else if (res.requiresConfirmation) {
          setSuccessMsg('Conta criada! Verifique o seu e-mail para confirmar e iniciar sessão.');
        } else {
          setSuccessMsg('Conta criada com sucesso! A preparar as suas carteiras...');
        }
      } else {
        // Modo Recuperação de palavra-passe
        if (resetChannel === 'email') {
          const res = await resetPassword(email);
          if (res.error) {
            setErrorMsg(res.error);
          } else {
            setSuccessMsg(
              'Enviámos instruções seguras de recuperação de palavra-passe para o seu e-mail.'
            );
          }
        } else {
          const res = await sendPhoneRecoveryOtp(phoneDigits);
          if (res.error) {
            setErrorMsg(res.error);
          } else if (res.normalizedPhone) {
            setOtpPendingPhone(res.normalizedPhone);
            setOtpContext('recovery');
            setSuccessMsg(
              `Código SMS enviado para +258 ${formatMzNationalDisplay(
                phoneDigits
              )}. Introduza o código recebido.`
            );
          }
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    resetMessages();
    const res = await signInWithGoogle();
    if (res.error) setErrorMsg(res.error);
  };

  const renderMzPhoneField = (inputId: string) => (
    <div>
      <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
        Número de telemóvel (Moçambique) *
      </label>
      <div className="flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus-within:ring-2 focus-within:ring-[#0f2544] overflow-hidden">
        <span
          data-testid="mz-prefix"
          className="inline-flex items-center gap-1.5 px-3 py-2.5 bg-slate-100 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 text-sm font-bold text-[#0f2544] dark:text-sky-300 select-none shrink-0"
        >
          <Phone className="w-3.5 h-3.5" />
          +258
        </span>
        <input
          id={inputId}
          type="tel"
          inputMode="numeric"
          required
          value={formatMzNationalDisplay(phoneDigits)}
          onChange={(e) => handlePhoneInputChange(e.target.value)}
          placeholder="84 123 4567"
          maxLength={11}
          aria-label="Número de telemóvel nacional"
          className="flex-1 min-w-0 px-3 py-2.5 bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none tabular-nums"
        />
      </div>
      <p className="text-[11px] text-slate-400 mt-1">
        Introduza apenas os 9 dígitos nacionais (ex.: 84 123 4567). O indicativo +258 é automático.
      </p>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col lg:flex-row">
      {/* Painel lateral institucional */}
      <div className="lg:w-5/12 bg-[#0f2544] text-white p-8 lg:p-14 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3 mb-10">
            <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center font-bold text-lg tracking-tight">
              M
            </div>
            <div>
              <span className="font-bold text-xl tracking-tight block leading-none">MeticalPro</span>
              <span className="text-xs text-slate-300">Gestão Financeira Pessoal</span>
            </div>
          </div>

          <h1 className="text-2xl lg:text-3xl font-bold leading-tight mb-4">
            Controlo claro, exacto e seguro de cada Metical.
          </h1>
          <p className="text-slate-300 text-sm lg:text-base leading-relaxed mb-8">
            Aceda com o seu e-mail ou telemóvel moçambicano (+258) e acompanhe as suas contas
            bancárias, carteiras móveis (M-Pesa, e-Mola), dízimo, poupanças e despesas mensais.
          </p>

          <div className="space-y-3 text-sm text-slate-200">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <span>Acesso unificado na mesma conta por e-mail ou telemóvel (+258).</span>
            </div>
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <span>Dados totalmente isolados por utilizador com Row Level Security em PostgreSQL.</span>
            </div>
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <span>Troque de conta com segurança no mesmo dispositivo através de Terminar sessão.</span>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-400 mt-10">
          Moeda principal: Metical Moçambicano (MT) • Indicativo exclusivo: +258
        </p>
      </div>

      {/* Formulário de autenticação */}
      <div className="flex-1 flex items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 sm:p-8">
          <div className="mb-5">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {otpPendingPhone && !recoveryVerified
                ? 'Verificação por código SMS'
                : recoveryVerified
                ? 'Definir nova palavra-passe'
                : mode === 'login'
                ? 'Iniciar sessão'
                : mode === 'register'
                ? 'Criar nova conta'
                : 'Recuperar palavra-passe'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              {mode === 'login' &&
                !otpPendingPhone &&
                'Escolha entrar com e-mail ou número de telemóvel (+258).'}
              {mode === 'register' &&
                !otpPendingPhone &&
                'Associe o seu e-mail e telemóvel (+258) à mesma conta segura.'}
              {mode === 'reset' &&
                !otpPendingPhone &&
                !recoveryVerified &&
                'Recupere a sua palavra-passe por e-mail ou código SMS.'}
            </p>
          </div>

          {/* Alternador E-mail vs Telemóvel no Login e na Recuperação */}
          {mode === 'login' && !otpPendingPhone && (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 mb-5">
              <button
                id="login-channel-email"
                type="button"
                onClick={() => {
                  setLoginChannel('email');
                  resetMessages();
                }}
                className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  loginChannel === 'email'
                    ? 'bg-[#0f2544] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                Entrar com e-mail
              </button>
              <button
                id="login-channel-phone"
                type="button"
                onClick={() => {
                  setLoginChannel('phone');
                  resetMessages();
                }}
                className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  loginChannel === 'phone'
                    ? 'bg-[#0f2544] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Phone className="w-3.5 h-3.5" />
                Entrar com telemóvel
              </button>
            </div>
          )}

          {mode === 'reset' && !otpPendingPhone && !recoveryVerified && (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 mb-5">
              <button
                id="reset-channel-email"
                type="button"
                onClick={() => {
                  setResetChannel('email');
                  resetMessages();
                }}
                className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  resetChannel === 'email'
                    ? 'bg-[#0f2544] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                Por e-mail
              </button>
              <button
                id="reset-channel-phone"
                type="button"
                onClick={() => {
                  setResetChannel('phone');
                  resetMessages();
                }}
                className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  resetChannel === 'phone'
                    ? 'bg-[#0f2544] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Phone className="w-3.5 h-3.5" />
                Por telemóvel (+258)
              </button>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="mb-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-3 text-sm text-red-700 dark:text-red-300"
            >
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="mb-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
              {successMsg}
            </div>
          )}

          {/* Aviso honesto caso SMS ainda não esteja configurado no Supabase Auth */}
          {mode === 'reset' &&
            resetChannel === 'phone' &&
            authCapabilities.loaded &&
            !authCapabilities.phoneEnabled && (
              <div className="mb-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>
                  A recuperação por código SMS depende de um fornecedor SMS externo (Twilio) activo
                  no Supabase Auth. Enquanto não estiver configurado, utilize a recuperação por{' '}
                  <button
                    type="button"
                    onClick={() => setResetChannel('email')}
                    className="font-bold underline cursor-pointer"
                  >
                    e-mail
                  </button>
                  .
                </span>
              </div>
            )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Ecrã OTP SMS real */}
            {otpPendingPhone && !recoveryVerified ? (
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                  Código SMS enviado para {otpPendingPhone} *
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-otp-code"
                    type="text"
                    inputMode="numeric"
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tracking-widest font-bold"
                  />
                </div>
              </div>
            ) : recoveryVerified ? (
              <>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                    Nova palavra-passe *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newRecoveryPassword}
                    onChange={(e) => setNewRecoveryPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                    Confirmar nova palavra-passe *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmRecoveryPassword}
                    onChange={(e) => setConfirmRecoveryPassword(e.target.value)}
                    placeholder="Repita a nova palavra-passe"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </>
            ) : (
              <>
                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                      Nome completo *
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="auth-fullname"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Ex.: António Sitoe"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0f2544]"
                      />
                    </div>
                  </div>
                )}

                {/* Campo E-mail (no Login se canal=email, no Registo sempre, ou na Recuperação se canal=email) */}
                {((mode === 'login' && loginChannel === 'email') ||
                  mode === 'register' ||
                  (mode === 'reset' && resetChannel === 'email')) && (
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                      E-mail *
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="auth-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="nome@exemplo.co.mz"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0f2544]"
                      />
                    </div>
                  </div>
                )}

                {/* Campo Telemóvel +258 (no Login se canal=phone, no Registo sempre, ou na Recuperação se canal=phone) */}
                {((mode === 'login' && loginChannel === 'phone') ||
                  mode === 'register' ||
                  (mode === 'reset' && resetChannel === 'phone')) &&
                  renderMzPhoneField('auth-phone')}

                {/* Palavra-passe e Confirmação */}
                {mode !== 'reset' && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                        Palavra-passe *
                      </label>
                      {mode === 'login' && (
                        <button
                          type="button"
                          onClick={() => {
                            setMode('reset');
                            setResetChannel(loginChannel);
                            resetMessages();
                          }}
                          className="text-xs font-medium text-[#0f2544] dark:text-sky-400 hover:underline cursor-pointer"
                        >
                          Esqueceu-se?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Mínimo 6 caracteres"
                        className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0f2544]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        aria-label="Mostrar ou ocultar palavra-passe"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                      Confirmar palavra-passe *
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="auth-password-confirm"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repita a palavra-passe"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0f2544]"
                      />
                    </div>
                  </div>
                )}
              </>
            )}

            <button
              id="auth-submit"
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-[#0f2544] hover:bg-[#16335c] text-white font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-60 cursor-pointer"
            >
              {submitting
                ? 'A processar...'
                : otpPendingPhone && !recoveryVerified
                ? 'Confirmar código SMS'
                : recoveryVerified
                ? 'Guardar nova palavra-passe'
                : mode === 'login'
                ? 'Entrar'
                : mode === 'register'
                ? 'Criar conta'
                : resetChannel === 'email'
                ? 'Enviar link de recuperação'
                : 'Enviar código SMS'}
              {!submitting && <ArrowRight className="w-4 h-4" />}
            </button>

            {otpPendingPhone && (
              <button
                type="button"
                onClick={() => {
                  setOtpPendingPhone(null);
                  setOtpContext(null);
                  setOtpCode('');
                  setRecoveryVerified(false);
                  resetMessages();
                }}
                className="w-full text-xs text-slate-500 hover:underline text-center cursor-pointer"
              >
                Voltar
              </button>
            )}
          </form>

          {mode !== 'reset' && !otpPendingPhone && (
            <>
              <div className="relative my-5">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200 dark:border-slate-800" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white dark:bg-slate-900 px-3 text-slate-400">ou</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGoogle}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium text-sm flex items-center justify-center gap-2.5 transition cursor-pointer"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                  />
                </svg>
                Continuar com conta Google
              </button>
            </>
          )}

          {!otpPendingPhone && (
            <div className="mt-6 text-center text-sm text-slate-600 dark:text-slate-400">
              {mode === 'login' ? (
                <>
                  Ainda não tem conta?{' '}
                  <button
                    id="auth-switch-register"
                    type="button"
                    onClick={() => {
                      setMode('register');
                      resetMessages();
                    }}
                    className="font-semibold text-[#0f2544] dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Criar conta gratuita
                  </button>
                </>
              ) : (
                <>
                  Já tem conta?{' '}
                  <button
                    id="auth-switch-login"
                    type="button"
                    onClick={() => {
                      setMode('login');
                      resetMessages();
                    }}
                    className="font-semibold text-[#0f2544] dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Iniciar sessão
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
