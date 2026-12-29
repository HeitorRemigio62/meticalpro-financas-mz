import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileDown,
  FileSpreadsheet,
  FileText,
  Info,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { useFinance } from '../context/FinanceContext';
import { useAuth } from '../context/AuthContext';
import { generateMonthlyDiagnostic } from '../lib/monthlyDiagnostic';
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
  exportReportToCSV,
  exportReportToPDF,
  exportReportToXLSX,
} from '../utils/exportReports';

interface ReportsPageProps {
  onToast: (msg: string) => void;
}

const CHART_COLORS = [
  '#0f2544',
  '#1d4ed8',
  '#0f766e',
  '#15803d',
  '#d97706',
  '#dc2626',
  '#0284c7',
  '#475569',
];

export const ReportsPage: React.FC<ReportsPageProps> = ({ onToast }) => {
  const {
    accounts,
    allAccounts,
    allCategories,
    transactions,
    transfers,
    titheSummary,
    titheReservations,
    tithePayments,
    savingsAllocations,
    savingsGoals,
    monthlyBudgets,
    budgetCategories,
    financialPlans,
    incomeDistributions,
    plannedExpenses,
    commitments,
    loans,
  } = useFinance();
  const { profile, user } = useAuth();

  const now = new Date();
  const [reportTab, setReportTab] = useState<'overview' | 'diagnostic'>('overview');
  const [diagYear, setDiagYear] = useState(now.getFullYear());
  const [diagMonth, setDiagMonth] = useState(now.getMonth() + 1);

  const diagnostic = useMemo(
    () =>
      generateMonthlyDiagnostic({
        year: diagYear,
        month: diagMonth,
        accounts: allAccounts,
        categories: allCategories,
        transactions,
        tithePayments,
        savingsGoals,
        savingsAllocations,
        monthlyBudgets,
        budgetCategories,
        financialPlans,
        incomeDistributions,
        plannedExpenses,
        commitments,
      }),
    [
      diagYear,
      diagMonth,
      allAccounts,
      allCategories,
      transactions,
      tithePayments,
      savingsGoals,
      savingsAllocations,
      monthlyBudgets,
      budgetCategories,
      financialPlans,
      incomeDistributions,
      plannedExpenses,
      commitments,
    ]
  );

  const [preset, setPreset] = useState<PeriodPreset>('last_6_months');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-01-01`;
  });
  const [customEnd, setCustomEnd] = useState(() => todayISO());

  const period = useMemo(
    () => getPeriodRange(preset, customStart, customEnd),
    [preset, customStart, customEnd]
  );

  const catMap = useMemo(() => new Map(allCategories.map((c) => [c.id, c])), [allCategories]);
  const accMap = useMemo(() => new Map(allAccounts.map((a) => [a.id, a])), [allAccounts]);

  const filteredTx = useMemo(
    () =>
      transactions.filter(
        (t) => t.transaction_date >= period.startDate && t.transaction_date <= period.endDate
      ),
    [transactions, period]
  );

  const filteredTransfers = useMemo(
    () =>
      transfers.filter(
        (tr) => tr.transfer_date >= period.startDate && tr.transfer_date <= period.endDate
      ),
    [transfers, period]
  );

  const totals = useMemo(() => {
    const income = sumExact(filteredTx.filter((t) => t.type === 'income').map((t) => t.amount));
    const expenses = sumExact(filteredTx.filter((t) => t.type === 'expense').map((t) => t.amount));
    const tithePaid = sumExact(
      filteredTx.filter((t) => t.type === 'tithe_payment').map((t) => t.amount)
    );
    const totalReal = sumExact(accounts.map((a) => a.real_balance));
    const totalAvailable = sumExact(accounts.map((a) => a.available_balance));
    return {
      income,
      expenses,
      tithePaid,
      netFlow: subtractExact(income, sumExact([expenses, tithePaid])),
      totalReal,
      totalAvailable,
    };
  }, [filteredTx, accounts]);

  // 1. Série mensal: Entradas, Despesas, Poupanças, Dízimo, Evolução do Saldo Disponível
  const monthlySeries = useMemo(() => {
    const start = new Date(period.startDate + 'T00:00:00');
    const end = new Date(period.endDate + 'T00:00:00');
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    const months: Array<{
      key: string;
      label: string;
      entradas: number;
      despesas: number;
      poupanca: number;
      dizimoReservado: number;
      dizimoEntregue: number;
      saldoDisponivel: number;
    }> = [];

    // Saldo disponível base acumulado ANTES do início do período (inclui histórico de carteiras eliminadas)
    const initialSum = sumExact(allAccounts.map((a) => a.initial_balance));
    const preIncome = sumExact(
      transactions
        .filter((t) => t.type === 'income' && t.transaction_date < period.startDate)
        .map((t) => t.amount)
    );
    const preExpenses = sumExact(
      transactions
        .filter((t) => t.type === 'expense' && t.transaction_date < period.startDate)
        .map((t) => t.amount)
    );
    const preTitheOut = sumExact(
      transactions
        .filter((t) => t.type === 'tithe_payment' && t.transaction_date < period.startDate)
        .map((t) => t.amount)
    );
    const preSav = sumExact(
      savingsAllocations
        .filter(
          (s) =>
            s.allocation_date < period.startDate &&
            (s.allocation_type === 'deposit' || s.allocation_type === 'withdrawal')
        )
        .map((s) => (s.allocation_type === 'deposit' ? s.amount : -s.amount))
    );
    const preTitheRes = sumExact(
      titheReservations
        .filter((r) => r.status === 'active' && r.created_at.slice(0, 10) < period.startDate)
        .map((r) => r.reserved_amount)
    );

    const preLoanOut = sumExact(
      transactions
        .filter((t) => t.type === 'loan_disbursement' && t.transaction_date < period.startDate)
        .map((t) => t.amount)
    );
    const preLoanIn = sumExact(
      transactions
        .filter((t) => t.type === 'loan_repayment' && t.transaction_date < period.startDate)
        .map((t) => t.amount)
    );

    let runningReal = subtractExact(
      sumExact([initialSum, preIncome, preLoanIn]),
      sumExact([preExpenses, preTitheOut, preLoanOut])
    );
    let runningSav = Math.max(0, preSav);
    let runningTitheNet = Math.max(0, subtractExact(preTitheRes, preTitheOut));

    while (cursor <= end) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
      const label = `${MONTHS_PT[cursor.getMonth()].slice(0, 3)}/${String(cursor.getFullYear()).slice(2)}`;

      const mInc = sumExact(
        filteredTx
          .filter((t) => t.type === 'income' && t.transaction_date.startsWith(key))
          .map((t) => t.amount)
      );
      const mExp = sumExact(
        filteredTx
          .filter((t) => t.type === 'expense' && t.transaction_date.startsWith(key))
          .map((t) => t.amount)
      );
      const mLoanOut = sumExact(
        filteredTx
          .filter((t) => t.type === 'loan_disbursement' && t.transaction_date.startsWith(key))
          .map((t) => t.amount)
      );
      const mLoanIn = sumExact(
        filteredTx
          .filter((t) => t.type === 'loan_repayment' && t.transaction_date.startsWith(key))
          .map((t) => t.amount)
      );
      const mTithePaid = sumExact(
        tithePayments
          .filter((p) => p.payment_date.startsWith(key))
          .map((p) => p.amount)
      );
      const mTitheRes = sumExact(
        filteredTx
          .filter((t) => t.type === 'income' && t.apply_tithe && t.transaction_date.startsWith(key))
          .map((t) => Math.round(t.amount * 10) / 100)
      );
      const mSav = sumExact(
        savingsAllocations
          .filter(
            (s) =>
              s.allocation_date.startsWith(key) &&
              (s.allocation_type === 'deposit' || s.allocation_type === 'withdrawal')
          )
          .map((s) => (s.allocation_type === 'deposit' ? s.amount : -s.amount))
      );

      runningReal = subtractExact(
        sumExact([runningReal, mInc, mLoanIn]),
        sumExact([mExp, mTithePaid, mLoanOut])
      );
      runningSav = Math.max(0, sumExact([runningSav, mSav]));
      runningTitheNet = Math.max(0, subtractExact(sumExact([runningTitheNet, mTitheRes]), mTithePaid));
      const avail = subtractExact(runningReal, sumExact([runningSav, runningTitheNet]));

      months.push({
        key,
        label,
        entradas: mInc,
        despesas: mExp,
        poupanca: runningSav,
        dizimoReservado: mTitheRes,
        dizimoEntregue: mTithePaid,
        saldoDisponivel: avail,
      });
      cursor.setMonth(cursor.getMonth() + 1);
    }

    return months;
  }, [accounts, transactions, filteredTx, titheReservations, tithePayments, savingsAllocations, period]);

  // 2. Despesas por categoria (incluindo "Despesas financeiras — Taxas de transferência")
  const expensesByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of filteredTx) {
      if (t.type !== 'expense') continue;
      const name = t.is_transfer_fee
        ? 'Despesas financeiras — Taxas de transferência'
        : t.category_id
        ? catMap.get(t.category_id)?.name ?? 'Outros'
        : 'Outros';
      map.set(name, sumExact([map.get(name) ?? 0, t.amount]));
    }
    return Array.from(map.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [filteredTx, catMap]);

  // 2b. Despesas financeiras — Taxas de transferência (por período, por mês e por carteira)
  const transferFeesReport = useMemo(() => {
    const feeTxs = filteredTx.filter((t) => t.type === 'expense' && t.is_transfer_fee);
    const totalFees = sumExact(feeTxs.map((t) => t.amount));

    const byWalletMap = new Map<string, number>();
    const byMonthMap = new Map<string, number>();
    for (const t of feeTxs) {
      const wName = accMap.get(t.account_id)?.name ?? 'Carteira';
      byWalletMap.set(wName, sumExact([byWalletMap.get(wName) ?? 0, t.amount]));

      const mKey = t.transaction_date.slice(0, 7);
      byMonthMap.set(mKey, sumExact([byMonthMap.get(mKey) ?? 0, t.amount]));
    }

    const byWallet = Array.from(byWalletMap.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);

    const byMonth = Array.from(byMonthMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => {
        const [y, m] = key.split('-');
        const label = `${MONTHS_PT[Number(m) - 1]?.slice(0, 3) ?? m}/${y.slice(2)}`;
        return { label, value };
      });

    return { totalFees, count: feeTxs.length, byWallet, byMonth };
  }, [filteredTx, accMap]);

  // 3. Rendimentos por origem
  const incomeByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of filteredTx) {
      if (t.type !== 'income') continue;
      const name = t.category_id ? catMap.get(t.category_id)?.name ?? 'Outros' : 'Outros';
      map.set(name, sumExact([map.get(name) ?? 0, t.amount]));
    }
    return Array.from(map.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [filteredTx, catMap]);

  // 4. Despesas por conta
  const expensesByAccount = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of filteredTx) {
      if (t.type !== 'expense') continue;
      const name = accMap.get(t.account_id)?.name ?? 'Conta';
      map.set(name, sumExact([map.get(name) ?? 0, t.amount]));
    }
    return Array.from(map.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [filteredTx, accMap]);

  const exportPayload = {
    periodLabel: period.label,
    userName: profile?.full_name || user?.email || 'Utilizador',
    accounts: allAccounts,
    categories: allCategories,
    transactions: filteredTx,
    transfers: filteredTransfers,
    titheSummary,
    totals,
  };

  return (
    <div className="space-y-6">
      {/* Alternador entre Relatórios e Diagnóstico Financeiro Mensal */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
          <button
            id="tab-reports-overview"
            type="button"
            onClick={() => setReportTab('overview')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
              reportTab === 'overview'
                ? 'bg-[#0f2544] text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            Visão Geral & Exportação
          </button>
          <button
            id="tab-reports-diagnostic"
            type="button"
            onClick={() => setReportTab('diagnostic')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
              reportTab === 'diagnostic'
                ? 'bg-[#0f2544] text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Activity className="w-4 h-4" />
            Diagnóstico Mensal
          </button>
        </div>

        {reportTab === 'diagnostic' && (
          <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1">
            <button
              type="button"
              onClick={() => {
                if (diagMonth === 1) {
                  setDiagYear((y) => y - 1);
                  setDiagMonth(12);
                } else {
                  setDiagMonth((m) => m - 1);
                }
              }}
              aria-label="Mês anterior"
              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 min-w-[135px] text-center">
              {MONTHS_PT[diagMonth - 1]} {diagYear}
            </span>
            <button
              type="button"
              onClick={() => {
                if (diagMonth === 12) {
                  setDiagYear((y) => y + 1);
                  setDiagMonth(1);
                } else {
                  setDiagMonth((m) => m + 1);
                }
              }}
              aria-label="Próximo mês"
              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {reportTab === 'overview' && (
        <>
          {/* Barra de período e exportação */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'current_month', label: 'Mês actual' },
              { id: 'previous_month', label: 'Mês anterior' },
              { id: 'last_3_months', label: '3 meses' },
              { id: 'last_6_months', label: '6 meses' },
              { id: 'current_year', label: 'Ano actual' },
              { id: 'custom', label: 'Personalizado' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPreset(opt.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                preset === opt.id
                  ? 'bg-[#0f2544] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {opt.label}
            </button>
          ))}

          {preset === 'custom' && (
            <div className="flex items-center gap-2 ml-2">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              />
              <span className="text-xs text-slate-400">a</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            id="btn-export-pdf"
            type="button"
            onClick={() => {
              exportReportToPDF(exportPayload);
              onToast('Relatório PDF exportado com sucesso.');
            }}
            className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            Exportar PDF
          </button>
          <button
            id="btn-export-xlsx"
            type="button"
            onClick={() => {
              exportReportToXLSX(exportPayload);
              onToast('Relatório Excel (XLSX) exportado com sucesso.');
            }}
            className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Exportar Excel
          </button>
          <button
            id="btn-export-csv"
            type="button"
            onClick={() => {
              exportReportToCSV(exportPayload);
              onToast('Ficheiro CSV exportado com sucesso.');
            }}
            className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            Exportar CSV
          </button>
        </div>
      </div>

      {/* KPIs do período */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <span className="text-xs text-slate-500">Entradas no período</span>
          <p className="text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {formatMT(totals.income)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <span className="text-xs text-slate-500">Despesas no período</span>
          <p className="text-xl font-bold tabular-nums text-red-600 dark:text-red-400 mt-1">
            {formatMT(totals.expenses)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <span className="text-xs text-slate-500">Dízimo entregue no período</span>
          <p className="text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400 mt-1">
            {formatMT(totals.tithePaid)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <span className="text-xs text-slate-500">Fluxo líquido</span>
          <p
            className={`text-xl font-bold tabular-nums mt-1 ${
              totals.netFlow >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'
            }`}
          >
            {formatMT(totals.netFlow, { showSign: true })}
          </p>
        </div>
      </div>

      {loans.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="font-bold text-sm text-slate-900 dark:text-white">
              Empréstimos Concedidos e Devoluções (Separado de Entradas e Despesas)
            </h2>
            <span className="text-[11px] text-slate-500">{period.label}</span>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
              <span className="text-slate-500 block">Emprestado no período</span>
              <span className="font-bold text-sm text-indigo-700 dark:text-indigo-400 tabular-nums">
                {formatMT(
                  sumExact(
                    filteredTx
                      .filter((t) => t.type === 'loan_disbursement')
                      .map((t) => t.amount)
                  )
                )}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
              <span className="text-slate-500 block">Devolvido no período</span>
              <span className="font-bold text-sm text-teal-700 dark:text-teal-400 tabular-nums">
                {formatMT(
                  sumExact(
                    filteredTx
                      .filter((t) => t.type === 'loan_repayment')
                      .map((t) => t.amount)
                  )
                )}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
              <span className="text-slate-500 block">Global por receber</span>
              <span className="font-bold text-sm text-[#0f2544] dark:text-sky-300 tabular-nums">
                {formatMT(sumExact(loans.map((l) => l.remaining_amount)))}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
              <span className="text-slate-500 block">Empréstimos em atraso</span>
              <span className="font-bold text-sm text-red-600 dark:text-red-400 tabular-nums">
                {loans.filter((l) => l.status === 'overdue').length} (
                {formatMT(
                  sumExact(
                    loans.filter((l) => l.status === 'overdue').map((l) => l.remaining_amount)
                  )
                )}
                )
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Gráficos principais */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Entradas vs Despesas mensais */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="font-bold text-sm mb-1">Comparação: Entradas vs Despesas</h2>
          <p className="text-xs text-slate-500 mb-4">{period.label}</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(v) => formatMT(Number(v))} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="entradas" name="Entradas" fill="#15803d" radius={[5, 5, 0, 0]} />
                <Bar dataKey="despesas" name="Despesas" fill="#dc2626" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* 2. Evolução do saldo disponível */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="font-bold text-sm mb-1">Evolução do Saldo Disponível</h2>
          <p className="text-xs text-slate-500 mb-4">Saldo livre após despesas e reservas</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(v) => formatMT(Number(v))} />
                <Area
                  type="monotone"
                  dataKey="saldoDisponivel"
                  name="Saldo disponível"
                  stroke="#0f2544"
                  fill="#0f2544"
                  fillOpacity={0.14}
                  strokeWidth={2.5}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* 3. Despesas por categoria */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="font-bold text-sm mb-1">Despesas por Categoria</h2>
          <p className="text-xs text-slate-500 mb-4">Onde o seu dinheiro está a ser gasto</p>
          {expensesByCategory.length === 0 ? (
            <p className="text-xs text-slate-400 py-16 text-center">Sem despesas no período.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={expensesByCategory}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={42}
                      outerRadius={78}
                    >
                      {expensesByCategory.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v) => formatMT(Number(v))} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2 text-xs max-h-52 overflow-y-auto">
                {expensesByCategory.map((item, idx) => (
                  <div key={item.name} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                      />
                      <span className="truncate">{item.name}</span>
                    </div>
                    <span className="font-bold tabular-nums shrink-0">{formatMT(item.value)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 4. Rendimentos por origem */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="font-bold text-sm mb-1">Rendimentos por Origem</h2>
          <p className="text-xs text-slate-500 mb-4">De onde vem o dinheiro recebido</p>
          {incomeByCategory.length === 0 ? (
            <p className="text-xs text-slate-400 py-16 text-center">Sem entradas no período.</p>
          ) : (
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={incomeByCategory} layout="vertical" margin={{ left: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis dataKey="name" type="category" width={110} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip formatter={(v) => formatMT(Number(v))} />
                  <Bar dataKey="value" name="Rendimento" fill="#0f766e" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* 5. Despesas por conta */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="font-bold text-sm mb-1">Despesas por Carteira / Conta</h2>
          <p className="text-xs text-slate-500 mb-4">Saídas por conta de origem (inclui taxas)</p>
          {expensesByAccount.length === 0 ? (
            <p className="text-xs text-slate-400 py-16 text-center">Sem despesas no período.</p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={expensesByAccount}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip formatter={(v) => formatMT(Number(v))} />
                  <Bar dataKey="value" name="Despesas" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* 6. Evolução do Dízimo e Poupanças */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="font-bold text-sm mb-1">Evolução do Dízimo & Poupanças</h2>
          <p className="text-xs text-slate-500 mb-4">Dízimo reservado vs entregue e poupança acumulada</p>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(v) => formatMT(Number(v))} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="dizimoReservado" name="Dízimo reservado" fill="#d97706" radius={[4, 4, 0, 0]} />
                <Bar dataKey="dizimoEntregue" name="Dízimo entregue" fill="#15803d" radius={[4, 4, 0, 0]} />
                <Bar dataKey="poupanca" name="Poupança acum." fill="#0284c7" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Secção específica: Despesas financeiras — Taxas de transferência */}
      <section
        id="report-transfer-fees"
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-base text-slate-900 dark:text-white">
              Despesas financeiras — Taxas de transferência
            </h2>
            <p className="text-xs text-slate-500">
              Total pago por mês, no período ({period.label}) e por carteira de origem
            </p>
          </div>
          <div className="text-right">
            <span className="text-xs text-slate-500 block">Total de taxas no período</span>
            <span className="text-lg font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {formatMT(transferFeesReport.totalFees)} ({transferFeesReport.count}{' '}
              {transferFeesReport.count === 1 ? 'taxa' : 'taxas'})
            </span>
          </div>
        </div>

        {transferFeesReport.totalFees === 0 ? (
          <p className="text-xs text-slate-400 py-6 text-center">
            Nenhuma taxa de transferência cobrada no período seleccionado.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">
                Taxas por carteira de origem
              </h3>
              <div className="space-y-2 text-xs">
                {transferFeesReport.byWallet.map((w) => (
                  <div
                    key={w.name}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-100 dark:border-slate-800"
                  >
                    <span className="font-semibold">{w.name}</span>
                    <span className="font-bold tabular-nums text-amber-700 dark:text-amber-400">
                      {formatMT(w.value)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">
                Taxas por mês
              </h3>
              <div className="space-y-2 text-xs">
                {transferFeesReport.byMonth.map((m) => (
                  <div
                    key={m.label}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-100 dark:border-slate-800"
                  >
                    <span className="font-semibold">{m.label}</span>
                    <span className="font-bold tabular-nums text-amber-700 dark:text-amber-400">
                      {formatMT(m.value)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>
        </>
      )}

      {reportTab === 'diagnostic' && (
        <div id="monthly-diagnostic-panel" className="space-y-6">
          {/* 4.1 Resumo Financeiro */}
          <section className="space-y-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Resumo Financeiro — {diagnostic.monthLabel}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
              {[
                { label: 'Entradas', val: diagnostic.summary.totalIncome, cls: 'text-emerald-700 dark:text-emerald-400' },
                { label: 'Despesas', val: diagnostic.summary.totalExpenses, cls: 'text-red-600 dark:text-red-400' },
                { label: 'Poupado no mês', val: diagnostic.summary.totalSaved, cls: 'text-sky-700 dark:text-sky-400' },
                { label: 'Dízimo reservado', val: diagnostic.summary.totalTitheReserved, cls: 'text-amber-700 dark:text-amber-400' },
                { label: 'Dízimo entregue', val: diagnostic.summary.totalTithePaid, cls: 'text-emerald-700 dark:text-emerald-400' },
                { label: 'Taxas de envio', val: diagnostic.summary.totalTransferFees, cls: 'text-amber-700 dark:text-amber-400' },
                { label: 'Saldo disponível', val: diagnostic.summary.endOfMonthAvailable, cls: 'text-slate-900 dark:text-white' },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5"
                >
                  <p className="text-[11px] text-slate-500">{kpi.label}</p>
                  <p className={`text-sm sm:text-base font-bold tabular-nums mt-1 ${kpi.cls}`}>
                    {formatMT(kpi.val)}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* 4.4 Interpretação automática baseada em dados reais */}
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">
              Interpretação e Tendências ({diagnostic.monthLabel})
            </h3>
            <div className="space-y-2">
              {diagnostic.insights.map((ins, i) => {
                const Icon =
                  ins.severity === 'positive'
                    ? CheckCircle2
                    : ins.severity === 'warning'
                    ? AlertTriangle
                    : Info;
                const tone =
                  ins.severity === 'positive'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : ins.severity === 'warning'
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                    : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200';

                return (
                  <div
                    key={i}
                    className={`rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm flex items-start gap-2.5 ${tone}`}
                  >
                    <Icon className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{ins.text}</span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 4.2 Análise de Despesas */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  Análise de Despesas vs Mês Anterior
                </h3>
                {diagnostic.expensesAnalysis.expensesChangePct !== null && (
                  <span
                    className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                      diagnostic.expensesAnalysis.expensesChangePct > 0
                        ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    }`}
                  >
                    {diagnostic.expensesAnalysis.expensesChangePct > 0 ? '+' : ''}
                    {diagnostic.expensesAnalysis.expensesChangePct}% vs anterior
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-3">
                  <span className="text-slate-500">Planeado (Despesas do mês)</span>
                  <p className="font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {formatMT(diagnostic.expensesAnalysis.plannedExpensesTotal)}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-3">
                  <span className="text-slate-500">Realizado (Total despesas)</span>
                  <p className="font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {formatMT(diagnostic.expensesAnalysis.realExpensesTotal)}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-3">
                  <span className="text-slate-500">Compromissos pagos</span>
                  <p className="font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {diagnostic.expensesAnalysis.commitmentsPaidCount}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-3">
                  <span className="text-slate-500">Compromissos pendentes</span>
                  <p className="font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                    {diagnostic.expensesAnalysis.commitmentsPendingCount}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-500 uppercase">
                  Maiores categorias de despesa
                </h4>
                {diagnostic.expensesAnalysis.topCategories.length === 0 ? (
                  <p className="text-xs text-slate-400">Sem despesas registadas neste mês.</p>
                ) : (
                  diagnostic.expensesAnalysis.topCategories.map((c) => (
                    <div
                      key={c.name}
                      className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0"
                    >
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{c.name}</span>
                      <div className="flex items-center gap-2 tabular-nums">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {formatMT(c.current)}
                        </span>
                        {c.diffPct !== null && (
                          <span
                            className={`text-[11px] font-semibold ${
                              c.diffPct > 0 ? 'text-red-600' : 'text-emerald-600'
                            }`}
                          >
                            ({c.diffPct > 0 ? '+' : ''}
                            {c.diffPct}%)
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-2">
                  Despesas Mais Frequentes
                </h3>
                {diagnostic.expensesAnalysis.mostFrequent.length === 0 ? (
                  <p className="text-xs text-slate-400">Sem dados neste mês.</p>
                ) : (
                  <div className="space-y-1.5">
                    {diagnostic.expensesAnalysis.mostFrequent.map((f) => (
                      <div key={f.label} className="flex items-center justify-between text-xs">
                        <span className="text-slate-700 dark:text-slate-200 truncate">
                          {f.label}{' '}
                          <span className="text-slate-400">({f.count}x)</span>
                        </span>
                        <span className="font-bold tabular-nums">{formatMT(f.total)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-2">
                  Despesas de Maior Valor
                </h3>
                {diagnostic.expensesAnalysis.largestExpenses.length === 0 ? (
                  <p className="text-xs text-slate-400">Sem dados neste mês.</p>
                ) : (
                  <div className="space-y-1.5">
                    {diagnostic.expensesAnalysis.largestExpenses.map((le, i) => (
                      <div key={i} className="flex items-center justify-between text-xs">
                        <span className="text-slate-700 dark:text-slate-200 truncate">
                          {le.description}{' '}
                          <span className="text-slate-400">
                            ({le.category} · {formatDateMZ(le.date)})
                          </span>
                        </span>
                        <span className="font-bold tabular-nums text-red-600 dark:text-red-400 shrink-0 ml-2">
                          {formatMT(le.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* 4.3 Análise de Poupanças */}
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                Análise de Poupanças e Objectivos
              </h3>
              <span className="text-xs text-slate-500">
                Realizado no mês:{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">
                  {formatMT(diagnostic.savingsAnalysis.realMonthlyTotal)}
                </strong>{' '}
                · Planeado:{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {formatMT(diagnostic.savingsAnalysis.plannedMonthlyTotal)}
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 uppercase">
                  Objectivos com contribuições no mês ({diagnostic.savingsAnalysis.goalsWithContributions.length})
                </h4>
                {diagnostic.savingsAnalysis.goalsWithContributions.length === 0 ? (
                  <p className="text-xs text-slate-400">Nenhum objectivo recebeu depósitos neste mês.</p>
                ) : (
                  diagnostic.savingsAnalysis.goalsWithContributions.map((g) => (
                    <div
                      key={g.name}
                      className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-3 flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">{g.name}</p>
                        <p className="text-slate-500">
                          Progresso global: {g.progress}%
                          {g.plannedMonthly > 0 && ` · Meta mensal: ${formatMT(g.plannedMonthly)}`}
                        </p>
                      </div>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        +{formatMT(g.amount)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-amber-700 dark:text-amber-400 uppercase">
                  Objectivos sem contribuições no mês ({diagnostic.savingsAnalysis.goalsWithoutContributions.length})
                </h4>
                {diagnostic.savingsAnalysis.goalsWithoutContributions.length === 0 ? (
                  <p className="text-xs text-slate-400">Todos os objectivos activos receberam aportes.</p>
                ) : (
                  diagnostic.savingsAnalysis.goalsWithoutContributions.map((g) => (
                    <div
                      key={g.name}
                      className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-3 flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">{g.name}</p>
                        <p className="text-slate-500">Progresso global: {g.progress}%</p>
                      </div>
                      {g.plannedMonthly > 0 && (
                        <span className="text-amber-600 font-semibold tabular-nums">
                          Previsto: {formatMT(g.plannedMonthly)}
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

