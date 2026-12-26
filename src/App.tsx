import React, { useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { FinanceProvider, useFinance } from './context/FinanceContext';
import { AuthPage } from './components/auth/AuthPage';
import { AppShell } from './components/layout/AppShell';
import { QuickActionModal } from './components/quick-action/QuickActionModal';
import { InitialBalancesModal } from './components/onboarding/InitialBalancesModal';
import { DashboardPage } from './pages/DashboardPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { WalletsPage } from './pages/WalletsPage';
import { PlanningPage } from './pages/PlanningPage';
import { ReportsPage } from './pages/ReportsPage';
import { MorePage } from './pages/MorePage';
import { MonthlyExpensesPage } from './pages/MonthlyExpensesPage';
import { Modal } from './components/ui/Modal';
import type {
  AppSection,
  PlannedMonthlyExpense,
  QuickActionType,
  TransactionRecord,
  TransferPurpose,
} from './types/finance';

const AuthenticatedApp: React.FC = () => {
  const { profile, passwordRecoveryMode, clearPasswordRecoveryMode, updatePassword } = useAuth();
  const { loading, error, accounts, refreshAll } = useFinance();

  const [recoveryPw, setRecoveryPw] = useState('');
  const [recoveryPwConfirm, setRecoveryPwConfirm] = useState('');
  const [savingRecoveryPw, setSavingRecoveryPw] = useState(false);

  const [activeSection, setActiveSection] = useState<AppSection>('inicio');
  const [quickModal, setQuickModal] = useState<{
    open: boolean;
    tab: QuickActionType;
    editing?: TransactionRecord | null;
    repeatFrom?: TransactionRecord | null;
    payingPlannedExpense?: PlannedMonthlyExpense | null;
    defaultAccountId?: string;
    defaultToAccountId?: string;
    defaultTransferPurpose?: TransferPurpose;
    defaultAmount?: number;
    defaultGoalId?: string;
  }>({ open: false, tab: 'expense' });

  const [showInitialBalances, setShowInitialBalances] = useState(false);
  const [onboardingChecked, setOnboardingChecked] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && profile && accounts.length > 0 && !onboardingChecked) {
      setOnboardingChecked(true);
      if (!profile.onboarding_completed) {
        setShowInitialBalances(true);
      }
    }
  }, [loading, profile, accounts.length, onboardingChecked]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#0f2544] text-white flex items-center justify-center font-bold animate-pulse">
          M
        </div>
        <p className="text-sm text-slate-500">A carregar os seus dados financeiros...</p>
      </div>
    );
  }

  return (
    <>
      <AppShell
        activeSection={activeSection}
        onNavigate={setActiveSection}
        onOpenQuickAction={(type) =>
          setQuickModal({
            open: true,
            tab: type ?? 'expense',
            editing: null,
            repeatFrom: null,
            payingPlannedExpense: null,
            defaultAccountId: undefined,
            defaultToAccountId: undefined,
            defaultTransferPurpose: undefined,
            defaultAmount: undefined,
            defaultGoalId: undefined,
          })
        }
      >
        {error && (
          <div
            role="alert"
            className="mb-4 p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-center justify-between text-sm text-red-700 dark:text-red-300"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => refreshAll()}
              className="px-3 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
            >
              Tentar novamente
            </button>
          </div>
        )}

        {activeSection === 'inicio' && (
          <DashboardPage
            onNavigate={setActiveSection}
            onOpenQuickAction={(type, repeatFrom, goalId) =>
              setQuickModal({
                open: true,
                tab: type ?? (repeatFrom?.type === 'income' ? 'income' : 'expense'),
                editing: null,
                repeatFrom: repeatFrom ?? null,
                payingPlannedExpense: null,
                defaultAccountId: undefined,
                defaultToAccountId: undefined,
                defaultTransferPurpose: undefined,
                defaultAmount: undefined,
                defaultGoalId: goalId,
              })
            }
            onToast={setToast}
          />
        )}

        {activeSection === 'movimentacoes' && (
          <TransactionsPage
            onOpenQuickAction={(type, opts) =>
              setQuickModal({
                open: true,
                tab: type ?? 'expense',
                editing: opts?.editing ?? null,
                repeatFrom: opts?.repeatFrom ?? null,
                payingPlannedExpense: null,
                defaultAccountId: undefined,
                defaultToAccountId: undefined,
                defaultTransferPurpose: undefined,
                defaultAmount: undefined,
                defaultGoalId: undefined,
              })
            }
            onToast={setToast}
          />
        )}

        {activeSection === 'despesas_mes' && (
          <MonthlyExpensesPage
            onNavigate={(sec) => setActiveSection(sec)}
            onPayPlannedExpense={(expense) =>
              setQuickModal({
                open: true,
                tab: 'expense',
                editing: null,
                repeatFrom: null,
                payingPlannedExpense: expense,
                defaultAccountId: undefined,
                defaultToAccountId: undefined,
                defaultTransferPurpose: undefined,
                defaultAmount: undefined,
                defaultGoalId: undefined,
              })
            }
          />
        )}

        {activeSection === 'carteiras' && (
          <WalletsPage
            onOpenInitialBalances={() => setShowInitialBalances(true)}
            onOpenQuickAction={(type, opts) =>
              setQuickModal({
                open: true,
                tab: type ?? 'expense',
                defaultAccountId: typeof opts === 'string' ? opts : opts?.accountId,
                defaultToAccountId: typeof opts === 'string' ? undefined : opts?.toAccountId,
                defaultTransferPurpose: typeof opts === 'string' ? undefined : opts?.transferPurpose,
                defaultAmount: typeof opts === 'string' ? undefined : opts?.amount,
                editing: null,
                repeatFrom: null,
                payingPlannedExpense: null,
                defaultGoalId: undefined,
              })
            }
            onToast={setToast}
          />
        )}

        {activeSection === 'planeamento' && (
          <PlanningPage
            onToast={setToast}
            onNavigate={setActiveSection}
            onPayPlannedExpense={(expense) =>
              setQuickModal({
                open: true,
                tab: 'expense',
                editing: null,
                repeatFrom: null,
                payingPlannedExpense: expense,
                defaultAccountId: undefined,
                defaultToAccountId: undefined,
                defaultTransferPurpose: undefined,
                defaultAmount: undefined,
                defaultGoalId: undefined,
              })
            }
            onOpenQuickAction={(type, opts) =>
              setQuickModal({
                open: true,
                tab: type ?? 'transfer',
                defaultAccountId: opts?.fromAccountId,
                defaultToAccountId: opts?.toAccountId,
                defaultTransferPurpose: opts?.transferPurpose,
                defaultAmount: opts?.amount,
                defaultGoalId: opts?.goalId,
                editing: null,
                repeatFrom: null,
                payingPlannedExpense: null,
              })
            }
          />
        )}

        {activeSection === 'relatorios' && <ReportsPage onToast={setToast} />}

        {activeSection === 'mais' && <MorePage onToast={setToast} />}
      </AppShell>

      {quickModal.open && (
        <QuickActionModal
          initialTab={quickModal.tab}
          editingTransaction={quickModal.editing}
          repeatFrom={quickModal.repeatFrom}
          payingPlannedExpense={quickModal.payingPlannedExpense}
          defaultAccountId={quickModal.defaultAccountId}
          defaultToAccountId={quickModal.defaultToAccountId}
          defaultTransferPurpose={quickModal.defaultTransferPurpose}
          defaultAmount={quickModal.defaultAmount}
          defaultGoalId={quickModal.defaultGoalId}
          onClose={() => setQuickModal((s) => ({ ...s, open: false, payingPlannedExpense: null }))}
          onSuccessToast={setToast}
        />
      )}

      {showInitialBalances && (
        <InitialBalancesModal
          isFirstOnboarding={!profile?.onboarding_completed}
          onClose={() => setShowInitialBalances(false)}
        />
      )}

      <Modal
        open={passwordRecoveryMode}
        onClose={() => clearPasswordRecoveryMode()}
        title="Definir nova palavra-passe"
        subtitle="A sua identidade foi confirmada. Introduza a nova palavra-passe da conta."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (recoveryPw.length < 6) {
              setToast('A palavra-passe deve ter pelo menos 6 caracteres.');
              return;
            }
            if (recoveryPw !== recoveryPwConfirm) {
              setToast('As palavras-passe não coincidem.');
              return;
            }
            setSavingRecoveryPw(true);
            try {
              const res = await updatePassword(recoveryPw);
              if (res.error) setToast(res.error);
              else {
                setRecoveryPw('');
                setRecoveryPwConfirm('');
                setToast('Palavra-passe redefinida com sucesso!');
              }
            } finally {
              setSavingRecoveryPw(false);
            }
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Nova palavra-passe *
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={recoveryPw}
              onChange={(e) => setRecoveryPw(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Confirmar nova palavra-passe *
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={recoveryPwConfirm}
              onChange={(e) => setRecoveryPwConfirm(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => clearPasswordRecoveryMode()}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm"
            >
              Fechar
            </button>
            <button
              type="submit"
              disabled={savingRecoveryPw}
              className="px-4 py-2 rounded-xl bg-[#0f2544] text-white text-sm font-semibold disabled:opacity-50"
            >
              {savingRecoveryPw ? 'A guardar...' : 'Guardar palavra-passe'}
            </button>
          </div>
        </form>
      </Modal>

      {toast && (
        <div
          role="status"
          className="fixed bottom-24 lg:bottom-6 right-4 z-50 max-w-sm bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-4 py-3 rounded-xl shadow-xl flex items-center gap-2.5 text-xs font-medium"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
          <span className="flex-1">{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-white dark:hover:text-slate-700 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );
};

const RootRouter: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <div className="w-10 h-10 rounded-xl bg-[#0f2544] text-white flex items-center justify-center font-bold animate-pulse">
          M
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  return (
    <FinanceProvider>
      <AuthenticatedApp />
    </FinanceProvider>
  );
};

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <RootRouter />
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
