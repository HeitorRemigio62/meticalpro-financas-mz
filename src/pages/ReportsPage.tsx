import React, { useMemo, useState } from 'react';
import { FileDown, FileSpreadsheet, FileText } from 'lucide-react';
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
import {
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
    categories,
    transactions,
    transfers,
    titheSummary,
    titheReservations,
    tithePayments,
    savingsAllocations,
  } = useFinance();
  const { profile, user } = useAuth();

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

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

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

    // Saldo disponível base acumulado ANTES do início do período
    const initialSum = sumExact(accounts.map((a) => a.initial_balance));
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

    let runningReal = subtractExact(sumExact([initialSum, preIncome]), sumExact([preExpenses, preTitheOut]));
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

      runningReal = subtractExact(sumExact([runningReal, mInc]), sumExact([mExp, mTithePaid]));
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
    accounts,
    categories,
    transactions: filteredTx,
    transfers: filteredTransfers,
    titheSummary,
    totals,
  };

  return (
    <div className="space-y-6">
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
    </div>
  );
};
