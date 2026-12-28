import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Edit3,
  History,
  Plus,
  Repeat,
  Trash2,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { formatDateMZ, formatMT, MONTHS_PT, parseAmountInput, subtractExact, sumExact, todayISO, toCents } from '../lib/money';
import type { PlannedMonthlyExpense, PlannedRecurrenceFreq } from '../types/finance';
import { Modal } from '../components/ui/Modal';

interface MonthlyExpensesPageProps {
  onPayPlannedExpense: (expense: PlannedMonthlyExpense) => void;
  onNavigate?: (section: 'movimentacoes' | 'planeamento') => void;
}

type FilterStatus = 'all' | 'pending' | 'partial' | 'overdue' | 'paid' | 'cancelled';

function prevMonthOf(year: number, month: number): { year: number; month: number } {
  if (month === 1) return { year: year - 1, month: 12 };
  return { year, month: month - 1 };
}

function nextMonthOf(year: number, month: number): { year: number; month: number } {
  if (month === 12) return { year: year + 1, month: 1 };
  return { year, month: month + 1 };
}

export const MonthlyExpensesPage: React.FC<MonthlyExpensesPageProps> = ({
  onPayPlannedExpense,
  onNavigate,
}) => {
  const {
    accounts,
    allAccounts,
    categories,
    allCategories,
    transactions,
    plannedExpenses,
    plannedExpensePayments,
    budgetCategories,
    monthlyBudgets,
    financialPlans,
    createPlannedExpense,
    updatePlannedExpense,
    cancelPlannedExpense,
    deletePlannedExpense,
    copyPlannedExpensesToMonth,
  } = useFinance();

  const today = todayISO();
  const initialDate = new Date();
  const [selectedYear, setSelectedYear] = useState(initialDate.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(initialDate.getMonth() + 1);
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('all');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modal Adicionar / Editar
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PlannedMonthlyExpense | null>(null);
  const [name, setName] = useState('');
  const [amountRaw, setAmountRaw] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [dueDate, setDueDate] = useState(today);
  const [plannedAccountId, setPlannedAccountId] = useState('');
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceFreq, setRecurrenceFreq] = useState<PlannedRecurrenceFreq>('monthly');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Modal Copiar do Mês Anterior
  const [copyOpen, setCopyOpen] = useState(false);
  const [copyOnlyRecurring, setCopyOnlyRecurring] = useState(false);
  const [copying, setCopying] = useState(false);

  // Modal Histórico de Pagamentos
  const [historyItem, setHistoryItem] = useState<PlannedMonthlyExpense | null>(null);

  const expenseCategories = useMemo(() => {
    const active = categories.filter((c) => c.type === 'expense' && !c.is_system);
    if (editingItem?.category_id && !active.some((c) => c.id === editingItem.category_id)) {
      const legacy = allCategories.find((c) => c.id === editingItem.category_id);
      if (legacy) return [...active, legacy];
    }
    return active;
  }, [categories, allCategories, editingItem]);
  const categoryMap = useMemo(() => new Map(allCategories.map((c) => [c.id, c])), [allCategories]);
  const accountMap = useMemo(() => new Map(allAccounts.map((a) => [a.id, a])), [allAccounts]);
  const txMap = useMemo(() => new Map(transactions.map((t) => [t.id, t])), [transactions]);

  const monthItems = useMemo(() => {
    return plannedExpenses
      .filter((pe) => pe.year === selectedYear && pe.month === selectedMonth)
      .map((pe) => {
        const effectiveOverdue =
          (pe.status === 'pending' || pe.status === 'partial') && pe.due_date < today;
        return { ...pe, effectiveOverdue };
      })
      .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.name.localeCompare(b.name));
  }, [plannedExpenses, selectedYear, selectedMonth, today]);

  const activeItems = useMemo(
    () => monthItems.filter((item) => item.status !== 'cancelled'),
    [monthItems]
  );

  const summary = useMemo(() => {
    const totalPlanned = sumExact(activeItems.map((i) => i.expected_amount));
    const totalPaid = sumExact(activeItems.map((i) => i.paid_amount));
    const totalPending = sumExact(
      activeItems
        .filter((i) => i.status === 'pending' || i.status === 'partial')
        .map((i) => Math.max(0, i.remaining_amount))
    );
    const totalOverdue = sumExact(
      activeItems
        .filter((i) => i.effectiveOverdue)
        .map((i) => Math.max(0, i.remaining_amount))
    );
    const pctExecution =
      toCents(totalPlanned) > 0
        ? Math.min(999, Math.round((toCents(totalPaid) / toCents(totalPlanned)) * 100))
        : 0;
    return { totalPlanned, totalPaid, totalPending, totalOverdue, pctExecution };
  }, [activeItems]);

  // Integração com orçamento mensal do mês seleccionado
  const budgetComparison = useMemo(() => {
    const budget = monthlyBudgets.find((b) => b.year === selectedYear && b.month === selectedMonth);
    const catsTotal = budget
      ? sumExact(
          budgetCategories
            .filter((bc) => bc.monthly_budget_id === budget.id)
            .map((bc) => bc.limit_amount)
        )
      : 0;
    const plan = financialPlans.find((p) => p.year === selectedYear && p.month === selectedMonth);
    const budgetLimit = catsTotal > 0 ? catsTotal : plan?.planned_expenses ?? 0;
    const undistributed = budgetLimit > 0 ? subtractExact(budgetLimit, summary.totalPlanned) : 0;
    return { budgetLimit, undistributed };
  }, [monthlyBudgets, budgetCategories, financialPlans, selectedYear, selectedMonth, summary.totalPlanned]);

  const filteredItems = useMemo(() => {
    return monthItems.filter((item) => {
      if (statusFilter === 'all') return true;
      if (statusFilter === 'overdue') return item.effectiveOverdue;
      return item.status === statusFilter;
    });
  }, [monthItems, statusFilter]);

  const openAddModal = () => {
    setEditingItem(null);
    setName('');
    setAmountRaw('');
    setCategoryId('');
    const defaultDay = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${
      today.startsWith(`${selectedYear}-${String(selectedMonth).padStart(2, '0')}`)
        ? today.slice(8, 10)
        : '05'
    }`;
    setDueDate(defaultDay);
    setPlannedAccountId('');
    setIsRecurring(false);
    setRecurrenceFreq('monthly');
    setNotes('');
    setFormOpen(true);
  };

  const openEditModal = (item: PlannedMonthlyExpense) => {
    setEditingItem(item);
    setName(item.name);
    setAmountRaw(String(item.expected_amount));
    setCategoryId(item.category_id ?? '');
    setDueDate(item.due_date);
    setPlannedAccountId(item.planned_account_id ?? '');
    setIsRecurring(item.is_recurring);
    setRecurrenceFreq(item.recurrence_frequency);
    setNotes(item.notes ?? '');
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const expectedAmount = parseAmountInput(amountRaw);
    if (!name.trim()) {
      setFeedback({ type: 'err', text: 'Indique o nome ou descrição da despesa.' });
      return;
    }
    if (!categoryId) {
      setFeedback({ type: 'err', text: 'Seleccione uma categoria para continuar.' });
      return;
    }
    if (toCents(expectedAmount) <= 0) {
      setFeedback({ type: 'err', text: 'O valor previsto deve ser maior que zero.' });
      return;
    }
    if (editingItem && toCents(expectedAmount) < toCents(editingItem.paid_amount)) {
      setFeedback({
        type: 'err',
        text: `O valor previsto não pode ser inferior ao montante já pago (${formatMT(editingItem.paid_amount)}).`,
      });
      return;
    }

    setSubmitting(true);
    try {
      if (editingItem) {
        await updatePlannedExpense(editingItem.id, {
          name: name.trim(),
          expected_amount: expectedAmount,
          category_id: categoryId || null,
          due_date: dueDate,
          planned_account_id: plannedAccountId || null,
          is_recurring: isRecurring,
          recurrence_frequency: recurrenceFreq,
          notes: notes.trim(),
        });
        setFeedback({ type: 'ok', text: `Despesa "${name.trim()}" actualizada.` });
      } else {
        await createPlannedExpense({
          year: selectedYear,
          month: selectedMonth,
          name: name.trim(),
          expected_amount: expectedAmount,
          category_id: categoryId || null,
          due_date: dueDate,
          planned_account_id: plannedAccountId || null,
          is_recurring: isRecurring,
          recurrence_frequency: recurrenceFreq,
          notes: notes.trim(),
        });
        setFeedback({ type: 'ok', text: `Despesa planeada "${name.trim()}" adicionada a ${MONTHS_PT[selectedMonth - 1]}.` });
      }
      setFormOpen(false);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível guardar a despesa planeada.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelPlanned = async (item: PlannedMonthlyExpense) => {
    setFeedback(null);
    if (
      !window.confirm(
        item.paid_amount > 0
          ? `Cancelar a despesa planeada "${item.name}"? Os pagamentos reais já registados (${formatMT(item.paid_amount)}) permanecerão intactos no histórico.`
          : `Cancelar a despesa planeada "${item.name}"?`
      )
    ) {
      return;
    }
    try {
      await cancelPlannedExpense(item.id);
      setFeedback({ type: 'ok', text: `Despesa "${item.name}" cancelada.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao cancelar despesa.',
      });
    }
  };

  const handleDeletePlanned = async (item: PlannedMonthlyExpense) => {
    setFeedback(null);
    if (item.paid_amount > 0) {
      setFeedback({
        type: 'err',
        text: 'Esta despesa já possui pagamentos reais associados. Para anular um pagamento, utilize o estorno em Movimentações.',
      });
      return;
    }
    if (!window.confirm(`Eliminar definitivamente a despesa planeada "${item.name}"?`)) return;
    try {
      await deletePlannedExpense(item.id);
      setFeedback({ type: 'ok', text: `Despesa "${item.name}" eliminada.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao eliminar despesa.',
      });
    }
  };

  const prev = prevMonthOf(selectedYear, selectedMonth);
  const next = nextMonthOf(selectedYear, selectedMonth);

  const handleCopyFromPrevious = async () => {
    setCopying(true);
    setFeedback(null);
    try {
      const copiedCount = await copyPlannedExpensesToMonth({
        from_year: prev.year,
        from_month: prev.month,
        to_year: selectedYear,
        to_month: selectedMonth,
        only_recurring: copyOnlyRecurring,
      });
      setCopyOpen(false);
      setFeedback({
        type: 'ok',
        text:
          copiedCount > 0
            ? `${copiedCount} despesa(s) copiada(s) de ${MONTHS_PT[prev.month - 1]} ${prev.year} sem duplicar pagamentos.`
            : `Nenhuma despesa nova encontrada em ${MONTHS_PT[prev.month - 1]} ${prev.year} para copiar.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao copiar despesas do mês anterior.',
      });
    } finally {
      setCopying(false);
    }
  };

  const historyPayments = useMemo(() => {
    if (!historyItem) return [];
    return plannedExpensePayments.filter((p) => p.planned_expense_id === historyItem.id);
  }, [historyItem, plannedExpensePayments]);

  return (
    <div className="space-y-6">
      {/* Cabeçalho e navegação mensal */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            Despesas do Mês
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Planeie as despesas previstas e pague de forma total ou parcelada sem duplicar registos.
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
            <span className="px-3 text-sm font-semibold text-slate-800 dark:text-slate-100 min-w-[140px] text-center">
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
            id="btn-copy-prev-month-expenses"
            onClick={() => setCopyOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Copy className="w-4 h-4" />
            Copiar de {MONTHS_PT[prev.month - 1]}
          </button>

          <button
            type="button"
            id="btn-add-planned-expense"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy-700 hover:bg-navy-800 text-white px-4 py-2 text-xs sm:text-sm font-semibold shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Adicionar despesa
          </button>
        </div>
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

      {/* Indicadores do mês */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total planeado</p>
          <p className="mt-1 text-lg sm:text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatMT(summary.totalPlanned)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {activeItems.length} {activeItems.length === 1 ? 'despesa activa' : 'despesas activas'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total pago</p>
          <p className="mt-1 text-lg sm:text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatMT(summary.totalPaid)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Saídas reais registadas
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total pendente</p>
          <p className="mt-1 text-lg sm:text-xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {formatMT(summary.totalPending)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Compromissos por liquidar
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total atrasado</p>
          <p
            className={`mt-1 text-lg sm:text-xl font-bold tabular-nums ${
              summary.totalOverdue > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-slate-700 dark:text-slate-300'
            }`}
          >
            {formatMT(summary.totalOverdue)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Vencimento ultrapassado
          </p>
        </div>

        <div className="col-span-2 lg:col-span-1 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Execução do mês</p>
          <p className="mt-1 text-lg sm:text-xl font-bold text-navy-700 dark:text-navy-300 tabular-nums">
            {summary.pctExecution}%
          </p>
          <div className="mt-2 h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${Math.min(100, summary.pctExecution)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Ligação com orçamento mensal */}
      {budgetComparison.budgetLimit > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs sm:text-sm">
          <div className="space-y-0.5">
            <p className="font-semibold text-slate-800 dark:text-slate-100">
              Integração com Orçamento Mensal de {MONTHS_PT[selectedMonth - 1]}
            </p>
            <p className="text-slate-600 dark:text-slate-400">
              Orçamento para despesas: <strong>{formatMT(budgetComparison.budgetLimit)}</strong> ·
              Planeado aqui: <strong>{formatMT(summary.totalPlanned)}</strong> ·{' '}
              {budgetComparison.undistributed >= 0 ? (
                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                  Ainda não distribuído: {formatMT(budgetComparison.undistributed)}
                </span>
              ) : (
                <span className="text-red-600 dark:text-red-400 font-medium">
                  Excede o orçamento em {formatMT(Math.abs(budgetComparison.undistributed))}
                </span>
              )}
            </p>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('planeamento')}
              className="text-xs font-semibold text-navy-700 dark:text-navy-300 hover:underline self-start sm:self-center"
            >
              Ver orçamento →
            </button>
          )}
        </div>
      )}

      {/* Filtros de estado */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'all', label: 'Todas' },
            { id: 'pending', label: 'Pendentes' },
            { id: 'partial', label: 'Parcialmente pagas' },
            { id: 'overdue', label: 'Atrasadas' },
            { id: 'paid', label: 'Pagas' },
            { id: 'cancelled', label: 'Canceladas' },
          ] as Array<{ id: FilterStatus; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusFilter(tab.id)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              statusFilter === tab.id
                ? 'bg-navy-700 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Lista de despesas planeadas */}
      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center">
          <Calendar className="w-8 h-8 mx-auto text-slate-400 mb-2" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Sem despesas planeadas nesta vista
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Adicione despesas previstas para {MONTHS_PT[selectedMonth - 1]} {selectedYear} ou copie do mês anterior.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => {
            const cat = item.category_id ? categoryMap.get(item.category_id) : undefined;
            const acc = item.planned_account_id ? accountMap.get(item.planned_account_id) : undefined;
            const pctPaid =
              toCents(item.expected_amount) > 0
                ? Math.min(100, Math.round((toCents(item.paid_amount) / toCents(item.expected_amount)) * 100))
                : 0;
            const canPay = item.status === 'pending' || item.status === 'partial';

            const statusBadge =
              item.status === 'paid'
                ? {
                    text: 'Pago',
                    cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
                    icon: CheckCircle2,
                  }
                : item.status === 'cancelled'
                ? {
                    text: 'Cancelado',
                    cls: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
                    icon: XCircle,
                  }
                : item.effectiveOverdue
                ? {
                    text: item.status === 'partial' ? 'Parcial · Atrasado' : 'Atrasado',
                    cls: 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300',
                    icon: AlertTriangle,
                  }
                : item.status === 'partial'
                ? {
                    text: 'Parcialmente pago',
                    cls: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
                    icon: Clock,
                  }
                : {
                    text: 'Pendente',
                    cls: 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
                    icon: Clock,
                  };
            const StatusIcon = statusBadge.icon;

            return (
              <div
                key={item.id}
                className={`rounded-2xl border bg-white dark:bg-slate-900 p-4 transition ${
                  item.status === 'cancelled'
                    ? 'border-slate-200 dark:border-slate-800 opacity-65'
                    : 'border-slate-200 dark:border-slate-800 shadow-xs'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                        {item.name}
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusBadge.cls}`}
                      >
                        <StatusIcon className="w-3 h-3" />
                        {statusBadge.text}
                      </span>
                      {item.is_recurring && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                          <Repeat className="w-3 h-3" />
                          Recorrente
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>{cat?.name ?? 'Sem categoria'}</span>
                      <span>Vencimento: {formatDateMZ(item.due_date)}</span>
                      {acc && (
                        <span className="inline-flex items-center gap-1">
                          <Wallet className="w-3 h-3" />
                          Prevista: {acc.name}
                        </span>
                      )}
                      {item.notes && <span className="italic">"{item.notes}"</span>}
                    </div>

                    {/* Progresso para despesas parciais / pagas */}
                    {(item.paid_amount > 0 || item.status === 'partial') && (
                      <div className="pt-1 max-w-md">
                        <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300 mb-1 tabular-nums">
                          <span>Pago: {formatMT(item.paid_amount)}</span>
                          <span>
                            {item.remaining_amount > 0
                              ? `Falta: ${formatMT(item.remaining_amount)}`
                              : 'Liquidado'}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              item.status === 'paid' ? 'bg-emerald-500' : 'bg-amber-500'
                            }`}
                            style={{ width: `${pctPaid}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-end gap-2 sm:gap-3 shrink-0">
                    <div className="text-left sm:text-right mr-1">
                      <p className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                        {formatMT(item.expected_amount)}
                      </p>
                      {item.paid_amount > 0 && item.remaining_amount > 0 && (
                        <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                          Pendente: {formatMT(item.remaining_amount)}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {canPay && (
                        <button
                          type="button"
                          onClick={() => onPayPlannedExpense(item)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs sm:text-sm font-semibold shadow-xs transition"
                        >
                          Pagar
                        </button>
                      )}

                      {item.paid_amount > 0 && (
                        <button
                          type="button"
                          onClick={() => setHistoryItem(item)}
                          title="Histórico de pagamentos"
                          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <History className="w-4 h-4" />
                        </button>
                      )}

                      {item.status !== 'cancelled' && item.status !== 'paid' && (
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          title="Editar despesa planeada"
                          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      )}

                      {item.status !== 'cancelled' && item.status !== 'paid' && (
                        <button
                          type="button"
                          onClick={() => handleCancelPlanned(item)}
                          title="Cancelar despesa planeada"
                          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                        >
                          <XCircle className="w-4 h-4" />
                        </button>
                      )}

                      {item.paid_amount === 0 && (
                        <button
                          type="button"
                          onClick={() => handleDeletePlanned(item)}
                          title="Eliminar despesa planeada"
                          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Adicionar / Editar despesa planeada */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingItem ? 'Editar despesa planeada' : 'Adicionar despesa planeada'}
        subtitle={`${MONTHS_PT[selectedMonth - 1]} ${selectedYear} — Planeamento antes do gasto`}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Nome ou descrição *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Internet, Renda, Alimentação..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Valor previsto (MT) *
              </label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={amountRaw}
                onChange={(e) => setAmountRaw(e.target.value)}
                placeholder="1500"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Data prevista *
              </label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Categoria *
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              >
                <option value="">-- Seleccione uma categoria --</option>
                {expenseCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Carteira prevista (opcional)
              </label>
              <select
                value={plannedAccountId}
                onChange={(e) => setPlannedAccountId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              >
                <option value="">Escolher ao pagar</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({formatMT(a.available_balance)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={isRecurring}
                onChange={(e) => setIsRecurring(e.target.checked)}
                className="rounded border-slate-300"
              />
              Despesa recorrente (facilita a cópia mensal)
            </label>
            {isRecurring && (
              <select
                value={recurrenceFreq}
                onChange={(e) => setRecurrenceFreq(e.target.value as PlannedRecurrenceFreq)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs"
              >
                <option value="monthly">Mensal</option>
                <option value="weekly">Semanal</option>
                <option value="annual">Anual</option>
              </select>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Observações
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Detalhes opcionais..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-navy-700 hover:bg-navy-800 text-white px-5 py-2 text-sm font-semibold disabled:opacity-50"
            >
              {submitting ? 'A guardar...' : editingItem ? 'Guardar alterações' : 'Adicionar despesa'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Copiar do mês anterior */}
      <Modal
        open={copyOpen}
        onClose={() => setCopyOpen(false)}
        title={`Copiar despesas de ${MONTHS_PT[prev.month - 1]} ${prev.year}`}
        subtitle={`Serão criados novos registos pendentes em ${MONTHS_PT[selectedMonth - 1]} ${selectedYear} sem copiar pagamentos antigos.`}
      >
        <div className="space-y-4">
          <label className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={copyOnlyRecurring}
              onChange={(e) => setCopyOnlyRecurring(e.target.checked)}
              className="mt-0.5 rounded border-slate-300"
            />
            <span>Copiar apenas despesas marcadas como recorrentes</span>
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCopyOpen(false)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={copying}
              onClick={handleCopyFromPrevious}
              className="rounded-xl bg-navy-700 hover:bg-navy-800 text-white px-5 py-2 text-sm font-semibold disabled:opacity-50"
            >
              {copying ? 'A copiar...' : 'Confirmar cópia'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal Histórico de Pagamentos */}
      <Modal
        open={!!historyItem}
        onClose={() => setHistoryItem(null)}
        title={historyItem ? `Pagamentos de ${historyItem.name}` : 'Histórico de pagamentos'}
        subtitle={
          historyItem
            ? `Previsto: ${formatMT(historyItem.expected_amount)} · Pago: ${formatMT(
                historyItem.paid_amount
              )}`
            : undefined
        }
      >
        <div className="space-y-3">
          {historyPayments.length === 0 ? (
            <p className="text-sm text-slate-500">Ainda não existem pagamentos registados.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {historyPayments.map((p) => {
                const tx = txMap.get(p.transaction_id);
                const acc = tx ? accountMap.get(tx.account_id) : undefined;
                return (
                  <div key={p.id} className="py-2.5 flex items-center justify-between text-sm">
                    <div>
                      <p className="font-semibold text-slate-800 dark:text-slate-100">
                        {acc?.name ?? 'Carteira'} · {formatDateMZ(p.payment_date)}
                      </p>
                      <p className="text-xs text-slate-500">
                        Movimentação #{p.transaction_id.slice(0, 8)}
                      </p>
                    </div>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatMT(p.amount)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs text-slate-600 dark:text-slate-300">
            Para anular ou corrigir um pagamento real, aceda a{' '}
            {onNavigate ? (
              <button
                type="button"
                onClick={() => {
                  setHistoryItem(null);
                  onNavigate('movimentacoes');
                }}
                className="font-semibold text-navy-700 dark:text-navy-300 underline"
              >
                Movimentações
              </button>
            ) : (
              <strong>Movimentações</strong>
            )}{' '}
            e elimine ou edite a movimentação correspondente; o saldo pendente será recalculado automaticamente.
          </div>
        </div>
      </Modal>
    </div>
  );
};
