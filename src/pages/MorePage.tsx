import React, { useState } from 'react';
import {
  User,
  Shield,
  Bell,
  DatabaseBackup,
  History,
  LogOut,
  Download,
  RotateCcw,
  CheckCheck,
  Sun,
  Moon,
  Monitor,
  AlertTriangle,
  Phone,
  CheckCircle2,
  Clock,
  KeyRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFinance } from '../context/FinanceContext';
import { useTheme, type ThemeMode } from '../context/ThemeContext';
import { formatDateTimeMZ, parseAmountInput } from '../lib/money';
import {
  extractMzNationalDigits,
  formatMzNationalDisplay,
  formatMzPhoneFull,
  normalizeMzPhone,
} from '../lib/phone';
import { SignOutConfirmModal } from '../components/auth/SignOutConfirmModal';
import type { BackupRecord } from '../types/finance';

interface MorePageProps {
  onToast: (msg: string) => void;
}

type MoreTab = 'notifications' | 'profile' | 'backups' | 'audit';

export const MorePage: React.FC<MorePageProps> = ({ onToast }) => {
  const {
    user,
    profile,
    authCapabilities,
    updateProfile,
    updatePassword,
    requestPhoneVerificationOtp,
    verifyPhoneOtp,
    signOut,
  } = useAuth();
  const {
    notifications,
    auditLogs,
    backups,
    settings,
    markNotificationRead,
    markAllNotificationsRead,
    updateSettings,
    createBackup,
    restoreBackup,
  } = useFinance();
  const { theme, setTheme } = useTheme();

  const [tab, setTab] = useState<MoreTab>('notifications');

  // Conta e Segurança
  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [phoneDigits, setPhoneDigits] = useState(() =>
    profile?.phone ? extractMzNationalDigits(profile.phone) : ''
  );
  const [newPassword, setNewPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [otpPending, setOtpPending] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [signOutModalOpen, setSignOutModalOpen] = useState(false);

  // Preferências de alertas & lembretes
  const [lowBalanceRaw, setLowBalanceRaw] = useState(
    String(settings?.low_balance_threshold ?? 1000)
  );
  const [dailyTime, setDailyTime] = useState(
    (settings?.daily_reminder_time ?? '20:00:00').slice(0, 5)
  );
  const [savingSettings, setSavingSettings] = useState(false);

  // Backups
  const [backupNotes, setBackupNotes] = useState('');
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<BackupRecord | null>(null);
  const [confirmRestoreText, setConfirmRestoreText] = useState('');
  const [restoring, setRestoring] = useState(false);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      let nextPhone = '';
      if (phoneDigits.trim()) {
        const norm = normalizeMzPhone(phoneDigits);
        if (!norm.valid) {
          onToast(norm.error || 'Número de telemóvel (+258) inválido.');
          return;
        }
        nextPhone = norm.e164;
      }
      const res = await updateProfile({ full_name: fullName.trim(), phone: nextPhone });
      if (res.error) onToast(res.error);
      else onToast('Dados de conta actualizados com sucesso.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleTriggerPhoneSms = async () => {
    const targetPhone = profile?.phone || (phoneDigits ? normalizeMzPhone(phoneDigits).e164 : '');
    if (!targetPhone) {
      onToast('Guarde primeiro um número de telemóvel (+258) válido.');
      return;
    }
    const res = await requestPhoneVerificationOtp(targetPhone);
    if (res.error) {
      onToast(res.error);
    } else {
      setOtpPending(true);
      onToast(`Código SMS enviado para ${formatMzPhoneFull(targetPhone)}.`);
    }
  };

  const handleVerifySmsOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetPhone = profile?.phone || (phoneDigits ? normalizeMzPhone(phoneDigits).e164 : '');
    if (!targetPhone) return;
    setVerifyingOtp(true);
    try {
      const res = await verifyPhoneOtp(targetPhone, otpCode, 'phone_change');
      if (res.error) {
        onToast(res.error);
      } else {
        setOtpPending(false);
        setOtpCode('');
        onToast('Número de telemóvel verificado por SMS com sucesso!');
      }
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      onToast('A nova palavra-passe deve ter pelo menos 6 caracteres.');
      return;
    }
    const res = await updatePassword(newPassword);
    if (res.error) onToast(res.error);
    else {
      setNewPassword('');
      onToast('Palavra-passe alterada com sucesso.');
    }
  };

  const handleThemeChange = async (mode: ThemeMode) => {
    setTheme(mode);
    try {
      await updateSettings({ theme: mode });
    } catch {
      // Tema já aplicado localmente
    }
  };

  const handleSaveAlertPrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await updateSettings({
        low_balance_threshold: parseAmountInput(lowBalanceRaw),
        daily_reminder_time: `${dailyTime}:00`,
      });
      onToast('Preferências de alertas e lembretes guardadas.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao guardar preferências.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateBackup = async () => {
    setCreatingBackup(true);
    try {
      await createBackup('manual', backupNotes);
      setBackupNotes('');
      onToast('Cópia de segurança criada e guardada na nuvem com sucesso.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao criar cópia de segurança.');
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleDownloadBackup = (bk: BackupRecord) => {
    const blob = new Blob([JSON.stringify(bk.snapshot_data, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = bk.file_name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget || confirmRestoreText.trim().toUpperCase() !== 'RESTAURAR') return;
    setRestoring(true);
    try {
      await restoreBackup(restoreTarget.id, true);
      setRestoreTarget(null);
      setConfirmRestoreText('');
      onToast('Dados financeiros restaurados com sucesso.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao restaurar cópia.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Navegação interna */}
      <div className="flex flex-wrap gap-1.5 bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800 w-full sm:w-fit">
        {(
          [
            { id: 'notifications', label: `Notificações${unreadCount > 0 ? ` (${unreadCount})` : ''}`, icon: Bell },
            { id: 'profile', label: 'Conta e segurança', icon: User },
            { id: 'backups', label: 'Cópias de Segurança', icon: DatabaseBackup },
            { id: 'audit', label: 'Auditoria', icon: History },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              id={`tab-more-${t.id}`}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                tab === t.id
                  ? 'bg-[#0f2544] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ABA 1: NOTIFICAÇÕES E LEMBRETES */}
      {tab === 'notifications' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base">Alertas e notificações</h2>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllNotificationsRead}
                  className="text-xs font-semibold text-[#0f2544] dark:text-sky-400 flex items-center gap-1 hover:underline cursor-pointer"
                >
                  <CheckCheck className="w-4 h-4" /> Marcar tudo como lido
                </button>
              )}
            </div>

            {notifications.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                Ainda não tem notificações. Os alertas de orçamento (80%/100%), saldo baixo e despesas incomuns aparecerão aqui.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-[500px] overflow-y-auto">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    onClick={() => !n.is_read && markNotificationRead(n.id)}
                    className={`p-3.5 rounded-xl border transition cursor-pointer ${
                      n.is_read
                        ? 'border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 opacity-75'
                        : n.severity === 'critical'
                        ? 'border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30'
                        : 'border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-sm">{n.title}</p>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {formatDateTimeMZ(n.created_at)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                      {n.message.replace(/(-?\d+)\.(\d{2}) MT/g, '$1,$2 MT')}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Preferências de lembretes */}
          <form
            onSubmit={handleSaveAlertPrefs}
            className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 h-fit"
          >
            <h2 className="font-bold text-base">Preferências de lembretes</h2>

            {(
              [
                { key: 'daily_reminder_enabled', label: 'Lembrete diário para registar despesas' },
                { key: 'weekly_review_enabled', label: 'Revisão financeira semanal' },
                { key: 'monthly_summary_enabled', label: 'Resumo financeiro mensal' },
                { key: 'tithe_reminder_enabled', label: 'Lembrete de dízimo pendente' },
                { key: 'default_tithe_enabled', label: 'Activar dízimo (10%) por predefinição nas entradas' },
              ] as const
            ).map((pref) => (
              <label key={pref.key} className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                <span className="text-slate-700 dark:text-slate-200 font-medium">{pref.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(settings?.[pref.key])}
                  onChange={(e) => updateSettings({ [pref.key]: e.target.checked })}
                  className="w-4 h-4 accent-[#0f2544] cursor-pointer"
                />
              </label>
            ))}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Horário lembrete diário</label>
                <input
                  type="time"
                  value={dailyTime}
                  onChange={(e) => setDailyTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Alerta saldo baixo (MT)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={lowBalanceRaw}
                  onChange={(e) => setLowBalanceRaw(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Antecedência compromissos (dias)</label>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={settings?.commitment_reminder_days ?? 3}
                  onChange={(e) =>
                    updateSettings({
                      commitment_reminder_days: Math.max(0, Math.min(30, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs tabular-nums"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="w-full py-2.5 rounded-xl bg-[#0f2544] text-white text-xs font-semibold cursor-pointer"
            >
              {savingSettings ? 'A guardar...' : 'Guardar horários e limiares'}
            </button>
          </form>
        </div>
      )}

      {/* ABA 2: CONTA E SEGURANÇA */}
      {tab === 'profile' && (
        <div id="account-security-section" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-base">Conta e segurança</h2>
                <p className="text-xs text-slate-500">
                  Dados pessoais e contactos associados à sua conta única.
                </p>
              </div>
            </div>

            {/* Resumo dos dados da conta e estado de verificação */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Nome do utilizador</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {profile?.full_name || 'Não definido'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">E-mail associado</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {user?.email || '—'}
                  </span>
                  {user?.email_confirmed_at ? (
                    <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 text-[10px] font-bold">
                      <CheckCircle2 className="w-3 h-3" /> Verificado
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 text-[10px] font-bold">
                      <Clock className="w-3 h-3" /> Pendente
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Telemóvel associado</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                    {profile?.phone ? formatMzPhoneFull(profile.phone) : 'Não associado'}
                  </span>
                  {profile?.phone &&
                    (profile.phone_verified || user?.phone_confirmed_at ? (
                      <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 text-[10px] font-bold">
                        <CheckCircle2 className="w-3 h-3" /> SMS verificado
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 text-[10px] font-bold">
                        <Clock className="w-3 h-3" /> Por verificar
                      </span>
                    ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                <span className="text-slate-500">Método de autenticação</span>
                <span className="font-semibold text-[#0f2544] dark:text-sky-300">
                  {Array.isArray(user?.app_metadata?.providers) &&
                  user.app_metadata.providers.includes('google')
                    ? 'Google OAuth / E-mail'
                    : profile?.phone
                    ? 'E-mail ou Telemóvel (+258) + Palavra-passe'
                    : 'E-mail e Palavra-passe'}
                </span>
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Nome completo
                </label>
                <input
                  id="profile-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Número de telemóvel (Moçambique)
                </label>
                <div className="flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 overflow-hidden">
                  <span className="inline-flex items-center gap-1 px-3 py-2 bg-slate-100 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 text-xs font-bold text-[#0f2544] dark:text-sky-300 select-none">
                    <Phone className="w-3.5 h-3.5" />
                    +258
                  </span>
                  <input
                    id="profile-phone"
                    type="tel"
                    inputMode="numeric"
                    value={formatMzNationalDisplay(phoneDigits)}
                    onChange={(e) => setPhoneDigits(extractMzNationalDigits(e.target.value))}
                    placeholder="84 123 4567"
                    maxLength={11}
                    className="flex-1 min-w-0 px-3 py-2 bg-transparent text-sm tabular-nums focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-5 py-2.5 rounded-xl bg-[#0f2544] text-white text-sm font-semibold cursor-pointer"
                >
                  {savingProfile ? 'A guardar...' : 'Guardar alterações'}
                </button>

                {profile?.phone && !(profile.phone_verified || user?.phone_confirmed_at) && (
                  <button
                    type="button"
                    onClick={handleTriggerPhoneSms}
                    className="px-4 py-2.5 rounded-xl border border-emerald-600 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                  >
                    Verificar telemóvel por SMS
                  </button>
                )}
              </div>
            </form>

            {profile?.phone &&
              !(profile.phone_verified || user?.phone_confirmed_at) &&
              authCapabilities.loaded &&
              !authCapabilities.phoneEnabled && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl px-3 py-2">
                  Nota técnica: o login por +258 e palavra-passe está activo nesta conta, mas o
                  envio de código OTP por SMS exige que o fornecedor SMS (Twilio) esteja activado
                  no Supabase Auth.
                </p>
              )}

            {otpPending && (
              <form
                onSubmit={handleVerifySmsOtp}
                className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 space-y-2.5"
              >
                <label className="block text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                  Introduza o código SMS recebido em {formatMzPhoneFull(profile?.phone)}
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full pl-8 pr-3 py-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-xs font-bold tracking-widest"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={verifyingOtp}
                    className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    {verifyingOtp ? 'A validar...' : 'Confirmar'}
                  </button>
                </div>
              </form>
            )}

            {/* Aparência */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-sm mb-2.5">Tema visual</h3>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'light', label: 'Claro', icon: Sun },
                    { id: 'dark', label: 'Escuro', icon: Moon },
                    { id: 'system', label: 'Sistema', icon: Monitor },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleThemeChange(opt.id)}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                        theme === opt.id
                          ? 'bg-[#0f2544] text-white border-[#0f2544]'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-5 h-fit">
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-emerald-600" />
              <h2 className="font-bold text-base">Segurança da conta e sessão</h2>
            </div>

            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Alterar palavra-passe
                </label>
                <input
                  type="password"
                  minLength={6}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Nova palavra-passe (mín. 6 caracteres)"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold cursor-pointer"
              >
                Actualizar palavra-passe
              </button>
            </form>

            <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
              <p className="font-semibold">Isolamento de dados activo (RLS PostgreSQL)</p>
              <p>
                Cada conta possui dados financeiros totalmente independentes. Ao terminar sessão e
                entrar noutra conta neste dispositivo, nenhum dado anterior fica visível.
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <p className="text-xs text-slate-500">
                Pretende sair ou entrar com outra conta neste dispositivo?
              </p>
              <button
                id="btn-signout"
                type="button"
                onClick={() => setSignOutModalOpen(true)}
                className="w-full py-2.5 rounded-xl border border-red-200 dark:border-red-900 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Terminar sessão
              </button>
            </div>
          </div>

          <SignOutConfirmModal
            open={signOutModalOpen}
            onClose={() => setSignOutModalOpen(false)}
            onConfirm={signOut}
          />
        </div>
      )}

      {/* ABA 3: CÓPIAS DE SEGURANÇA E RESTAURO */}
      {tab === 'backups' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-base">Cópias de segurança na nuvem</h2>
                <p className="text-xs text-slate-500">
                  Snapshots completos de todas as suas contas, movimentações, dízimos, poupanças e orçamentos — protegidos por RLS.
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(settings?.auto_backup_enabled)}
                  onChange={(e) => updateSettings({ auto_backup_enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#0f2544]"
                />
                Cópias automáticas activas
              </label>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={backupNotes}
                onChange={(e) => setBackupNotes(e.target.value)}
                placeholder="Nota opcional (Ex.: Antes de fechar o ano 2026)"
                className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <button
                id="btn-create-backup"
                type="button"
                disabled={creatingBackup}
                onClick={handleCreateBackup}
                className="px-5 py-2.5 rounded-xl bg-[#0f2544] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {creatingBackup ? 'A criar cópia...' : 'Criar cópia de segurança'}
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
            <h3 className="font-bold text-sm mb-3">Histórico de cópias ({backups.length})</h3>
            {backups.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Ainda não criou nenhuma cópia de segurança.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {backups.map((bk) => (
                  <div
                    key={bk.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="text-xs">
                      <p className="font-semibold text-sm text-slate-900 dark:text-white">
                        {bk.file_name}
                      </p>
                      <p className="text-slate-500">
                        {formatDateTimeMZ(bk.created_at)} • {(bk.size_bytes / 1024).toFixed(1)} KB •{' '}
                        {bk.backup_type === 'auto' ? 'Automática' : 'Manual'}
                        {bk.notes ? ` • ${bk.notes}` : ''}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleDownloadBackup(bk)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Descarregar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRestoreTarget(bk);
                          setConfirmRestoreText('');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Restaurar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ABA 4: HISTÓRICO DE AUDITORIA */}
      {tab === 'audit' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="font-bold text-base mb-1">Registo de auditoria financeira</h2>
          <p className="text-xs text-slate-500 mb-4">
            Todas as criações, edições, eliminações, reconciliações e cópias de segurança ficam registadas com data e hora.
          </p>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">Sem registos de auditoria.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                  <div>
                    <span className="inline-block px-2 py-0.5 rounded font-semibold uppercase text-[10px] mr-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {log.action}
                    </span>
                    <span className="font-medium text-slate-900 dark:text-white">{log.summary}</span>
                  </div>
                  <span className="text-slate-400 shrink-0">{formatDateTimeMZ(log.created_at)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal de confirmação explícita para restauro de cópia de segurança */}
      {restoreTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-amber-300 dark:border-amber-800 max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="font-bold text-base">Confirmar restauro de dados</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  Restaurar <strong>{restoreTarget.file_name}</strong> substituirá todos os seus registos financeiros actuais pelos dados desta cópia.
                </p>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Escreva <strong>RESTAURAR</strong> para confirmar explicitamente:
              </label>
              <input
                type="text"
                value={confirmRestoreText}
                onChange={(e) => setConfirmRestoreText(e.target.value)}
                placeholder="RESTAURAR"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="px-4 py-2 rounded-xl text-sm text-slate-600 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={restoring || confirmRestoreText.trim().toUpperCase() !== 'RESTAURAR'}
                onClick={handleConfirmRestore}
                className="px-4 py-2 rounded-xl bg-amber-600 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                {restoring ? 'A restaurar...' : 'Substituir e restaurar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
