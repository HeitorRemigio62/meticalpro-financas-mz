import React from 'react';
import {
  LayoutDashboard,
  ArrowLeftRight,
  Wallet,
  Target,
  BarChart3,
  MoreHorizontal,
  Plus,
  Bell,
  Moon,
  Sun,
  RefreshCw,
  CalendarCheck2,
  HandCoins,
  LogOut,
  User as UserIcon,
} from 'lucide-react';
import type { AppSection, QuickActionType } from '../../types/finance';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useFinance } from '../../context/FinanceContext';
import { formatMzPhoneFull } from '../../lib/phone';
import { SignOutConfirmModal } from '../auth/SignOutConfirmModal';

interface AppShellProps {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  onOpenQuickAction: (type?: QuickActionType) => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: AppSection;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'inicio', label: 'Início', shortLabel: 'Início', icon: LayoutDashboard },
  { id: 'movimentacoes', label: 'Movimentações', shortLabel: 'Movim.', icon: ArrowLeftRight },
  { id: 'despesas_mes', label: 'Despesas do mês', shortLabel: 'Desp. Mês', icon: CalendarCheck2 },
  { id: 'carteiras', label: 'Carteiras', shortLabel: 'Carteiras', icon: Wallet },
  { id: 'emprestimos', label: 'Empréstimos', shortLabel: 'Emprést.', icon: HandCoins },
  { id: 'planeamento', label: 'Planeamento', shortLabel: 'Planear', icon: Target },
  { id: 'relatorios', label: 'Relatórios', shortLabel: 'Relat.', icon: BarChart3 },
  { id: 'mais', label: 'Mais', shortLabel: 'Mais', icon: MoreHorizontal },
];

export const AppShell: React.FC<AppShellProps> = ({
  activeSection,
  onNavigate,
  onOpenQuickAction,
  children,
}) => {
  const { resolvedTheme, toggleTheme } = useTheme();
  const { profile, user, signOut } = useAuth();
  const { notifications, refreshing, refreshAll, updateSettings } = useFinance();
  const [profileMenuOpen, setProfileMenuOpen] = React.useState(false);
  const [signOutModalOpen, setSignOutModalOpen] = React.useState(false);

  const handleQuickThemeToggle = () => {
    const next = toggleTheme();
    updateSettings({ theme: next }).catch(() => {
      // Tema já aplicado localmente
    });
  };

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const displayName = profile?.full_name || user?.email?.split('@')[0] || 'Utilizador';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Barra lateral Desktop */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 z-30">
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#0f2544] text-white flex items-center justify-center font-bold text-base">
            M
          </div>
          <div>
            <p className="font-bold text-base leading-none text-[#0f2544] dark:text-white">
              MeticalPro
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Finanças Pessoais • MT
            </p>
          </div>
        </div>

        {/* Botão permanente + Nova movimentação */}
        <div className="p-4">
          <button
            id="btn-new-transaction-desktop"
            type="button"
            onClick={() => onOpenQuickAction()}
            className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-md shadow-emerald-600/25 ring-1 ring-emerald-500/30 transition cursor-pointer"
          >
            <Plus className="w-4.5 h-4.5 stroke-[2.75]" />
            Nova movimentação
          </button>
        </div>

        <nav className="flex-1 px-3 space-y-1 overflow-y-auto" aria-label="Navegação principal">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                id={`nav-desktop-${item.id}`}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                  active
                    ? 'bg-[#0f2544]/10 dark:bg-[#0f2544]/50 text-[#0f2544] dark:text-white font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <Icon className="w-4.5 h-4.5 shrink-0" />
                <span className="flex-1 text-left">{item.label}</span>
                {item.id === 'mais' && unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[11px] font-bold rounded-full bg-amber-500 text-white">
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onNavigate('mais')}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
          >
            <div className="w-8 h-8 rounded-full bg-[#0f2544] text-white text-xs font-bold flex items-center justify-center shrink-0">
              {displayName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate text-slate-900 dark:text-white">
                {displayName}
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                {profile?.phone ? formatMzPhoneFull(profile.phone) : user?.email}
              </p>
            </div>
          </button>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleQuickThemeToggle}
              title="Alternar tema claro/escuro"
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              id="btn-signout-sidebar"
              type="button"
              onClick={() => setSignOutModalOpen(true)}
              title="Terminar sessão"
              className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Conteúdo principal */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Barra superior */}
        <header className="sticky top-0 z-20 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="lg:hidden w-8 h-8 rounded-lg bg-[#0f2544] text-white flex items-center justify-center font-bold text-sm shrink-0">
              M
            </div>
            <h1 className="font-bold text-base sm:text-lg text-slate-900 dark:text-white truncate">
              {NAV_ITEMS.find((n) => n.id === activeSection)?.label}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 relative">
            <button
              type="button"
              onClick={() => refreshAll()}
              disabled={refreshing}
              title="Actualizar dados"
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={handleQuickThemeToggle}
              title="Alternar tema"
              className="lg:hidden p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => onNavigate('mais')}
              title="Notificações"
              className="relative p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <Bell className="w-4.5 h-4.5" />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-500" />
              )}
            </button>

            <button
              id="btn-new-transaction-header"
              type="button"
              onClick={() => onOpenQuickAction()}
              className="hidden sm:inline-flex lg:hidden items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm shadow-emerald-600/25 transition cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.75]" />
              Nova movimentação
            </button>

            {/* Menu de perfil do utilizador (visível em telemóveis e computadores) */}
            <div className="relative">
              <button
                id="btn-profile-menu"
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                aria-expanded={profileMenuOpen}
                aria-label="Menu do perfil"
                className="w-8 h-8 rounded-full bg-[#0f2544] text-white text-xs font-bold flex items-center justify-center cursor-pointer ring-2 ring-transparent hover:ring-sky-300 transition"
              >
                {displayName.slice(0, 2).toUpperCase()}
              </button>

              {profileMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setProfileMenuOpen(false)}
                  />
                  <div
                    id="profile-dropdown-menu"
                    className="absolute right-0 mt-2 w-64 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl z-40 p-2 space-y-1"
                  >
                    <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {displayName}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">{user?.email}</p>
                      {profile?.phone && (
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium truncate">
                          {formatMzPhoneFull(profile.phone)}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onNavigate('mais');
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <UserIcon className="w-4 h-4" />
                      Conta e segurança
                    </button>

                    <button
                      id="btn-signout-menu"
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setSignOutModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      Terminar sessão
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-3.5 sm:p-6 pb-36 sm:pb-32 lg:pb-8 max-w-7xl w-full mx-auto overflow-x-hidden">
          {children}
        </main>

        <SignOutConfirmModal
          open={signOutModalOpen}
          onClose={() => setSignOutModalOpen(false)}
          onConfirm={signOut}
        />
      </div>

      {/* Botão flutuante permanente e bem destacado em telemóveis: + Nova movimentação */}
      <button
        id="btn-new-transaction-mobile"
        type="button"
        onClick={() => onOpenQuickAction()}
        aria-label="Nova movimentação"
        style={{ bottom: 'calc(4.5rem + env(safe-area-inset-bottom))' }}
        className="lg:hidden fixed right-4 z-30 h-13 px-5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white shadow-xl shadow-emerald-600/40 ring-2 ring-white dark:ring-slate-900 flex items-center gap-2 text-sm font-bold tracking-tight active:scale-95 transition cursor-pointer"
      >
        <Plus className="w-5 h-5 stroke-[2.75]" />
        <span>Nova movimentação</span>
      </button>

      {/* Navegação inferior móvel (8 secções principais) */}
      <nav
        aria-label="Navegação móvel"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-8 pb-safe"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              id={`nav-mobile-${item.id}`}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`relative flex flex-col items-center justify-center min-h-[54px] py-2 px-0.5 text-[9.5px] tracking-tight font-medium transition cursor-pointer ${
                active
                  ? 'text-[#0f2544] dark:text-emerald-400 font-bold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {active && (
                <span className="absolute top-0 inset-x-2 h-0.5 rounded-b-full bg-[#0f2544] dark:bg-emerald-400" />
              )}
              <Icon className="w-4.5 h-4.5 mb-0.5" />
              <span className="truncate max-w-full">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
