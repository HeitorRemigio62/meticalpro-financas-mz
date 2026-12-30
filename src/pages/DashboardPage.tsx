import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  HeartHandshake,
  Wallet,
  CalendarClock,
  CheckCircle2,
  RotateCcw,
  ChevronRight,
  Banknote,
  Smartphone,
  Landmark,
  PiggyBank,
  Plus,
  Gauge,
  Bell,
  HandCoins,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { useFinance } from '../context/FinanceContext';
import { TithePaymentModal } from '../components/tithe/TithePaymentModal';
import { calculateDailySpendingLimit } from '../lib/dailyLimit';
import { getUpcomingCommitments } from '../lib/commitments';
import {
  formatDateMZ,
  formatMT,
  getPeriodRange,
  MONTHS_PT,
  subtractExact,
  sumExact,
  todayISO,
  type PeriodPreset,
} from '../lib/money';
import {
  SAVINGS_STATUS_LABELS,
  type AccountBalance,
  type AccountType,
  type AppSection,
  type QuickActionType,
  type TransactionRecord,
} from '../types/finance';

interface DashboardPageProps {
  onNavigate: (section: AppSection) => void;
  onOpenQuickAction: (
    type?: QuickActionType,
    repeatFrom?: TransactionRecord | null,
    goalId?: string
  ) => void;
  onToast: (msg: string) => void;
}

const PERIOD_OPTIONS: Array<{ id: PeriodPreset; label: string }> = [
  { id: 'current_month', label: 'Mês actual' },
  { id: 'previous_month', label: 'Mês anterior' },
  { id: 'last_3_months', label: 'Últimos 3 meses' },
  { id: 'last_6_months', label: 'Últimos 6 meses' },
  { id: 'current_year', label: 'Ano actual' },
  { id: 'custom', label: 'Personalizado' },
];

function AccountIcon({ type, className }: { type: AccountType; className?: string }) {
  if (type === 'cash') return <Banknote className={className} />;
  if (type === 'mobile_wallet') return <Smartphone className={className} />;
  return <Landmark className={className} />;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  onNavigate,
  onOpenQuickAction,
  onToast,
}) => {
  const {
    accounts,
    allAccounts,
    allCategories,
    transactions,
    titheSummary,
    savingsGoals,
    savingsGoalAccounts,
    recurringTransactions,
    plannedExpenses,
    plannedExpensePayments,
    commitments,
    loans,
    settings,
    updateSettings,
    confirmRecurring,
  } = useFinance();

  const [preset, setPreset] = useState<PeriodPreset>('current_month');
  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [customEnd, setCustomEnd] = useState<string>(() => todayISO());
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [editingNextIncomeDate, setEditingNextIncomeDate] = useState(false);
  const [manualIncomeDate, setManualIncomeDate] = useState(settings?.next_expected_income_date ?? '');
  const [titheModalAccount, setTitheModalAccount] = useState<AccountBalance | null>(null);

  const todayStr = todayISO();

  const dailyLimit = useMemo(
    () =>
      calculateDailySpendingLimit({
        accounts,
        transactions,
        plannedExpenses,
        plannedExpensePayments,
        commitments,
        recurringTransactions,
        settings,
        today: todayStr,
      }),
    [
      accounts,
      transactions,
      plannedExpenses,
      plannedExpensePayments,
      commitments,
      recurringTransactions,
      settings,
      todayStr,
    ]
  );

  const upcomingCommitments = useMemo(
    () =>
      getUpcomingCommitments(
        commitments,
        plannedExpenses,
        todayStr,
        settings?.commitment_reminder_days ?? 3
      ),
    [commitments, plannedExpenses, todayStr, settings?.commitment_reminder_days]
  );

  const period = useMemo(
    () => getPeriodRange(preset, customStart, customEnd),
    [preset, customStart, customEnd]
  );

  const accMap = useMemo(() => new Map(allAccounts.map((a) => [a.id, a])), [allAccounts]);
  const catMap = useMemo(() => new Map(allCategories.map((c) => [c.id, c])), [allCategories]);

  const totalReal = useMemo(() => sumExact(accounts.map((a) => a.real_balance)), [accounts]);
  const totalAvailable = useMemo(
    () => sumExact(accounts.map((a) => a.available_balance)),
    [accounts]
  );
  const totalTitheReserved = useMemo(
    () => sumExact(accounts.map((a) => a.tithe_reserved)),
    [accounts]
  );
  const totalSavingsReserved = useMemo(
    () => sumExact(accounts.map((a) => a.savings_reserved)),
    [accounts]
  );
  const totalOtherReserved = useMemo(
    () => sumExact(accounts.map((a) => a.other_reserved)),
    [accounts]
  );

  // Resumo global dos objectivos de poupança para o painel Início
  const totalSavingsTarget = useMemo(
    () => sumExact(savingsGoals.filter((g) => g.status !== 'paused').map((g) => g.target_amount)),
    [savingsGoals]
  );
  const totalSavingsAccumulated = useMemo(
    () => sumExact(savingsGoals.map((g) => g.accumulated_amount)),
    [savingsGoals]
  );
  const totalSavingsRemaining = useMemo(
    () => Math.max(0, subtractExact(totalSavingsTarget, totalSavingsAccumulated)),
    [totalSavingsTarget, totalSavingsAccumulated]
  );
  const overallSavingsPct =
    totalSavingsTarget > 0
      ? Math.min(100, Math.round((totalSavingsAccumulated / totalSavingsTarget) * 1000) / 10)
      : 0;

  const periodTransactions = useMemo(
    () =>
      transactions.filter(
        (t) => t.transaction_date >= period.startDate && t.transaction_date <= period.endDate
      ),
    [transactions, period]
  );

  const periodIncome = useMemo(
    () => sumExact(periodTransactions.filter((t) => t.type === 'income').map((t) => t.amount)),
    [periodTransactions]
  );

  const periodExpenses = useMemo(
    () => sumExact(periodTransactions.filter((t) => t.type === 'expense').map((t) => t.amount)),
    [periodTransactions]
  );

  const chartData = useMemo(() => {
    const isSingleMonth = preset === 'current_month' || preset === 'previous_month';
    const buckets = new Map<string, { label: string; entradas: number; despesas: number }>();

    if (isSingleMonth) {
      for (let w = 1; w <= 5; w++) {
        buckets.set(`S${w}`, { label: `Sem. ${w}`, entradas: 0, despesas: 0 });
      }
      for (const tx of periodTransactions) {
        const day = Number(tx.transaction_date.slice(8, 10));
        const week = Math.min(5, Math.ceil(day / 7));
        const key = `S${week}`;
        const b = buckets.get(key)!;
        if (tx.type === 'income') b.entradas = sumExact([b.entradas, tx.amount]);
        if (tx.type === 'expense') b.despesas = sumExact([b.despesas, tx.amount]);
      }
    } else {
      const start = new Date(period.startDate + 'T00:00:00');
      const end = new Date(period.endDate + 'T00:00:00');
      const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
      while (cursor <= end) {
        const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
        buckets.set(key, {
          label: `${MONTHS_PT[cursor.getMonth()].slice(0, 3)}/${String(cursor.getFullYear()).slice(2)}`,
          entradas: 0,
          despesas: 0,
        });
        cursor.setMonth(cursor.getMonth() + 1);
      }
      for (const tx of periodTransactions) {
        const key = tx.transaction_date.slice(0, 7);
        const b = buckets.get(key);
        if (!b) continue;
        if (tx.type === 'income') b.entradas = sumExact([b.entradas, tx.amount]);
        if (tx.type === 'expense') b.despesas = sumExact([b.despesas, tx.amount]);
      }
    }

    return Array.from(buckets.values());
  }, [periodTransactions, period, preset]);

  const latestTransactions = useMemo(() => transactions.slice(0, 7), [transactions]);
  const lastRepeatable = useMemo(
    () =>
      transactions.find((t) => (t.type === 'income' || t.type === 'expense') && !t.is_transfer_fee) ??
      null,
    [transactions]
  );

  const dueRecurring = useMemo(() => {
    const today = todayISO();
    return recurringTransactions.filter((r) => r.is_active && r.next_due_date <= today);
  }, [recurringTransactions]);

  const handleConfirmRecurring = async (id: string, desc: string) => {
    setConfirmingId(id);
    try {
      await confirmRecurring(id);
      onToast(`Movimentação recorrente "${desc}" confirmada e registada.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao confirmar recorrente.');
    } finally {
      setConfirmingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Filtros de período */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPreset(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  preset === opt.id
                    ? 'bg-[#0f2544] text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Período: <strong className="text-slate-700 dark:text-slate-200">{period.label}</strong>
          </span>
        </div>

        {preset === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs">
              <label className="text-slate-500 font-medium">De:</label>
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              />
            </div>
            <div className="flex items-center gap-2 text-xs">
              <label className="text-slate-500 font-medium">Até:</label>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              />
            </div>
          </div>
        )}
      </div>

      {/* Cartões KPI Principais */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#0f2544] text-white rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-medium text-slate-300">Saldo total disponível</span>
            <Wallet className="w-4.5 h-4.5 text-sky-300" />
          </div>
          <p
            id="kpi-total-available"
            className={`text-2xl font-bold tabular-nums tracking-tight ${
              totalAvailable < 0 ? 'text-red-300' : 'text-white'
            }`}
          >
            {formatMT(totalAvailable)}
          </p>
          <div className="mt-3 pt-3 border-t border-white/15 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-slate-300">
            <span className="whitespace-nowrap">Saldo real: {formatMT(totalReal)}</span>
            <span className="whitespace-nowrap">
              Reservado: {formatMT(sumExact([totalTitheReserved, totalSavingsReserved, totalOtherReserved]))}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Entradas ({preset === 'current_month' ? 'mês actual' : period.label})
            </span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <ArrowDownLeft className="w-4 h-4" />
            </div>
          </div>
          <p
            id="kpi-period-income"
            className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400"
          >
            {formatMT(periodIncome)}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {(() => {
              const count = periodTransactions.filter((t) => t.type === 'income').length;
              return `${count} ${count === 1 ? 'registo' : 'registos'} no período`;
            })()}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Despesas ({preset === 'current_month' ? 'mês actual' : period.label})
            </span>
            <div className="w-8 h-8 rounded-lg bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center">
              <ArrowUpRight className="w-4 h-4" />
            </div>
          </div>
          <p
            id="kpi-period-expenses"
            className="text-2xl font-bold tabular-nums text-red-600 dark:text-red-400"
          >
            {formatMT(periodExpenses)}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {(() => {
              const count = periodTransactions.filter((t) => t.type === 'expense').length;
              return `${count} ${count === 1 ? 'registo' : 'registos'} (incl. taxas)`;
            })()}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Dízimo pendente
            </span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <HeartHandshake className="w-4 h-4" />
            </div>
          </div>
          <p
            id="kpi-tithe-pending"
            className="text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400"
          >
            {formatMT(titheSummary.total_pending)}
          </p>
          <div className="mt-2 flex items-center justify-between text-xs">
            <span className="text-slate-500">Entregue: {formatMT(titheSummary.total_paid)}</span>
            <button
              type="button"
              onClick={() => onNavigate('planeamento')}
              className="font-semibold text-[#0f2544] dark:text-sky-400 hover:underline cursor-pointer"
            >
              Gerir
            </button>
          </div>
        </div>
      </div>

      {/* Barra de registo rápido diário (inclui Poupança) */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        <button
          id="quick-btn-income"
          type="button"
          onClick={() => onOpenQuickAction('income')}
          className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 transition cursor-pointer"
        >
          <ArrowDownLeft className="w-4 h-4 text-emerald-600 shrink-0" />
          Nova entrada
        </button>
        <button
          id="quick-btn-expense"
          type="button"
          onClick={() => onOpenQuickAction('expense')}
          className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-red-500 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 transition cursor-pointer"
        >
          <ArrowUpRight className="w-4 h-4 text-red-600 shrink-0" />
          Nova despesa
        </button>
        <button
          id="quick-btn-transfer"
          type="button"
          onClick={() => onOpenQuickAction('transfer')}
          className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0f2544] text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 transition cursor-pointer"
        >
          <ArrowLeftRight className="w-4 h-4 text-[#0f2544] dark:text-sky-400 shrink-0" />
          Transferência
        </button>
        <button
          id="quick-btn-savings"
          type="button"
          onClick={() => onOpenQuickAction('savings')}
          className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 hover:border-emerald-500 text-xs sm:text-sm font-semibold text-emerald-800 dark:text-emerald-300 transition cursor-pointer"
        >
          <PiggyBank className="w-4 h-4 text-emerald-600 shrink-0" />
          Poupar agora
        </button>
        <button
          type="button"
          disabled={!lastRepeatable}
          onClick={() => lastRepeatable && onOpenQuickAction(undefined, lastRepeatable)}
          className="col-span-2 sm:col-span-1 flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-400 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-45 transition cursor-pointer"
        >
          <RotateCcw className="w-4 h-4 text-slate-500 shrink-0" />
          Repetir última
        </button>
      </div>

      {/* SECÇÃO LIMITE DIÁRIO E COMPROMISSOS PRÓXIMOS */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <section
          id="dashboard-daily-limit"
          className="xl:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  dailyLimit.status === 'exceeded'
                    ? 'bg-red-50 dark:bg-red-950/50 text-red-600'
                    : dailyLimit.status === 'warning'
                    ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-600'
                    : 'bg-sky-50 dark:bg-sky-950/50 text-[#0f2544] dark:text-sky-400'
                }`}
              >
                <Gauge className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-bold text-base text-slate-900 dark:text-white">
                  Limite de Gastos Diários
                </h2>
                <p className="text-xs text-slate-500">
                  {dailyLimit.daysUntilNextIncome} dia(s) até{' '}
                  <strong>{formatDateMZ(dailyLimit.nextIncomeDate)}</strong>{' '}
                  <span className="text-[11px]">
                    (
                    {dailyLimit.nextIncomeSource === 'manual'
                      ? 'data manual'
                      : dailyLimit.nextIncomeSource === 'recurring_income'
                      ? 'próxima entrada recorrente'
                      : 'estimativa fim do mês'}
                    )
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  dailyLimit.status === 'exceeded'
                    ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                    : dailyLimit.status === 'warning'
                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                }`}
              >
                {dailyLimit.status === 'exceeded'
                  ? 'Limite ultrapassado'
                  : dailyLimit.status === 'warning'
                  ? 'Atenção (80%+)'
                  : 'Dentro do limite'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setManualIncomeDate(settings?.next_expected_income_date ?? dailyLimit.nextIncomeDate);
                  setEditingNextIncomeDate((v) => !v);
                }}
                className="text-xs font-semibold text-navy-700 dark:text-sky-400 hover:underline cursor-pointer"
              >
                {editingNextIncomeDate ? 'Fechar' : 'Alterar data'}
              </button>
            </div>
          </div>

          {editingNextIncomeDate && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
              <label className="font-semibold text-slate-600 dark:text-slate-300">
                Próxima entrada prevista:
              </label>
              <input
                type="date"
                value={manualIncomeDate}
                onChange={(e) => setManualIncomeDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <button
                type="button"
                onClick={async () => {
                  await updateSettings({
                    next_expected_income_date: manualIncomeDate || null,
                  });
                  setEditingNextIncomeDate(false);
                  onToast('Data de referência do limite diário actualizada.');
                }}
                className="px-3 py-1.5 rounded-lg bg-[#0f2544] text-white font-semibold"
              >
                Guardar
              </button>
              {settings?.next_expected_income_date && (
                <button
                  type="button"
                  onClick={async () => {
                    await updateSettings({ next_expected_income_date: null });
                    setManualIncomeDate('');
                    setEditingNextIncomeDate(false);
                    onToast('Data manual removida; cálculo automático activo.');
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                >
                  Limpar
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-3">
              <span className="text-[11px] text-slate-500">Recomendado / dia</span>
              <p id="kpi-daily-limit" className="text-base sm:text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                {formatMT(dailyLimit.recommendedDailyLimit)}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-3">
              <span className="text-[11px] text-slate-500">Gasto livre hoje</span>
              <p className="text-base sm:text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                {formatMT(dailyLimit.discretionarySpentToday)}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-3">
              <span className="text-[11px] text-slate-500">Restante hoje</span>
              <p
                className={`text-base sm:text-lg font-bold tabular-nums ${
                  dailyLimit.remainingToday < 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatMT(dailyLimit.remainingToday)}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-3">
              <span className="text-[11px] text-slate-500">Média últimos 7 dias</span>
              <p className="text-base sm:text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                {formatMT(dailyLimit.avgLast7Days)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1">
            <span>
              Compromissos/despesas pendentes até {formatDateMZ(dailyLimit.nextIncomeDate)}:{' '}
              <strong className="text-slate-700 dark:text-slate-300">
                {formatMT(dailyLimit.totalPendingObligations)}
              </strong>{' '}
              (saldo livre após obrigações: {formatMT(dailyLimit.spendableTotal)})
            </span>
            <button
              type="button"
              onClick={() => onNavigate('despesas_mes')}
              className="font-semibold text-navy-700 dark:text-sky-400 hover:underline cursor-pointer"
            >
              Despesas do mês →
            </button>
          </div>
        </section>

        <section
          id="dashboard-upcoming-commitments"
          className="xl:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 flex items-center justify-center shrink-0">
                <Bell className="w-4.5 h-4.5" />
              </div>
              <div>
                <h2 className="font-bold text-sm text-slate-900 dark:text-white">
                  Próximos Compromissos
                </h2>
                <p className="text-[11px] text-slate-500">
                  Janela de {settings?.commitment_reminder_days ?? 3} dia(s) + atrasados
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('planeamento')}
              className="text-xs font-semibold text-navy-700 dark:text-sky-400 hover:underline cursor-pointer"
            >
              Calendário →
            </button>
          </div>

          {upcomingCommitments.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              Nenhum compromisso a vencer nos próximos {settings?.commitment_reminder_days ?? 3} dias.
            </p>
          ) : (
            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
              {upcomingCommitments.slice(0, 5).map((occ) => (
                <div
                  key={`${occ.commitment.id}-${occ.occurrenceDate}`}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">
                      {occ.commitment.name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {formatDateMZ(occ.occurrenceDate)}{' '}
                      {occ.effectiveStatus === 'overdue' && (
                        <span className="text-red-600 font-semibold">• Atrasado</span>
                      )}
                    </p>
                  </div>
                  <span className="font-bold tabular-nums text-slate-800 dark:text-slate-100 shrink-0">
                    {formatMT(occ.commitment.expected_amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* SECÇÃO POUPANÇAS NO DASHBOARD (Quanto poupei e quanto falta) */}
      <section
        id="dashboard-savings-section"
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center shrink-0">
              <PiggyBank className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-base text-slate-900 dark:text-white">
                As minhas poupanças e objectivos
              </h2>
              <p className="text-xs text-slate-500">
                Poupado:{' '}
                <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {formatMT(totalSavingsAccumulated)}
                </strong>{' '}
                • Falta para as metas:{' '}
                <strong className="text-slate-800 dark:text-slate-200 tabular-nums">
                  {formatMT(totalSavingsRemaining)}
                </strong>{' '}
                ({overallSavingsPct}%)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenQuickAction('savings')}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Adicionar à poupança
            </button>
            <button
              type="button"
              onClick={() => onNavigate('planeamento')}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
            >
              Ver painel <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {savingsGoals.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            Ainda não tem objectivos de poupança. Crie um novo objectivo clicando em "Adicionar à poupança".
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {[...savingsGoals]
              .sort((a, b) => {
                if (b.accumulated_amount !== a.accumulated_amount) {
                  return b.accumulated_amount - a.accumulated_amount;
                }
                const rank = (s: string) => (s === 'active' ? 0 : s === 'completed' ? 1 : 2);
                return rank(a.status) - rank(b.status);
              })
              .slice(0, 8)
              .map((goal) => {
              const dist = savingsGoalAccounts.filter((d) => d.goal_id === goal.id);
              return (
                <div
                  key={goal.id}
                  className="p-4 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm text-slate-900 dark:text-white truncate">
                          {goal.name}
                        </h3>
                        <span className="text-[11px] text-slate-500">{goal.category}</span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                          goal.status === 'completed'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : goal.status === 'paused'
                            ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            : 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300'
                        }`}
                      >
                        {SAVINGS_STATUS_LABELS[goal.status]}
                      </span>
                    </div>

                    <div className="mt-3 space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Poupado</span>
                        <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatMT(goal.accumulated_amount)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Falta</span>
                        <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                          {formatMT(goal.remaining_amount)}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden mt-1">
                        <div
                          className="h-full rounded-full bg-emerald-600 transition-all"
                          style={{ width: `${Math.min(100, goal.progress_percent)}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-[11px] text-slate-400">
                        <span>{goal.progress_percent.toFixed(0)}%</span>
                        <span className="tabular-nums">Meta: {formatMT(goal.target_amount)}</span>
                      </div>
                    </div>

                    {dist.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1">
                        {dist.map((d) => (
                          <span
                            key={d.account_id}
                            className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] text-slate-600 dark:text-slate-300 tabular-nums"
                          >
                            {d.account_name}: {formatMT(d.reserved_amount)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenQuickAction('savings', null, goal.id)}
                    className="w-full py-1.5 px-3 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900 hover:bg-emerald-600 hover:text-white hover:border-emerald-600 text-emerald-700 dark:text-emerald-400 text-xs font-semibold transition cursor-pointer"
                  >
                    + Reservar para este objectivo
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Alerta de movimentações recorrentes pendentes de confirmação */}
      {dueRecurring.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-semibold text-sm">
            <CalendarClock className="w-4.5 h-4.5 text-amber-600" />
            Movimentações recorrentes a aguardar confirmação ({dueRecurring.length})
          </div>
          <div className="space-y-2">
            {dueRecurring.map((rec) => (
              <div
                key={rec.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-xl px-3.5 py-2.5 border border-amber-200/70 dark:border-amber-900/60"
              >
                <div className="text-xs sm:text-sm">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {rec.description}
                  </span>{' '}
                  <span className="text-slate-500">
                    ({rec.type === 'income' ? 'Entrada' : 'Despesa'} •{' '}
                    {accMap.get(rec.account_id)?.name} • Previsto: {formatDateMZ(rec.next_due_date)})
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-bold tabular-nums text-sm">{formatMT(rec.amount)}</span>
                  <button
                    type="button"
                    disabled={confirmingId === rec.id}
                    onClick={() => handleConfirmRecurring(rec.id, rec.description)}
                    className="px-3 py-1.5 rounded-lg bg-[#0f2544] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {confirmingId === rec.id ? 'A registar...' : 'Confirmar'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Gráfico Comparativo + Saldo Individual de cada Carteira */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-bold text-base text-slate-900 dark:text-white">
                Entradas vs Despesas
              </h2>
              <p className="text-xs text-slate-500">Comparação financeira em {period.label}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('relatorios')}
              className="text-xs font-semibold text-[#0f2544] dark:text-sky-400 hover:underline flex items-center gap-0.5 cursor-pointer"
            >
              Ver relatórios <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 12, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${Number(v).toLocaleString('pt-MZ')}`}
                />
                <Tooltip
                  formatter={(value) => formatMT(Number(value))}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #cbd5e1',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  dataKey="entradas"
                  name="Entradas"
                  fill="#15803d"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={36}
                />
                <Bar
                  dataKey="despesas"
                  name="Despesas"
                  fill="#dc2626"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={36}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-bold text-base text-slate-900 dark:text-white">
                As suas carteiras
              </h2>
              <p className="text-xs text-slate-500">Saldo disponível vs real por conta</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('carteiras')}
              className="text-xs font-semibold text-[#0f2544] dark:text-sky-400 hover:underline flex items-center gap-0.5 cursor-pointer"
            >
              Gerir <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2.5 flex-1 overflow-y-auto max-h-64 pr-1">
            {accounts.map((acc) => (
              <div
                key={acc.id}
                onClick={() => onNavigate('carteiras')}
                className="flex items-center justify-between p-3 rounded-xl border border-slate-100 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40 transition cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0"
                    style={{ backgroundColor: acc.color }}
                  >
                    <AccountIcon type={acc.account_type} className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {acc.name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Real: {formatMT(acc.real_balance)}
                      {acc.tithe_reserved + acc.savings_reserved + acc.other_reserved > 0
                        ? ` • Res.: ${formatMT(sumExact([acc.tithe_reserved, acc.savings_reserved, acc.other_reserved]))}`
                        : ''}
                    </p>
                  </div>
                </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    {acc.tithe_reserved > 0 && (
                      <button
                        type="button"
                        data-testid={`dashboard-pay-tithe-${acc.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setTitheModalAccount(acc);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0 transition"
                      >
                        <HandCoins className="w-3 h-3" />
                        Pagar dízimo
                      </button>
                    )}
                    <div className="text-right shrink-0">
                      <p
                        className={`text-sm font-bold tabular-nums ${
                          acc.available_balance < 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {formatMT(acc.available_balance)}
                      </p>
                      <p className="text-[10px] text-slate-400 uppercase font-medium">Disponível</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
        </section>
      </div>

      {/* Resumo rápido de Empréstimos a Receber */}
      {loans.some((l) => l.remaining_amount > 0) && (
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <HandCoins className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                Empréstimos por receber:{' '}
                <span className="text-[#0f2544] dark:text-sky-300 tabular-nums">
                  {formatMT(sumExact(loans.map((l) => l.remaining_amount)))}
                </span>
              </h3>
              <p className="text-xs text-slate-500">
                {loans.filter((l) => l.remaining_amount > 0).length} empréstimo(s) pendente(s)
                {loans.filter((l) => l.status === 'overdue').length > 0
                  ? ` • ${loans.filter((l) => l.status === 'overdue').length} em atraso`
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('emprestimos')}
            className="px-3.5 py-2 rounded-xl bg-[#0f2544] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            Gerir empréstimos
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </section>
      )}

      {/* Últimas movimentações */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-bold text-base text-slate-900 dark:text-white">
              Últimas movimentações
            </h2>
            <p className="text-xs text-slate-500">
              Operações mais recentes registadas nas suas contas
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('movimentacoes')}
            className="text-xs font-semibold text-[#0f2544] dark:text-sky-400 hover:underline flex items-center gap-0.5 cursor-pointer"
          >
            Ver histórico completo <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {latestTransactions.length === 0 ? (
          <div className="text-center py-10 px-4">
            <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
              Ainda não registou nenhuma movimentação.
            </p>
            <p className="text-xs text-slate-400 mt-1 mb-4">
              Comece por registar uma entrada ou despesa usando o botão "+ Nova movimentação".
            </p>
            <button
              type="button"
              onClick={() => onOpenQuickAction('income')}
              className="px-4 py-2 rounded-xl bg-[#0f2544] text-white text-xs font-semibold cursor-pointer"
            >
              Registar primeira entrada
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {latestTransactions.map((tx) => {
              const acc = accMap.get(tx.account_id);
              const cat = tx.category_id ? catMap.get(tx.category_id) : null;
              const isIncome = tx.type === 'income';
              const isTithe = tx.type === 'tithe_payment';
              const isLoanOut = tx.type === 'loan_disbursement';
              const isLoanIn = tx.type === 'loan_repayment';
              const isPositive = isIncome || isLoanIn;

              return (
                <div key={tx.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isIncome
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600'
                          : isTithe
                          ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-600'
                          : isLoanIn
                          ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-600'
                          : isLoanOut
                          ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600'
                          : 'bg-red-50 dark:bg-red-950/50 text-red-600'
                      }`}
                    >
                      {isIncome ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : isTithe ? (
                        <HeartHandshake className="w-4 h-4" />
                      ) : isLoanIn || isLoanOut ? (
                        <HandCoins className="w-4 h-4" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {tx.description ||
                          (isIncome
                            ? 'Entrada'
                            : isTithe
                            ? 'Pagamento de Dízimo'
                            : isLoanOut
                            ? 'Empréstimo concedido'
                            : isLoanIn
                            ? 'Devolução de empréstimo'
                            : 'Despesa')}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {acc ? `${acc.name}${acc.deleted_at ? ' (Eliminada)' : ''}` : 'Conta'} •{' '}
                        {isTithe
                          ? 'Dízimo'
                          : isLoanOut
                          ? 'Empréstimo concedido'
                          : isLoanIn
                          ? 'Devolução de empréstimo'
                          : tx.is_transfer_fee
                          ? 'Despesas financeiras — Taxas de transferência'
                          : cat?.name ?? 'Geral'}{' '}
                        • {formatDateMZ(tx.transaction_date)}
                        {isIncome && tx.apply_tithe ? ' • Dízimo 10%' : ''}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`text-sm font-bold tabular-nums shrink-0 ${
                      isPositive
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : isTithe
                        ? 'text-amber-700 dark:text-amber-400'
                        : isLoanOut
                        ? 'text-indigo-700 dark:text-indigo-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatMT(isPositive ? tx.amount : -tx.amount, { showSign: true })}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <TithePaymentModal
        open={Boolean(titheModalAccount)}
        targetAccount={titheModalAccount}
        onClose={() => setTitheModalAccount(null)}
        onSuccess={(msg) => onToast(msg)}
      />
    </div>
  );
};
