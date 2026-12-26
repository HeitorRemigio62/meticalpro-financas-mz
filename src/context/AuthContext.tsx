import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { normalizeMzPhone } from '../lib/phone';
import type { Profile } from '../types/finance';

export interface AuthCapabilities {
  loaded: boolean;
  emailEnabled: boolean;
  phoneEnabled: boolean;
  smsProvider: string;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  authCapabilities: AuthCapabilities;
  passwordRecoveryMode: boolean;
  clearPasswordRecoveryMode: () => void;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signInWithPhone: (phoneRaw: string, password: string) => Promise<{ error: string | null }>;
  signUp: (payload: {
    email: string;
    phone: string;
    password: string;
    fullName: string;
  }) => Promise<{
    error: string | null;
    requiresConfirmation?: boolean;
    requiresPhoneOtp?: boolean;
    normalizedPhone?: string;
  }>;
  requestPhoneVerificationOtp: (phoneRaw: string) => Promise<{ error: string | null; normalizedPhone?: string }>;
  verifyPhoneOtp: (
    phoneRaw: string,
    token: string,
    type: 'phone_change' | 'sms'
  ) => Promise<{ error: string | null }>;
  sendPhoneRecoveryOtp: (phoneRaw: string) => Promise<{ error: string | null; normalizedPhone?: string }>;
  signInWithGoogle: () => Promise<{ error: string | null }>;
  resetPassword: (email: string) => Promise<{ error: string | null }>;
  updatePassword: (newPassword: string) => Promise<{ error: string | null }>;
  updateProfile: (
    patch: Partial<Pick<Profile, 'full_name' | 'phone' | 'phone_verified' | 'onboarding_completed'>>
  ) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed') ||
    lower.includes('unexpected token')
  ) {
    return 'Não foi possível ligar ao servidor de autenticação. Verifique a ligação e tente novamente.';
  }
  if (lower.includes('invalid login credentials')) return 'Credenciais de acesso incorrectas.';
  if (lower.includes('user already registered')) return 'Este endereço de e-mail ou telemóvel já está registado.';
  if (lower.includes('password should be at least')) return 'A palavra-passe deve ter pelo menos 6 caracteres.';
  if (lower.includes('email not confirmed')) return 'Confirme o seu endereço de e-mail antes de entrar.';
  if (lower.includes('phone logins are disabled') || lower.includes('phone provider')) {
    return 'A autenticação por SMS/telefone requer que o fornecedor SMS (Twilio) esteja activado no Supabase Auth.';
  }
  if (lower.includes('sms') && (lower.includes('disabled') || lower.includes('not configured') || lower.includes('provider'))) {
    return 'O envio de SMS não está activo no projecto Supabase Auth. Configure o fornecedor SMS (ex.: Twilio) nas definições de autenticação.';
  }
  if (lower.includes('token has expired') || lower.includes('otp') || lower.includes('invalid token')) {
    return 'Código SMS inválido ou expirado. Solicite um novo código.';
  }
  if (lower.includes('uq_profiles_phone_normalized') || lower.includes('duplicate key')) {
    return 'Este número de telemóvel (+258) já está associado a outra conta.';
  }
  if (lower.includes('provider is not enabled')) {
    return 'A autenticação com Google precisa de ser activada nas definições do projecto Supabase (OAuth Google).';
  }
  return message;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState(false);
  const [authCapabilities, setAuthCapabilities] = useState<AuthCapabilities>({
    loaded: false,
    emailEnabled: true,
    phoneEnabled: false,
    smsProvider: '',
  });

  // Inspecionar capacidades reais de autenticação do Supabase (E-mail / Telefone / SMS)
  useEffect(() => {
    let active = true;
    const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string) || '';
    const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string) || '';
    if (!rawUrl || !anonKey) return;
    const baseUrl =
      rawUrl.startsWith('/') && typeof window !== 'undefined'
        ? `${window.location.origin}${rawUrl}`
        : rawUrl;

    fetch(`${baseUrl}/auth/v1/settings`, {
      headers: { apikey: anonKey },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setAuthCapabilities({
          loaded: true,
          emailEnabled: Boolean(data.external?.email ?? true),
          phoneEnabled: Boolean(data.external?.phone),
          smsProvider: String(data.sms_provider || ''),
        });
      })
      .catch(() => {
        if (active) {
          setAuthCapabilities((prev) => ({ ...prev, loaded: true }));
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const loadProfile = useCallback(async (userId: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (!data && !error) {
      await supabase.rpc('ensure_user_initialized');
      const retry = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
      setProfile((retry.data as Profile) ?? null);
    } else {
      setProfile((data as Profile) ?? null);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(async ({ data: { session: initialSession } }) => {
      if (!mounted) return;
      setSession(initialSession);
      if (initialSession?.user) {
        await loadProfile(initialSession.user.id);
      }
      if (mounted) setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(async (event, nextSession) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecoveryMode(true);
      }
      if (event === 'SIGNED_OUT') {
        setPasswordRecoveryMode(false);
      }
      setSession(nextSession);
      if (nextSession?.user) {
        await loadProfile(nextSession.user.id);
      } else {
        setProfile(null);
      }
      if (mounted) setLoading(false);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    return { error: error ? translateAuthError(error.message) : null };
  };

  const signInWithPhone = async (phoneRaw: string, password: string) => {
    const norm = normalizeMzPhone(phoneRaw);
    if (!norm.valid) {
      return { error: norm.error || 'Número de telemóvel moçambicano inválido.' };
    }

    // 1. Se o provider nativo de telefone estiver activo no Supabase Auth, tentar directamente primeiro
    if (authCapabilities.phoneEnabled) {
      const nativeRes = await supabase.auth.signInWithPassword({
        phone: norm.e164,
        password,
      });
      if (!nativeRes.error && nativeRes.data.session) {
        return { error: null };
      }
    }

    // 2. Resolver acesso da conta unificada (e-mail + telemóvel +258) no backend seguro via Edge Function
    const { data, error } = await supabase.functions.invoke('phone-login', {
      body: { phone: norm.e164, password },
    });

    if (error) {
      // Tentar extrair mensagem JSON da Edge Function caso tenha devolvido 401/400
      let parsedMsg = error.message;
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        try {
          const body = await ctx.json();
          if (body?.error) parsedMsg = body.error;
        } catch {
          // manter mensagem padrão
        }
      }
      return { error: translateAuthError(parsedMsg) };
    }

    if (data?.error) {
      return { error: translateAuthError(String(data.error)) };
    }

    if (data?.session?.access_token && data?.session?.refresh_token) {
      const { error: setErr } = await supabase.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
      if (setErr) {
        return { error: translateAuthError(setErr.message) };
      }
      return { error: null };
    }

    return { error: 'Número de telemóvel ou palavra-passe incorrectos.' };
  };

  const signUp: AuthContextValue['signUp'] = async ({ email, phone, password, fullName }) => {
    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const norm = normalizeMzPhone(phone);

    if (!cleanName) return { error: 'Indique o seu nome completo.' };
    if (!cleanEmail) return { error: 'Indique o seu endereço de e-mail.' };
    if (!norm.valid) return { error: norm.error || 'Número de telemóvel (+258) inválido.' };
    if (password.length < 6) return { error: 'A palavra-passe deve ter pelo menos 6 caracteres.' };

    // Verificar duplicação do número +258 antes de criar conta
    const { data: available, error: availErr } = await supabase.rpc('is_mz_phone_available', {
      p_phone: norm.e164,
    });
    if (!availErr && available === false) {
      return { error: 'Este número de telemóvel (+258) já está associado a outra conta.' };
    }

    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          full_name: cleanName,
          phone: norm.e164,
        },
      },
    });

    if (error) {
      return { error: translateAuthError(error.message) };
    }

    // Se SMS provider estiver activo e já existir sessão autenticada, iniciar verificação SMS real
    if (data.session && authCapabilities.phoneEnabled) {
      const { error: phoneUpdErr } = await supabase.auth.updateUser({ phone: norm.e164 });
      if (!phoneUpdErr) {
        return {
          error: null,
          requiresPhoneOtp: true,
          normalizedPhone: norm.e164,
        };
      }
    }

    return {
      error: null,
      requiresConfirmation: !data.session,
      normalizedPhone: norm.e164,
    };
  };

  const requestPhoneVerificationOtp = async (phoneRaw: string) => {
    const norm = normalizeMzPhone(phoneRaw);
    if (!norm.valid) {
      return { error: norm.error || 'Número de telemóvel inválido.' };
    }
    if (!authCapabilities.phoneEnabled) {
      return {
        error:
          'A verificação por SMS requer que o fornecedor SMS (Twilio) seja activado nas definições Phone do Supabase Auth.',
      };
    }
    const { error } = await supabase.auth.updateUser({ phone: norm.e164 });
    return {
      error: error ? translateAuthError(error.message) : null,
      normalizedPhone: norm.e164,
    };
  };

  const verifyPhoneOtp = async (
    phoneRaw: string,
    token: string,
    type: 'phone_change' | 'sms'
  ) => {
    const norm = normalizeMzPhone(phoneRaw);
    if (!norm.valid) return { error: norm.error || 'Número de telemóvel inválido.' };
    if (!token.trim()) return { error: 'Introduza o código de verificação SMS.' };

    const { data, error } = await supabase.auth.verifyOtp({
      phone: norm.e164,
      token: token.trim(),
      type,
    });
    if (error) return { error: translateAuthError(error.message) };

    const targetUid = data.user?.id || session?.user?.id;
    if (targetUid) {
      await supabase
        .from('profiles')
        .update({ phone: norm.e164, phone_verified: true })
        .eq('id', targetUid);
      await loadProfile(targetUid);
    }
    return { error: null };
  };

  const sendPhoneRecoveryOtp = async (phoneRaw: string) => {
    const norm = normalizeMzPhone(phoneRaw);
    if (!norm.valid) {
      return { error: norm.error || 'Número de telemóvel inválido.' };
    }
    if (!authCapabilities.phoneEnabled) {
      return {
        error:
          'A recuperação por código SMS requer que um fornecedor SMS externo (Twilio) esteja configurado no Supabase Auth. Utilize a recuperação por e-mail.',
      };
    }
    const { error } = await supabase.auth.signInWithOtp({
      phone: norm.e164,
      options: { shouldCreateUser: false },
    });
    return {
      error: error ? translateAuthError(error.message) : null,
      normalizedPhone: norm.e164,
    };
  };

  const signInWithGoogle = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    return { error: error ? translateAuthError(error.message) : null };
  };

  const resetPassword = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}?reset=1`,
    });
    return { error: error ? translateAuthError(error.message) : null };
  };

  const updatePassword = async (newPassword: string) => {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (!error) {
      setPasswordRecoveryMode(false);
    }
    return { error: error ? translateAuthError(error.message) : null };
  };

  const updateProfile = async (
    patch: Partial<Pick<Profile, 'full_name' | 'phone' | 'phone_verified' | 'onboarding_completed'>>
  ) => {
    if (!session?.user) return { error: 'Sessão inválida.' };

    const nextPatch = { ...patch };
    if (typeof patch.phone === 'string') {
      const trimmedPhone = patch.phone.trim();
      if (trimmedPhone === '') {
        nextPatch.phone = '';
        nextPatch.phone_verified = false;
      } else {
        const norm = normalizeMzPhone(trimmedPhone);
        if (!norm.valid) {
          return { error: norm.error || 'Número de telemóvel (+258) inválido.' };
        }
        const { data: available } = await supabase.rpc('is_mz_phone_available', {
          p_phone: norm.e164,
          p_exclude_user_id: session.user.id,
        });
        if (available === false) {
          return { error: 'Este número de telemóvel (+258) já pertence a outra conta.' };
        }
        nextPatch.phone = norm.e164;
        if (norm.e164 !== profile?.phone) {
          nextPatch.phone_verified = false;
        }
      }
    }

    const { error } = await supabase
      .from('profiles')
      .update(nextPatch)
      .eq('id', session.user.id);
    if (!error) {
      await loadProfile(session.user.id);
    }
    return { error: error ? translateAuthError(error.message) : null };
  };

  const signOut = async () => {
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } finally {
      // Limpar quaisquer dados temporários da sessão sem tocar em registos na base de dados
      try {
        sessionStorage.clear();
      } catch {
        // ignorar se indisponível
      }
      setSession(null);
      setProfile(null);
      setPasswordRecoveryMode(false);
    }
  };

  const refreshProfile = async () => {
    if (session?.user) {
      await loadProfile(session.user.id);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        loading,
        authCapabilities,
        passwordRecoveryMode,
        clearPasswordRecoveryMode: () => setPasswordRecoveryMode(false),
        signIn,
        signInWithPhone,
        signUp,
        requestPhoneVerificationOtp,
        verifyPhoneOtp,
        sendPhoneRecoveryOtp,
        signInWithGoogle,
        resetPassword,
        updatePassword,
        updateProfile,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
