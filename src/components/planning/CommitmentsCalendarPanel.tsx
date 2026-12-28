import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Plus,
  Send,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { getCommitmentsForMonth, type ProjectedCommitmentOccurrence } from '../../lib/commitments';
import { formatDateMZ, formatMT, MONTHS_PT, parseAmountInput, sumExact, todayISO, toCents } from '../../lib/money';
import type {
  CommitmentFrequency,
  CommitmentStatus,
  FinancialCommitment,
  PlannedMonthlyExpense,
} from '../../types/finance';
import { COMMITMENT_FREQUENCY_LABELS } from '../../types/finance';
import { Modal } from '../ui/Modal';

interface CommitmentsCalendarPanelProps {
  onPayPlannedExpense?: (expense: PlannedMonthlyExpense) => void;
  onNavigateMonthlyExpenses?: () => void;
}

function prevMonthOf(year: number, month: number) {
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

function nextMonthOf(year: number, month: number) {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

const WEEKDAYS_PT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

export const CommitmentsCalendarPanel: React.FC<CommitmentsCalendarPanelProps> = ({
  onPayPlannedExpense,
  onNavigateMonthlyExpenses,
}) => {
  const {
    accounts,
    allAccounts,
    categories,
    allCategories,
    commitments,
    plannedExpenses,
    settings,
    updateSettings,
    createCommitment,
    updateCommitment,
    deleteCommitment,
    sendCommitmentToPlannedExpenses,
  } = useFinance();

  const today = todayISO();
  const now = new Date();
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reminderDaysInput, setReminderDaysInput] = useState<number>(
    settings?.commitment_reminder_days ?? 3
  );

  // Modal Criar/Editar Compromisso
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FinancialCommitment | null>(null);
  const [name, setName] = useState('');
  const [amountRaw, setAmountRaw] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [dueDate, setDueDate] = useState(today);
  const [frequency, setFrequency] = useState<CommitmentFrequency>('monthly');
  const [customDays, setCustomDays] = useState('30');
  const [accountId, setAccountId] = useState('');
  const [status, setStatus] = useState<CommitmentStatus>('pending');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const expenseCategories = useMemo(() => {
    const active = categories.filter((c) => c.type === 'expense' && !c.is_system);
    if (editing?.category_id && !active.some((c) => c.id === editing.category_id)) {
      const legacy = allCategories.find((c) => c.id === editing.category_id);
      if (legacy) return [...active, legacy];
    }
    return active;
  }, [categories, allCategories, editing]);
  const categoryMap = useMemo(() => new Map(allCategories.map((c) => [c.id, c])), [allCategories]);
  const accountMap = useMemo(() => new Map(allAccounts.map((a) => [a.id, a])), [allAccounts]);

  const monthOccurrences = useMemo(
    () => getCommitmentsForMonth(commitments, plannedExpenses, selectedYear, selectedMonth, today),
    [commitments, plannedExpenses, selectedYear, selectedMonth, today]
  );

  const summary = useMemo(() => {
    const active = monthOccurrences.filter((o) => o.effectiveStatus !== 'cancelled');
    const pending = active.filter((o) => o.effectiveStatus === 'pending' || o.effectiveStatus === 'overdue');
    const paid = active.filter((o) => o.effectiveStatus === 'paid');
    const overdue = active.filter((o) => o.effectiveStatus === 'overdue');
    return {
      totalMonth: sumExact(active.map((o) => o.commitment.expected_amount)),
      totalPending: sumExact(pending.map((o) => o.commitment.expected_amount)),
      totalPaid: sumExact(paid.map((o) => o.commitment.expected_amount)),
      overdueCount: overdue.length,
    };
  }, [monthOccurrences]);

  // Grelha do calendário mensal (Segunda a Domingo)
  const calendarCells = useMemo(() => {
    const firstDay = new Date(selectedYear, selectedMonth - 1, 1);
    const totalDays = new Date(selectedYear, selectedMonth, 0).getDate();
    const startOffset = (firstDay.getDay() + 6) % 7; // 0 = Seg ... 6 = Dom
    const byDate = new Map<string, ProjectedCommitmentOccurrence[]>();
    for (const occ of monthOccurrences) {
      const list = byDate.get(occ.occurrenceDate) ?? [];
      list.push(occ);
      byDate.set(occ.occurrenceDate, list);
    }

    const cells: Array<{ day: number | null; iso?: string; items: ProjectedCommitmentOccurrence[] }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ day: null, items: [] });
    }
    for (let d = 1; d <= totalDays; d++) {
      const iso = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, iso, items: byDate.get(iso) ?? [] });
    }
    return cells;
  }, [selectedYear, selectedMonth, monthOccurrences]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setAmountRaw('');
    setCategoryId('');
    setDueDate(today);
    setFrequency('monthly');
    setCustomDays('30');
    setAccountId('');
    setStatus('pending');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (c: FinancialCommitment) => {
    setEditing(c);
    setName(c.name);
    setAmountRaw(String(c.expected_amount));
    setCategoryId(c.category_id ?? '');
    setDueDate(c.due_date);
    setFrequency(c.frequency);
    setCustomDays(String(c.custom_interval_days ?? 30));
    setAccountId(c.account_id ?? '');
    setStatus(c.status);
    setNotes(c.notes ?? '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const amount = parseAmountInput(amountRaw);
    if (!name.trim()) {
      setFeedback({ type: 'err', text: 'Indique o nome do compromisso.' });
      return;
    }
    if (!categoryId) {
      setFeedback({ type: 'err', text: 'Seleccione uma categoria para continuar.' });
      return;
    }
    if (toCents(amount) <= 0) {
      setFeedback({ type: 'err', text: 'O valor previsto deve ser positivo.' });
      return;
    }

    setSaving(true);
    try {
      const interval =
        frequency === 'custom' ? Math.max(1, Number(customDays) || 30) : null;
      if (editing) {
        await updateCommitment(editing.id, {
          name: name.trim(),
          expected_amount: amount,
          category_id: categoryId || null,
          due_date: dueDate,
          frequency,
          custom_interval_days: interval,
          account_id: accountId || null,
          status,
          notes: notes.trim(),
        });
        setFeedback({ type: 'ok', text: `Compromisso "${name.trim()}" actualizado.` });
      } else {
        await createCommitment({
          name: name.trim(),
          expected_amount: amount,
          category_id: categoryId || null,
          due_date: dueDate,
          frequency,
          custom_interval_days: interval,
          account_id: accountId || null,
          notes: notes.trim(),
        });
        setFeedback({ type: 'ok', text: `Compromisso "${name.trim()}" registado no calendário.` });
      }
      setModalOpen(false);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao guardar compromisso.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSendToMonthlyExpenses = async (occ: ProjectedCommitmentOccurrence) => {
    if (occ.linkedPlannedExpense) return;
    setBusyId(`${occ.commitment.id}-${occ.occurrenceDate}`);
    setFeedback(null);
    try {
      await sendCommitmentToPlannedExpenses({
        commitment: occ.commitment,
        year: occ.year,
        month: occ.month,
        due_date: occ.occurrenceDate,
      });
      setFeedback({
        type: 'ok',
        text: `"${occ.commitment.name}" enviado para Despesas do Mês de ${MONTHS_PT[occ.month - 1]}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao enviar para Despesas do Mês.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendAllPending = async () => {
    const toSend = monthOccurrences.filter(
      (o) =>
        !o.linkedPlannedExpense &&
        (o.effectiveStatus === 'pending' || o.effectiveStatus === 'overdue')
    );
    if (toSend.length === 0) {
      setFeedback({ type: 'ok', text: 'Todos os compromissos pendentes deste mês já estão em Despesas do Mês.' });
      return;
    }
    setBusyId('batch-send');
    try {
      let sent = 0;
      const seenCommitments = new Set<string>();
      for (const occ of toSend) {
        if (seenCommitments.has(occ.commitment.id)) continue;
        seenCommitments.add(occ.commitment.id);
        await sendCommitmentToPlannedExpenses({
          commitment: occ.commitment,
          year: occ.year,
          month: occ.month,
          due_date: occ.occurrenceDate,
        });
        sent++;
      }
      setFeedback({
        type: 'ok',
        text: `${sent} compromisso(s) enviado(s) para Despesas do Mês sem duplicações.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao enviar compromissos em lote.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveReminderDays = async () => {
    try {
      await updateSettings({ commitment_reminder_days: Math.max(0, Math.min(30, reminderDaysInput)) });
      setFeedback({ type: 'ok', text: 'Antecedência dos lembretes actualizada.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao actualizar antecedência.',
      });
    }
  };

  const prev = prevMonthOf(selectedYear, selectedMonth);
  const next = nextMonthOf(selectedYear, selectedMonth);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Calendário de Compromissos Financeiros
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Organize pagamentos recorrentes ou únicos e envie-os para Despesas do Mês sem duplicação.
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
            disabled={busyId === 'batch-send'}
            onClick={handleSendAllPending}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Send className="w-4 h-4" />
            Enviar para Despesas do mês
          </button>

          <button
            type="button"
            id="btn-add-commitment"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy-700 hover:bg-navy-800 text-white px-4 py-2 text-xs sm:text-sm font-semibold"
          >
            <Plus className="w-4 h-4" />
            Novo compromisso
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

      {/* Resumo e configuração de lembrete */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">Total no mês</p>
          <p className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {formatMT(summary.totalMonth)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">Por liquidar</p>
          <p className="text-lg font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {formatMT(summary.totalPending)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">Já liquidado</p>
          <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatMT(summary.totalPaid)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between gap-2">
          <div>
            <p className="text-xs text-slate-500 flex items-center gap-1">
              <Bell className="w-3.5 h-3.5" /> Antecedência lembrete
            </p>
            <div className="mt-1 flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                max={30}
                value={reminderDaysInput}
                onChange={(e) => setReminderDaysInput(Number(e.target.value))}
                className="w-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-xs font-semibold"
              />
              <span className="text-xs text-slate-500">dias</span>
              <button
                type="button"
                onClick={handleSaveReminderDays}
                className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-1 text-xs font-semibold hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                Guardar
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Grelha visual do calendário */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 overflow-x-auto">
        <div className="min-w-[540px]">
          <div className="grid grid-cols-7 gap-1 mb-2 text-center text-[11px] font-semibold text-slate-500">
            {WEEKDAYS_PT.map((wd) => (
              <div key={wd} className="py-1">
                {wd}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell, idx) => {
              const isToday = cell.iso === today;
              return (
                <div
                  key={idx}
                  className={`min-h-[76px] rounded-xl border p-1.5 text-xs ${
                    cell.day === null
                      ? 'border-transparent bg-slate-50/40 dark:bg-slate-950/30'
                      : isToday
                      ? 'border-navy-500 bg-navy-50/40 dark:bg-navy-950/30'
                      : 'border-slate-100 dark:border-slate-800'
                  }`}
                >
                  {cell.day !== null && (
                    <>
                      <div className="flex justify-between items-center mb-1">
                        <span
                          className={`text-[11px] font-bold ${
                            isToday ? 'text-navy-700 dark:text-navy-300' : 'text-slate-500'
                          }`}
                        >
                          {cell.day}
                        </span>
                      </div>
                      <div className="space-y-1">
                        {cell.items.slice(0, 2).map((occ) => (
                          <div
                            key={`${occ.commitment.id}-${occ.occurrenceDate}`}
                            title={`${occ.commitment.name} · ${formatMT(occ.commitment.expected_amount)}`}
                            className={`truncate rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              occ.effectiveStatus === 'paid'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                : occ.effectiveStatus === 'overdue'
                                ? 'bg-red-100 text-red-800 dark:bg-red-950/70 dark:text-red-300'
                                : occ.effectiveStatus === 'cancelled'
                                ? 'bg-slate-100 text-slate-500'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                            }`}
                          >
                            {occ.commitment.name}
                          </div>
                        ))}
                        {cell.items.length > 2 && (
                          <div className="text-[10px] text-slate-400 px-1">
                            +{cell.items.length - 2} mais
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Lista detalhada dos compromissos do mês */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
            Compromissos de {MONTHS_PT[selectedMonth - 1]} {selectedYear}
          </h3>
          {onNavigateMonthlyExpenses && (
            <button
              type="button"
              onClick={onNavigateMonthlyExpenses}
              className="text-xs font-semibold text-navy-700 dark:text-navy-300 hover:underline"
            >
              Abrir Despesas do Mês →
            </button>
          )}
        </div>

        {monthOccurrences.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-center text-sm text-slate-500">
            <CalendarIcon className="w-7 h-7 mx-auto mb-2 text-slate-400" />
            Sem compromissos agendados para este mês.
          </div>
        ) : (
          monthOccurrences.map((occ) => {
            const c = occ.commitment;
            const cat = c.category_id ? categoryMap.get(c.category_id) : undefined;
            const acc = c.account_id ? accountMap.get(c.account_id) : undefined;
            const key = `${c.id}-${occ.occurrenceDate}`;

            return (
              <div
                key={key}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">{c.name}</span>
                    <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      {COMMITMENT_FREQUENCY_LABELS[c.frequency]}
                    </span>
                    {occ.effectiveStatus === 'paid' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 px-2 py-0.5 text-[11px] font-semibold">
                        <CheckCircle2 className="w-3 h-3" /> Pago
                      </span>
                    )}
                    {occ.effectiveStatus === 'overdue' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 px-2 py-0.5 text-[11px] font-semibold">
                        <AlertCircle className="w-3 h-3" /> Em atraso
                      </span>
                    )}
                    {occ.effectiveStatus === 'pending' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 px-2 py-0.5 text-[11px] font-semibold">
                        <Clock className="w-3 h-3" /> Pendente
                      </span>
                    )}
                    {occ.linkedPlannedExpense && (
                      <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                        Em Despesas do Mês
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span>Data: {formatDateMZ(occ.occurrenceDate)}</span>
                    <span>{cat?.name ?? 'Sem categoria'}</span>
                    {acc && (
                      <span className="inline-flex items-center gap-1">
                        <Wallet className="w-3 h-3" /> {acc.name}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-slate-900 dark:text-white tabular-nums mr-2">
                    {formatMT(c.expected_amount)}
                  </span>

                  {occ.linkedPlannedExpense &&
                    occ.effectiveStatus !== 'paid' &&
                    occ.effectiveStatus !== 'cancelled' &&
                    onPayPlannedExpense && (
                      <button
                        type="button"
                        onClick={() => onPayPlannedExpense(occ.linkedPlannedExpense!)}
                        className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold"
                      >
                        Pagar
                      </button>
                    )}

                  {!occ.linkedPlannedExpense && occ.effectiveStatus !== 'cancelled' && (
                    <button
                      type="button"
                      disabled={busyId === key}
                      onClick={() => handleSendToMonthlyExpenses(occ)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Enviar p/ Despesas do mês
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => openEdit(c)}
                    title="Editar compromisso"
                    className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      if (!window.confirm(`Eliminar compromisso "${c.name}"?`)) return;
                      await deleteCommitment(c.id);
                    }}
                    title="Eliminar compromisso"
                    className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Modal Novo / Editar Compromisso */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar compromisso financeiro' : 'Novo compromisso financeiro'}
        subtitle="Pagamentos previstos como internet, rendas, mensalidades ou subscrições."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Nome *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Internet Fibra, Mensalidade, Renda..."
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
                Data de vencimento *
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
                Frequência
              </label>
              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as CommitmentFrequency)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              >
                {Object.entries(COMMITMENT_FREQUENCY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>

            {frequency === 'custom' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Intervalo (dias)
                </label>
                <input
                  type="number"
                  min={1}
                  value={customDays}
                  onChange={(e) => setCustomDays(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
            ) : (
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
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Carteira prevista
              </label>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              >
                <option value="">Qualquer carteira</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>

            {editing && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Estado
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as CommitmentStatus)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                >
                  <option value="pending">Pendente</option>
                  <option value="paid">Pago</option>
                  <option value="overdue">Atrasado</option>
                  <option value="cancelled">Cancelado</option>
                </select>
              </div>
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
              placeholder="Referência, entidade ou notas..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>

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
              {saving ? 'A guardar...' : editing ? 'Guardar alterações' : 'Guardar compromisso'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
