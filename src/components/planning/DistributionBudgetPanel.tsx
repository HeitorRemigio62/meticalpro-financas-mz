import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Info, Layers, Plus, Star, Trash2 } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { formatMT, MONTHS_PT, parseAmountInput, subtractExact, sumExact, toCents } from '../../lib/money';
import type { DistributionMode, IncomeDistributionTemplate } from '../../types/finance';
import { Modal } from '../ui/Modal';

function prevMonthOf(year: number, month: number) {
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

function nextMonthOf(year: number, month: number) {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

export const DistributionBudgetPanel: React.FC = () => {
  const {
    transactions,
    categories,
    tithePayments,
    savingsAllocations,
    savingsGoals,
    distributionTemplates,
    incomeDistributions,
    plannedExpenses,
    saveDistributionTemplate,
    deleteDistributionTemplate,
  } = useFinance();

  const now = new Date();
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modal Criar / Editar Modelo de Distribuição
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTpl, setEditingTpl] = useState<IncomeDistributionTemplate | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplMode, setTplMode] = useState<DistributionMode>('percentage');
  const [titheVal, setTitheVal] = useState('10');
  const [expensesVal, setExpensesVal] = useState('45');
  const [savingsVal, setSavingsVal] = useState('20');
  const [investmentsVal, setInvestmentsVal] = useState('10');
  const [freeVal, setFreeVal] = useState('15');
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);

  const monthKey = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;

  const comparison = useMemo(() => {
    const monthTx = transactions.filter((t) => t.transaction_date.startsWith(monthKey));
    const monthIncomeIds = new Set(
      monthTx.filter((t) => t.type === 'income').map((t) => t.id)
    );
    const monthDistributions = incomeDistributions.filter((d) =>
      monthIncomeIds.has(d.transaction_id)
    );

    const plannedTithe = sumExact(monthDistributions.map((d) => d.tithe_planned));
    const plannedExpensesBucket = sumExact(monthDistributions.map((d) => d.expenses_planned));
    const plannedSavings = sumExact(monthDistributions.map((d) => d.savings_planned));
    const plannedInvestments = sumExact(monthDistributions.map((d) => d.investments_planned));
    const plannedFree = sumExact(monthDistributions.map((d) => d.free_planned));

    // Realizado a partir das movimentações reais (sem dupla contagem)
    const investmentGoalIds = new Set(
      savingsGoals
        .filter((g) => g.category.toLowerCase().includes('invest') || g.name.toLowerCase().includes('invest'))
        .map((g) => g.id)
    );
    const investmentCategoryIds = new Set(
      categories.filter((c) => c.name.toLowerCase().includes('invest')).map((c) => c.id)
    );

    const realTithe = sumExact(
      tithePayments.filter((p) => p.payment_date.startsWith(monthKey)).map((p) => p.amount)
    );
    const realExpenses = sumExact(
      monthTx.filter((t) => t.type === 'expense').map((t) => t.amount)
    );
    const monthDeposits = savingsAllocations.filter(
      (a) => a.allocation_type === 'deposit' && a.allocation_date.startsWith(monthKey)
    );
    const realSavings = sumExact(
      monthDeposits.filter((a) => !investmentGoalIds.has(a.goal_id)).map((a) => a.amount)
    );
    const realInvestments = sumExact([
      ...monthDeposits.filter((a) => investmentGoalIds.has(a.goal_id)).map((a) => a.amount),
      ...monthTx
        .filter((t) => t.type === 'expense' && t.category_id && investmentCategoryIds.has(t.category_id))
        .map((t) => t.amount),
    ]);

    const totalDistributedIncome = sumExact([
      plannedTithe,
      plannedExpensesBucket,
      plannedSavings,
      plannedInvestments,
      plannedFree,
    ]);
    const totalRealIncome = sumExact(monthTx.filter((t) => t.type === 'income').map((t) => t.amount));
    const totalRealOutflow = sumExact([realTithe, realExpenses, realSavings, realInvestments]);
    const realFree = Math.max(0, subtractExact(totalRealIncome, totalRealOutflow));

    // Integração com Despesas do mês (planeado vs já pago para evitar dupla contagem)
    const monthlyPlannedItems = plannedExpenses.filter(
      (pe) => pe.year === selectedYear && pe.month === selectedMonth && pe.status !== 'cancelled'
    );
    const plannedMonthlyListTotal = sumExact(monthlyPlannedItems.map((pe) => pe.expected_amount));

    const rows = [
      {
        id: 'tithe',
        label: 'Dízimo',
        planned: plannedTithe,
        realized: realTithe,
        note: 'Entregas reais de dízimo no mês',
      },
      {
        id: 'expenses',
        label: 'Despesas mensais',
        planned: plannedExpensesBucket,
        realized: realExpenses,
        note:
          plannedMonthlyListTotal > 0
            ? `Lista Despesas do mês: ${formatMT(plannedMonthlyListTotal)}`
            : 'Despesas reais registadas no mês',
      },
      {
        id: 'savings',
        label: 'Poupanças',
        planned: plannedSavings,
        realized: realSavings,
        note: 'Contribuições reais para objectivos e cofres',
      },
      {
        id: 'investments',
        label: 'Investimentos',
        planned: plannedInvestments,
        realized: realInvestments,
        note: 'Aportes em objectivos/categorias de investimento',
      },
      {
        id: 'free',
        label: 'Dinheiro livre',
        planned: plannedFree,
        realized: realFree,
        note: 'Rendimento do mês ainda livre após alocações e gastos',
      },
    ];

    return {
      distributionCount: monthDistributions.length,
      totalDistributedIncome,
      totalRealIncome,
      rows,
    };
  }, [
    transactions,
    categories,
    tithePayments,
    savingsAllocations,
    savingsGoals,
    incomeDistributions,
    plannedExpenses,
    monthKey,
    selectedYear,
    selectedMonth,
  ]);

  const openNewTemplate = () => {
    setEditingTpl(null);
    setTplName('');
    setTplMode('percentage');
    setTitheVal('10');
    setExpensesVal('45');
    setSavingsVal('20');
    setInvestmentsVal('10');
    setFreeVal('15');
    setIsDefault(false);
    setModalOpen(true);
  };

  const openEditTemplate = (tpl: IncomeDistributionTemplate) => {
    setEditingTpl(tpl);
    setTplName(tpl.name);
    setTplMode(tpl.mode);
    setTitheVal(String(tpl.tithe_value));
    setExpensesVal(String(tpl.expenses_value));
    setSavingsVal(String(tpl.savings_value));
    setInvestmentsVal(String(tpl.investments_value));
    setFreeVal(String(tpl.free_value));
    setIsDefault(tpl.is_default);
    setModalOpen(true);
  };

  const templateSum = useMemo(() => {
    return sumExact([
      parseAmountInput(titheVal),
      parseAmountInput(expensesVal),
      parseAmountInput(savingsVal),
      parseAmountInput(investmentsVal),
      parseAmountInput(freeVal),
    ]);
  }, [titheVal, expensesVal, savingsVal, investmentsVal, freeVal]);

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!tplName.trim()) {
      setFeedback({ type: 'err', text: 'Indique um nome para o modelo de distribuição.' });
      return;
    }
    if (tplMode === 'percentage' && toCents(templateSum) !== 10000) {
      setFeedback({
        type: 'err',
        text: `Em modo percentual, a soma dos 5 itens deve ser exactamente 100% (actual: ${templateSum}%).`,
      });
      return;
    }

    setSaving(true);
    try {
      await saveDistributionTemplate({
        id: editingTpl?.id,
        name: tplName.trim(),
        mode: tplMode,
        tithe_value: parseAmountInput(titheVal),
        expenses_value: parseAmountInput(expensesVal),
        savings_value: parseAmountInput(savingsVal),
        investments_value: parseAmountInput(investmentsVal),
        free_value: parseAmountInput(freeVal),
        is_default: isDefault,
      });
      setModalOpen(false);
      setFeedback({ type: 'ok', text: `Modelo "${tplName.trim()}" guardado com sucesso.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao guardar modelo de distribuição.',
      });
    } finally {
      setSaving(false);
    }
  };

  const prev = prevMonthOf(selectedYear, selectedMonth);
  const next = nextMonthOf(selectedYear, selectedMonth);

  return (
    <div className="space-y-6">
      {/* Cabeçalho e selector mensal */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Orçamento Mensal & Distribuição Automática
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Configure modelos de distribuição de rendimento e compare o planeado com as operações reais.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1">
            <button
              type="button"
              onClick={() => {
                setSelectedYear(prev.year);
                setSelectedMonth(prev.month);
              }}
              aria-label="Mês anterior"
              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 text-sm font-semibold text-slate-800 dark:text-slate-100 min-w-[135px] text-center">
              {MONTHS_PT[selectedMonth - 1]} {selectedYear}
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedYear(next.year);
                setSelectedMonth(next.month);
              }}
              aria-label="Próximo mês"
              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            id="btn-new-distribution-template"
            onClick={openNewTemplate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy-700 hover:bg-navy-800 text-white px-4 py-2 text-xs sm:text-sm font-semibold"
          >
            <Plus className="w-4 h-4" />
            Novo modelo
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 px-4 py-3 text-xs sm:text-sm text-blue-800 dark:text-blue-200 flex items-start gap-2">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <span>
          A distribuição das entradas serve apenas como guia de planeamento — não gera despesas,
          transferências nem movimentações duplicadas automaticamente. Quando confirmar gastos ou
          poupanças reais, o painel abaixo actualiza automaticamente.
        </span>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`rounded-xl px-4 py-3 text-sm font-medium ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
              : 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Comparação Planeado vs Realizado */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Planeado nas entradas vs Realizado ({MONTHS_PT[selectedMonth - 1]} {selectedYear})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {comparison.distributionCount} entrada(s) distribuída(s) · Total distribuído:{' '}
              <strong>{formatMT(comparison.totalDistributedIncome)}</strong> · Entradas reais do mês:{' '}
              <strong>{formatMT(comparison.totalRealIncome)}</strong>
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {comparison.rows.map((row) => {
            const diff = subtractExact(row.planned, row.realized);
            const pct =
              toCents(row.planned) > 0
                ? Math.min(999, Math.round((toCents(row.realized) / toCents(row.planned)) * 100))
                : 0;
            const isOver = row.id === 'expenses' && toCents(row.realized) > toCents(row.planned) && toCents(row.planned) > 0;

            return (
              <div
                key={row.id}
                className="rounded-xl border border-slate-100 dark:border-slate-800 p-3.5 space-y-2"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div>
                    <span className="font-bold text-sm text-slate-900 dark:text-white">
                      {row.label}
                    </span>
                    <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400">
                      {row.note}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                    <span className="text-slate-500 dark:text-slate-400">
                      Planeado: <strong className="text-slate-800 dark:text-slate-200">{formatMT(row.planned)}</strong>
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      Realizado: <strong className="text-emerald-600 dark:text-emerald-400">{formatMT(row.realized)}</strong>
                    </span>
                    <span
                      className={`font-semibold ${
                        isOver
                          ? 'text-red-600 dark:text-red-400'
                          : diff >= 0
                          ? 'text-navy-700 dark:text-navy-300'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {diff >= 0 ? `Restante: ${formatMT(diff)}` : `Excedente: ${formatMT(Math.abs(diff))}`}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        isOver ? 'bg-red-500' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 w-10 text-right tabular-nums">
                    {pct}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Modelos guardados */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-navy-700 dark:text-navy-300" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Modelos de distribuição guardados
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {distributionTemplates.map((tpl) => {
            const unit = tpl.mode === 'percentage' ? '%' : ' MT';
            return (
              <div
                key={tpl.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-bold text-slate-900 dark:text-white">{tpl.name}</h4>
                      {tpl.is_default && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 px-2 py-0.5 text-[10px] font-semibold">
                          <Star className="w-3 h-3" /> Predefinido
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      Modo: {tpl.mode === 'percentage' ? 'Percentagens (%)' : 'Valores fixos (MT)'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditTemplate(tpl)}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(`Eliminar o modelo "${tpl.name}"?`)) return;
                        await deleteDistributionTemplate(tpl.id);
                      }}
                      title="Eliminar modelo"
                      className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-5 gap-1.5 text-center text-[11px]">
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 p-1.5">
                    <div className="text-slate-400">Dízimo</div>
                    <div className="font-bold text-slate-800 dark:text-slate-200">
                      {tpl.tithe_value}{unit}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 p-1.5">
                    <div className="text-slate-400">Despesas</div>
                    <div className="font-bold text-slate-800 dark:text-slate-200">
                      {tpl.expenses_value}{unit}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 p-1.5">
                    <div className="text-slate-400">Poupanças</div>
                    <div className="font-bold text-slate-800 dark:text-slate-200">
                      {tpl.savings_value}{unit}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 p-1.5">
                    <div className="text-slate-400">Invest.</div>
                    <div className="font-bold text-slate-800 dark:text-slate-200">
                      {tpl.investments_value}{unit}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 p-1.5">
                    <div className="text-slate-400">Livre</div>
                    <div className="font-bold text-slate-800 dark:text-slate-200">
                      {tpl.free_value}{unit}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Modal Modelo de Distribuição */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingTpl ? 'Editar modelo de distribuição' : 'Novo modelo de distribuição'}
        subtitle="Aplicado automaticamente ao registar novas entradas."
      >
        <form onSubmit={handleSaveTemplate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Nome do modelo *
              </label>
              <input
                type="text"
                required
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder="Ex: Padrão Mensal, Conservador..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Modo
              </label>
              <select
                value={tplMode}
                onChange={(e) => setTplMode(e.target.value as DistributionMode)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              >
                <option value="percent">Percentagens (%)</option>
                <option value="fixed">Valores fixos (MT)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Dízimo {tplMode === 'percentage' ? '(%)' : '(MT)'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={titheVal}
                onChange={(e) => setTitheVal(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Despesas {tplMode === 'percentage' ? '(%)' : '(MT)'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={expensesVal}
                onChange={(e) => setExpensesVal(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Poupanças {tplMode === 'percentage' ? '(%)' : '(MT)'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={savingsVal}
                onChange={(e) => setSavingsVal(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Investimentos {tplMode === 'percentage' ? '(%)' : '(MT)'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={investmentsVal}
                onChange={(e) => setInvestmentsVal(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Dinheiro livre {tplMode === 'percentage' ? '(%)' : '(MT)'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={freeVal}
                onChange={(e) => setFreeVal(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div
            className={`rounded-xl px-3 py-2 text-xs font-semibold ${
              tplMode === 'percentage' && toCents(templateSum) !== 10000
                ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
            }`}
          >
            Soma actual: {tplMode === 'percentage' ? `${templateSum}% (deve totalizar 100%)` : formatMT(templateSum)}
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="rounded border-slate-300"
            />
            Definir como modelo predefinido
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-navy-700 hover:bg-navy-800 text-white px-5 py-2 text-sm font-semibold disabled:opacity-50"
            >
              {saving ? 'A guardar...' : 'Guardar modelo'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
