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
import {
  formatDateMZ,
  formatMT,
  getPeriodRange,
  MONTHS_PT,
  sumExact,
  todayISO,
  type PeriodPreset,
} from '../lib/money';
import type {
  AccountType,
  AppSection,
  QuickActionType,
  TransactionRecord,
} from '../types/finance';

interface DashboardPageProps {
  onNavigate: (section: AppSection) => void;
  onOpenQuickAction: (type?: QuickActionType, repeatFrom?: TransactionRecord | null) => void;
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
    categories,
    transactions,
    titheSummary,
    recurringTransactions,
    confirmRecurring,
  } = useFinance();

  const [preset, setPreset] = useState<PeriodPreset>('current_month');
  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [customEnd, setCustomEnd] = useState<string>(() => todayISO());
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const period = useMemo(
    () => getPeriodRange(preset, customStart, customEnd),
    [preset, customStart, customEnd]
  );

  const accMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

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

  // Dados para gráfico comparativo Entradas vs Despesas (por mês ou por dia se mês único)
  const chartData = useMemo(() => {
    const isSingleMonth = preset === 'current_month' || preset === 'previous_month';
    const buckets = new Map<string, { label: string; entradas: number; despesas: number }>();

    if (isSingleMonth) {
      // Agrupar em semanas do mês (Sem 1..5)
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
      // Agrupar por mês YYYY-MM dentro do intervalo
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
    () => transactions.find((t) => (t.type === 'income' || t.type === 'expense') && !t.is_transfer_fee) ?? null,
    [transactions]
  );

  // Recorrentes pendentes de confirmação até hoje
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
      {/* Filtros de período + Atalhos rápidos */}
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
        {/* 1. Saldo total disponível */}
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
              Reservado: {formatMT(sumExact([totalTitheReserved, totalSavingsReserved]))}
            </span>
          </div>
        </div>

        {/* 2. Total de entradas do período */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Entradas ({preset === 'current_month' ? 'mês actual' : period.label})
            </span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <ArrowDownLeft className="w-4 h-4" />
            </div>
          </div>
          <p id="kpi-period-income" className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatMT(periodIncome)}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {(() => {
              const count = periodTransactions.filter((t) => t.type === 'income').length;
              return `${count} ${count === 1 ? 'registo' : 'registos'} no período`;
            })()}
          </p>
        </div>

        {/* 3. Total de despesas do período */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Despesas ({preset === 'current_month' ? 'mês actual' : period.label})
            </span>
            <div className="w-8 h-8 rounded-lg bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center">
              <ArrowUpRight className="w-4 h-4" />
            </div>
          </div>
          <p id="kpi-period-expenses" className="text-2xl font-bold tabular-nums text-red-600 dark:text-red-400">
            {formatMT(periodExpenses)}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {(() => {
              const count = periodTransactions.filter((t) => t.type === 'expense').length;
              return `${count} ${count === 1 ? 'registo' : 'registos'} (incl. taxas)`;
            })()}
          </p>
        </div>

        {/* 4. Dízimo pendente */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Dízimo pendente
            </span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <HeartHandshake className="w-4 h-4" />
            </div>
          </div>
          <p id="kpi-tithe-pending" className="text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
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

      {/* Barra de registo rápido diário */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <button
          id="quick-btn-income"
          type="button"
          onClick={() => onOpenQuickAction('income')}
          className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 text-sm font-semibold text-slate-800 dark:text-slate-100 transition cursor-pointer"
        >
          <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
          Nova entrada
        </button>
        <button
          id="quick-btn-expense"
          type="button"
          onClick={() => onOpenQuickAction('expense')}
          className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-red-500 text-sm font-semibold text-slate-800 dark:text-slate-100 transition cursor-pointer"
        >
          <ArrowUpRight className="w-4 h-4 text-red-600" />
          Nova despesa
        </button>
        <button
          id="quick-btn-transfer"
          type="button"
          onClick={() => onOpenQuickAction('transfer')}
          className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0f2544] text-sm font-semibold text-slate-800 dark:text-slate-100 transition cursor-pointer"
        >
          <ArrowLeftRight className="w-4 h-4 text-[#0f2544] dark:text-sky-400" />
          Transferência
        </button>
        <button
          type="button"
          disabled={!lastRepeatable}
          onClick={() => lastRepeatable && onOpenQuickAction(undefined, lastRepeatable)}
          className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-400 text-sm font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-45 transition cursor-pointer"
        >
          <RotateCcw className="w-4 h-4 text-slate-500" />
          Repetir última
        </button>
      </div>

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
                    ({rec.type === 'income' ? 'Entrada' : 'Despesa'} • {accMap.get(rec.account_id)?.name} • Previsto: {formatDateMZ(rec.next_due_date)})
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-bold tabular-nums text-sm">
                    {formatMT(rec.amount)}
                  </span>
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
        {/* Gráfico Entradas vs Despesas */}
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
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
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
                <Bar dataKey="entradas" name="Entradas" fill="#15803d" radius={[6, 6, 0, 0]} maxBarSize={36} />
                <Bar dataKey="despesas" name="Despesas" fill="#dc2626" radius={[6, 6, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Saldo individual das carteiras */}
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
                      {acc.tithe_reserved + acc.savings_reserved > 0
                        ? ` • Res.: ${formatMT(sumExact([acc.tithe_reserved, acc.savings_reserved]))}`
                        : ''}
                    </p>
                  </div>
                </div>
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
            ))}
          </div>
        </section>
      </div>

      {/* Últimas movimentações */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-bold text-base text-slate-900 dark:text-white">
              Últimas movimentações
            </h2>
            <p className="text-xs text-slate-500">Operações mais recentes registadas nas suas contas</p>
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

              return (
                <div
                  key={tx.id}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isIncome
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600'
                          : isTithe
                          ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-600'
                          : 'bg-red-50 dark:bg-red-950/50 text-red-600'
                      }`}
                    >
                      {isIncome ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : isTithe ? (
                        <HeartHandshake className="w-4 h-4" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {tx.description || (isIncome ? 'Entrada' : isTithe ? 'Pagamento de Dízimo' : 'Despesa')}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {acc?.name ?? 'Conta'} • {isTithe ? 'Dízimo' : cat?.name ?? 'Geral'} •{' '}
                        {formatDateMZ(tx.transaction_date)}
                        {isIncome && tx.apply_tithe ? ' • Dízimo 10%' : ''}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`text-sm font-bold tabular-nums shrink-0 ${
                      isIncome
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : isTithe
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatMT(isIncome ? tx.amount : -tx.amount, { showSign: true })}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
