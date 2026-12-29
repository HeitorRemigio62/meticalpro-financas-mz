import React, { useMemo, useState } from 'react';
import {
  HandCoins,
  Plus,
  Search,
  Users,
  Clock,
  AlertTriangle,
  CheckCircle2,
  ArrowDownLeft,
  Calendar,
  Phone,
  Edit3,
  Eye,
  Bell,
  History,
  Info,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { formatDateMZ, formatMT, parseAmountInput, sumExact, todayISO } from '../lib/money';
import { Modal } from '../components/ui/Modal';
import { LOAN_STATUS_LABELS, type LoanStatus, type LoanSummary } from '../types/finance';

interface LoansPageProps {
  onToast: (msg: string) => void;
}

type StatusFilter = 'all' | LoanStatus;

function statusBadgeClasses(status: LoanStatus): string {
  switch (status) {
    case 'repaid':
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
    case 'overdue':
      return 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300';
    case 'due_soon':
      return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
    case 'partial':
      return 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300';
    default:
      return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  }
}

export const LoansPage: React.FC<LoansPageProps> = ({ onToast }) => {
  const {
    accounts,
    allAccounts,
    loans,
    loanRepayments,
    createLoan,
    updateLoanDetails,
    recordLoanRepayment,
  } = useFinance();

  const today = todayISO();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Modal Novo Empréstimo / Editar
  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [editingLoan, setEditingLoan] = useState<LoanSummary | null>(null);
  const [accountId, setAccountId] = useState(() => accounts[0]?.id ?? '');
  const [borrowerName, setBorrowerName] = useState('');
  const [borrowerContact, setBorrowerContact] = useState('');
  const [principalRaw, setPrincipalRaw] = useState('');
  const [loanDate, setLoanDate] = useState(today);
  const [expectedReturnDate, setExpectedReturnDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  });
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [reminderDaysBefore, setReminderDaysBefore] = useState('3');
  const [reminderOnDueDate, setReminderOnDueDate] = useState(true);
  const [reminderWhenOverdue, setReminderWhenOverdue] = useState(true);
  const [savingLoan, setSavingLoan] = useState(false);
  const [loanError, setLoanError] = useState<string | null>(null);

  // Modal Registar Devolução
  const [repayModalOpen, setRepayModalOpen] = useState(false);
  const [repayLoanId, setRepayLoanId] = useState('');
  const [repayAccountId, setRepayAccountId] = useState(() => accounts[0]?.id ?? '');
  const [repayAmountRaw, setRepayAmountRaw] = useState('');
  const [repayDate, setRepayDate] = useState(today);
  const [repayNotes, setRepayNotes] = useState('');
  const [confirmOverpay, setConfirmOverpay] = useState(false);
  const [savingRepay, setSavingRepay] = useState(false);
  const [repayError, setRepayError] = useState<string | null>(null);

  // Modal Detalhes do Empréstimo
  const [detailsLoanId, setDetailsLoanId] = useState<string | null>(null);

  const accMap = useMemo(() => new Map(allAccounts.map((a) => [a.id, a])), [allAccounts]);

  const metrics = useMemo(() => {
    const totalLent = sumExact(loans.map((l) => l.principal_amount));
    const totalReturned = sumExact(loans.map((l) => l.returned_amount));
    const totalPending = sumExact(loans.map((l) => l.remaining_amount));
    const pendingLoans = loans.filter((l) => l.remaining_amount > 0);
    const pendingPeopleCount = new Set(
      pendingLoans.map((l) => l.borrower_name.trim().toLowerCase())
    ).size;
    const dueSoonLoans = loans.filter((l) => l.status === 'due_soon');
    const overdueLoans = loans.filter((l) => l.status === 'overdue');
    return {
      totalLent,
      totalReturned,
      totalPending,
      pendingPeopleCount,
      dueSoonCount: dueSoonLoans.length,
      dueSoonAmount: sumExact(dueSoonLoans.map((l) => l.remaining_amount)),
      overdueCount: overdueLoans.length,
      overdueAmount: sumExact(overdueLoans.map((l) => l.remaining_amount)),
      dueSoonLoans,
      overdueLoans,
    };
  }, [loans]);

  const pendingLoansList = useMemo(
    () => loans.filter((l) => l.remaining_amount > 0),
    [loans]
  );

  const filteredLoans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return loans.filter((l) => {
      if (statusFilter !== 'all') {
        if (statusFilter === 'partial') {
          if (!l.is_partial) return false;
        } else if (l.status !== statusFilter) {
          return false;
        }
      }
      if (dateFrom && l.loan_date < dateFrom) return false;
      if (dateTo && l.loan_date > dateTo) return false;
      if (q) {
        const hay = `${l.borrower_name} ${l.borrower_contact} ${l.description} ${l.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [loans, statusFilter, dateFrom, dateTo, search]);

  const detailsLoan = useMemo(
    () => loans.find((l) => l.id === detailsLoanId) ?? null,
    [loans, detailsLoanId]
  );

  const detailsRepayments = useMemo(
    () =>
      detailsLoan
        ? loanRepayments.filter((r) => r.loan_id === detailsLoan.id)
        : [],
    [detailsLoan, loanRepayments]
  );

  const selectedCreateAccount = accounts.find((a) => a.id === accountId);
  const parsedPrincipal = parseAmountInput(principalRaw);
  const lowBalanceWarning =
    !editingLoan &&
    selectedCreateAccount &&
    parsedPrincipal > 0 &&
    parsedPrincipal > selectedCreateAccount.available_balance
      ? `Saldo disponível insuficiente em ${selectedCreateAccount.name} (${formatMT(selectedCreateAccount.available_balance)} disponíveis). Pode continuar se desejar (o saldo real ficará reduzido).`
      : null;

  const selectedRepayLoan = pendingLoansList.find((l) => l.id === repayLoanId) ?? null;
  const parsedRepayAmount = parseAmountInput(repayAmountRaw);
  const isRepayOverpay =
    Boolean(selectedRepayLoan) &&
    parsedRepayAmount > (selectedRepayLoan?.remaining_amount ?? 0);

  const openNewLoanModal = () => {
    setEditingLoan(null);
    setAccountId(accounts.find((a) => !a.is_reserve_wallet)?.id ?? accounts[0]?.id ?? '');
    setBorrowerName('');
    setBorrowerContact('');
    setPrincipalRaw('');
    setLoanDate(today);
    const d = new Date();
    d.setDate(d.getDate() + 30);
    setExpectedReturnDate(d.toISOString().slice(0, 10));
    setDescription('');
    setNotes('');
    setReminderEnabled(true);
    setReminderDaysBefore('3');
    setReminderOnDueDate(true);
    setReminderWhenOverdue(true);
    setLoanError(null);
    setLoanModalOpen(true);
  };

  const openEditLoanModal = (loan: LoanSummary) => {
    setEditingLoan(loan);
    setAccountId(loan.account_id);
    setBorrowerName(loan.borrower_name);
    setBorrowerContact(loan.borrower_contact ?? '');
    setPrincipalRaw(String(loan.principal_amount));
    setLoanDate(loan.loan_date);
    setExpectedReturnDate(loan.expected_return_date);
    setDescription(loan.description ?? '');
    setNotes(loan.notes ?? '');
    setReminderEnabled(loan.reminder_enabled);
    setReminderDaysBefore(String(loan.reminder_days_before));
    setReminderOnDueDate(loan.reminder_on_due_date);
    setReminderWhenOverdue(loan.reminder_when_overdue);
    setLoanError(null);
    setLoanModalOpen(true);
  };

  const openRepayModal = (loan?: LoanSummary) => {
    const target = loan ?? pendingLoansList[0];
    setRepayLoanId(target?.id ?? '');
    setRepayAccountId(
      target && accounts.some((a) => a.id === target.account_id)
        ? target.account_id
        : accounts.find((a) => !a.is_reserve_wallet)?.id ?? accounts[0]?.id ?? ''
    );
    setRepayAmountRaw(target ? String(target.remaining_amount) : '');
    setRepayDate(today);
    setRepayNotes('');
    setConfirmOverpay(false);
    setRepayError(null);
    setRepayModalOpen(true);
  };

  const handleSaveLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoanError(null);
    if (!borrowerName.trim()) {
      setLoanError('Indique o nome da pessoa que recebeu o empréstimo.');
      return;
    }
    if (!editingLoan) {
      if (!accountId) {
        setLoanError('Seleccione a carteira de onde o dinheiro saiu.');
        return;
      }
      if (parsedPrincipal <= 0) {
        setLoanError('O valor emprestado deve ser superior a zero.');
        return;
      }
    }
    if (expectedReturnDate < loanDate) {
      setLoanError('A data prevista para devolução não pode ser anterior à data do empréstimo.');
      return;
    }

    setSavingLoan(true);
    try {
      const daysVal = Math.min(30, Math.max(0, Number(reminderDaysBefore) || 0));
      if (editingLoan) {
        await updateLoanDetails(editingLoan.id, {
          borrower_name: borrowerName.trim(),
          borrower_contact: borrowerContact.trim(),
          expected_return_date: expectedReturnDate,
          description: description.trim(),
          notes: notes.trim(),
          reminder_enabled: reminderEnabled,
          reminder_days_before: daysVal,
          reminder_on_due_date: reminderOnDueDate,
          reminder_when_overdue: reminderWhenOverdue,
          is_closed: editingLoan.is_closed,
        });
        onToast(`Empréstimo de "${borrowerName.trim()}" actualizado.`);
      } else {
        await createLoan({
          account_id: accountId,
          borrower_name: borrowerName.trim(),
          borrower_contact: borrowerContact.trim(),
          principal_amount: parsedPrincipal,
          loan_date: loanDate,
          expected_return_date: expectedReturnDate,
          description: description.trim(),
          notes: notes.trim(),
          reminder_enabled: reminderEnabled,
          reminder_days_before: daysVal,
          reminder_on_due_date: reminderOnDueDate,
          reminder_when_overdue: reminderWhenOverdue,
          idempotency_key: crypto.randomUUID(),
        });
        onToast(`Empréstimo de ${formatMT(parsedPrincipal)} para ${borrowerName.trim()} registado.`);
      }
      setLoanModalOpen(false);
    } catch (err) {
      setLoanError(err instanceof Error ? err.message : 'Erro ao guardar empréstimo.');
    } finally {
      setSavingLoan(false);
    }
  };

  const handleSaveRepayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setRepayError(null);
    if (!repayLoanId) {
      setRepayError('Seleccione o empréstimo.');
      return;
    }
    if (!repayAccountId) {
      setRepayError('Seleccione a carteira onde o dinheiro foi recebido.');
      return;
    }
    if (parsedRepayAmount <= 0) {
      setRepayError('O valor recebido deve ser superior a zero.');
      return;
    }
    if (isRepayOverpay && !confirmOverpay) {
      setRepayError(
        `O valor recebido (${formatMT(parsedRepayAmount)}) ultrapassa o montante pendente (${formatMT(selectedRepayLoan?.remaining_amount ?? 0)}). Marque a confirmação explícita abaixo para continuar.`
      );
      return;
    }

    setSavingRepay(true);
    try {
      await recordLoanRepayment({
        loan_id: repayLoanId,
        account_id: repayAccountId,
        amount: parsedRepayAmount,
        repayment_date: repayDate,
        notes: repayNotes.trim(),
        confirm_overpay: isRepayOverpay && confirmOverpay,
        idempotency_key: crypto.randomUUID(),
      });
      onToast(
        `Devolução de ${formatMT(parsedRepayAmount)} recebida de ${selectedRepayLoan?.borrower_name ?? 'mutuário'}.`
      );
      setRepayModalOpen(false);
    } catch (err) {
      setRepayError(err instanceof Error ? err.message : 'Erro ao registar devolução.');
    } finally {
      setSavingRepay(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho e Acções Principais */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <HandCoins className="w-5 h-5 text-[#0f2544] dark:text-sky-400" />
            Empréstimos Concedidos (A Receber)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Controle exclusivamente o dinheiro que emprestou a terceiros e acompanhe as devoluções e datas de vencimento.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {pendingLoansList.length > 0 && (
            <button
              id="btn-record-loan-repayment"
              type="button"
              onClick={() => openRepayModal()}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              <ArrowDownLeft className="w-4 h-4" />
              Registar devolução
            </button>
          )}
          <button
            id="btn-new-loan"
            type="button"
            onClick={openNewLoanModal}
            className="px-4 py-2.5 rounded-xl bg-[#0f2544] hover:bg-[#173663] text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            + Novo empréstimo
          </button>
        </div>
      </div>

      {/* Painel de Empréstimos (6 indicadores) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Total emprestado
          </p>
          <p className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-1">
            {formatMT(metrics.totalLent)}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Total já devolvido
          </p>
          <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1">
            {formatMT(metrics.totalReturned)}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Ainda falta receber
          </p>
          <p className="text-lg font-bold text-[#0f2544] dark:text-sky-300 tabular-nums mt-1">
            {formatMT(metrics.totalPending)}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1">
            <Users className="w-3.5 h-3.5" />
            Pessoas pendentes
          </p>
          <p className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-1">
            {metrics.pendingPeopleCount}
          </p>
        </div>

        <div className="bg-amber-50/70 dark:bg-amber-950/20 p-4 rounded-2xl border border-amber-200 dark:border-amber-900/50">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" />
            Próx. do vencimento
          </p>
          <p className="text-lg font-bold text-amber-900 dark:text-amber-200 tabular-nums mt-1">
            {metrics.dueSoonCount}{' '}
            <span className="text-xs font-medium">({formatMT(metrics.dueSoonAmount)})</span>
          </p>
        </div>

        <div className="bg-red-50/70 dark:bg-red-950/20 p-4 rounded-2xl border border-red-200 dark:border-red-900/50">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-red-700 dark:text-red-300 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5" />
            Em atraso
          </p>
          <p className="text-lg font-bold text-red-700 dark:text-red-300 tabular-nums mt-1">
            {metrics.overdueCount}{' '}
            <span className="text-xs font-medium">({formatMT(metrics.overdueAmount)})</span>
          </p>
        </div>
      </div>

      {/* Alertas activos de vencimento / atraso */}
      {(metrics.overdueLoans.length > 0 || metrics.dueSoonLoans.length > 0) && (
        <div className="space-y-2">
          {metrics.overdueLoans.map((l) => (
            <div
              key={`alert-ov-${l.id}`}
              className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-2.5 text-red-800 dark:text-red-200">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  <strong>Em atraso:</strong> <strong>{l.borrower_name}</strong> tem{' '}
                  <strong className="tabular-nums">{formatMT(l.remaining_amount)}</strong> pendentes
                  desde a data combinada <strong>{formatDateMZ(l.expected_return_date)}</strong>.
                </span>
              </div>
              <button
                type="button"
                onClick={() => openRepayModal(l)}
                className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold cursor-pointer"
              >
                Registar devolução
              </button>
            </div>
          ))}

          {metrics.dueSoonLoans.map((l) => (
            <div
              key={`alert-ds-${l.id}`}
              className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-2.5 text-amber-900 dark:text-amber-200">
                <Bell className="w-4 h-4 shrink-0" />
                <span>
                  <strong>
                    {l.expected_return_date === today
                      ? 'Vence hoje:'
                      : 'Próximo do vencimento:'}
                  </strong>{' '}
                  <strong>{l.borrower_name}</strong> —{' '}
                  <strong className="tabular-nums">{formatMT(l.remaining_amount)}</strong> previstos
                  para <strong>{formatDateMZ(l.expected_return_date)}</strong>.
                </span>
              </div>
              <button
                type="button"
                onClick={() => openRepayModal(l)}
                className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer"
              >
                Registar devolução
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Filtros por pessoa, data e estado */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar por pessoa, contacto ou motivo..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="all">Todos os estados</option>
            <option value="pending">Por devolver</option>
            <option value="partial">Parcialmente devolvido</option>
            <option value="due_soon">Próximo do vencimento</option>
            <option value="overdue">Em atraso</option>
            <option value="repaid">Devolvido</option>
          </select>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            title="Data do empréstimo desde"
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          />
          <div className="flex gap-1.5">
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              title="Data do empréstimo até"
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            {(search || statusFilter !== 'all' || dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('all');
                  setDateFrom('');
                  setDateTo('');
                }}
                className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Limpar
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Lista / Cartões de Empréstimos */}
      {filteredLoans.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-3">
          <HandCoins className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
            {loans.length === 0
              ? 'Ainda não tem empréstimos concedidos registados.'
              : 'Nenhum empréstimo corresponde aos filtros seleccionados.'}
          </p>
          {loans.length === 0 && (
            <button
              type="button"
              onClick={openNewLoanModal}
              className="px-4 py-2 rounded-xl bg-[#0f2544] text-white text-xs font-semibold cursor-pointer"
            >
              Registar primeiro empréstimo
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredLoans.map((loan) => (
            <div
              key={loan.id}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-bold text-base text-slate-900 dark:text-white truncate">
                      {loan.borrower_name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                      {loan.borrower_contact && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3 h-3" />
                          {loan.borrower_contact}
                        </span>
                      )}
                      <span>• Origem: {loan.account_name}{loan.account_deleted_at ? ' (Eliminada)' : ''}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1 justify-end shrink-0">
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${statusBadgeClasses(
                        loan.status
                      )}`}
                    >
                      {LOAN_STATUS_LABELS[loan.status]}
                    </span>
                    {loan.is_partial && loan.status !== 'partial' && (
                      <span className="px-2 py-1 rounded-full text-[10px] font-semibold bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                        Parcial
                      </span>
                    )}
                  </div>
                </div>

                {loan.description && (
                  <p className="text-xs text-slate-600 dark:text-slate-300">{loan.description}</p>
                )}

                <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950">
                    <span className="text-[10px] uppercase text-slate-500 block">Emprestado</span>
                    <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                      {formatMT(loan.principal_amount)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20">
                    <span className="text-[10px] uppercase text-emerald-700 dark:text-emerald-400 block">
                      Devolvido
                    </span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {formatMT(loan.returned_amount)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-sky-50/60 dark:bg-sky-950/20">
                    <span className="text-[10px] uppercase text-[#0f2544] dark:text-sky-300 block">
                      Por receber
                    </span>
                    <span className="font-bold text-[#0f2544] dark:text-sky-300 tabular-nums">
                      {formatMT(loan.remaining_amount)}
                    </span>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                    <span>Progresso de recuperação</span>
                    <span className="font-semibold tabular-nums">{loan.progress_percent}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        loan.status === 'repaid'
                          ? 'bg-emerald-600'
                          : loan.status === 'overdue'
                          ? 'bg-red-500'
                          : 'bg-[#0f2544] dark:bg-sky-500'
                      }`}
                      style={{ width: `${Math.min(100, loan.progress_percent)}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    Entregue: {formatDateMZ(loan.loan_date)}
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                    Previsto: {formatDateMZ(loan.expected_return_date)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                {loan.remaining_amount > 0 ? (
                  <button
                    type="button"
                    onClick={() => openRepayModal(loan)}
                    className="flex-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    Registar devolução
                  </button>
                ) : (
                  <span className="flex-1 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Totalmente devolvido
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setDetailsLoanId(loan.id)}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Detalhes
                </button>
                <button
                  type="button"
                  onClick={() => openEditLoanModal(loan)}
                  title="Editar empréstimo e lembretes"
                  className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal: + Novo Empréstimo / Editar Empréstimo */}
      <Modal
        open={loanModalOpen}
        onClose={() => setLoanModalOpen(false)}
        title={editingLoan ? `Editar empréstimo — ${editingLoan.borrower_name}` : 'Novo empréstimo concedido'}
      >
        <form onSubmit={handleSaveLoan} className="space-y-4">
          <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-2">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Este registo representa dinheiro que emprestou a terceiros. A saída é descontada da carteira seleccionada como <strong>Empréstimo concedido</strong> (não é classificada como despesa comum).
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Nome da pessoa *
              </label>
              <input
                id="loan-borrower-name"
                type="text"
                required
                value={borrowerName}
                onChange={(e) => setBorrowerName(e.target.value)}
                placeholder="Ex.: Carlos Tembe"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Telefone ou contacto
              </label>
              <input
                id="loan-borrower-contact"
                type="text"
                value={borrowerContact}
                onChange={(e) => setBorrowerContact(e.target.value)}
                placeholder="Ex.: +258 84 123 4567"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {!editingLoan && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Carteira de origem *
                </label>
                <select
                  id="loan-account-id"
                  required
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="">-- Seleccione a carteira --</option>
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} (Disp.: {formatMT(acc.available_balance)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Valor emprestado (MT) *
                </label>
                <input
                  id="loan-principal-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  value={principalRaw}
                  onChange={(e) => setPrincipalRaw(e.target.value)}
                  placeholder="10000"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>
          )}

          {lowBalanceWarning && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
              {lowBalanceWarning}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Data em que foi entregue *
              </label>
              <input
                id="loan-date"
                type="date"
                required
                disabled={Boolean(editingLoan)}
                value={loanDate}
                onChange={(e) => setLoanDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Data prevista para devolução *
              </label>
              <input
                id="loan-expected-return-date"
                type="date"
                required
                value={expectedReturnDate}
                onChange={(e) => setExpectedReturnDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Descrição ou motivo do empréstimo
            </label>
            <input
              id="loan-description"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex.: Apoio para reparação de viatura"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Observações opcionais
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Detalhes ou condições combinadas..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          {/* Configuração de Lembretes */}
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 space-y-2.5">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={reminderEnabled}
                onChange={(e) => setReminderEnabled(e.target.checked)}
                className="accent-[#0f2544]"
              />
              Activar lembretes automáticos (param quando totalmente devolvido)
            </label>

            {reminderEnabled && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 text-xs">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Avisar dias antes
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={reminderDaysBefore}
                    onChange={(e) => setReminderDaysBefore(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <label className="flex items-center gap-2 pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reminderOnDueDate}
                    onChange={(e) => setReminderOnDueDate(e.target.checked)}
                    className="accent-[#0f2544]"
                  />
                  No dia combinado
                </label>
                <label className="flex items-center gap-2 pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reminderWhenOverdue}
                    onChange={(e) => setReminderWhenOverdue(e.target.checked)}
                    className="accent-[#0f2544]"
                  />
                  Quando estiver em atraso
                </label>
              </div>
            )}
          </div>

          {loanError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {loanError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setLoanModalOpen(false)}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              id="btn-save-loan"
              type="submit"
              disabled={savingLoan}
              className="px-4 py-2 rounded-xl bg-[#0f2544] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingLoan ? 'A guardar...' : editingLoan ? 'Guardar alterações' : 'Registar empréstimo'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Registar Devolução */}
      <Modal
        open={repayModalOpen}
        onClose={() => setRepayModalOpen(false)}
        title="Registar devolução de empréstimo"
      >
        <form onSubmit={handleSaveRepayment} className="space-y-4">
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200">
            A devolução entra como <strong>Devolução de empréstimo</strong> na carteira seleccionada (recuperação de valor emprestado, sem contabilizar como novo rendimento nem gerar dízimo).
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Empréstimo *
            </label>
            <select
              id="repay-loan-select"
              required
              value={repayLoanId}
              onChange={(e) => {
                const lid = e.target.value;
                setRepayLoanId(lid);
                const found = pendingLoansList.find((l) => l.id === lid);
                if (found) {
                  setRepayAmountRaw(String(found.remaining_amount));
                  setConfirmOverpay(false);
                }
              }}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="">-- Seleccione o empréstimo --</option>
              {pendingLoansList.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.borrower_name} — Falta receber: {formatMT(l.remaining_amount)}
                </option>
              ))}
            </select>
          </div>

          {selectedRepayLoan && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs flex justify-between items-center">
              <span>
                Em falta ({selectedRepayLoan.borrower_name}):{' '}
                <strong className="text-[#0f2544] dark:text-sky-300 tabular-nums">
                  {formatMT(selectedRepayLoan.remaining_amount)}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setRepayAmountRaw(String(selectedRepayLoan.remaining_amount));
                  setConfirmOverpay(false);
                }}
                className="text-[#0f2544] dark:text-sky-400 font-semibold hover:underline cursor-pointer"
              >
                Usar total pendente
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Valor recebido (MT) *
              </label>
              <input
                id="repay-amount"
                type="text"
                inputMode="decimal"
                required
                value={repayAmountRaw}
                onChange={(e) => {
                  setRepayAmountRaw(e.target.value);
                  setConfirmOverpay(false);
                }}
                placeholder="4000"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Carteira onde foi recebido *
              </label>
              <select
                id="repay-account-id"
                required
                value={repayAccountId}
                onChange={(e) => setRepayAccountId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">-- Seleccione a carteira --</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} (Real: {formatMT(acc.real_balance)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Data da devolução *
            </label>
            <input
              id="repay-date"
              type="date"
              required
              value={repayDate}
              onChange={(e) => setRepayDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Observações
            </label>
            <input
              type="text"
              value={repayNotes}
              onChange={(e) => setRepayNotes(e.target.value)}
              placeholder="Ex.: Transferência M-Pesa da primeira parcela"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          {isRepayOverpay && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-2 text-xs text-amber-900 dark:text-amber-200">
              <p className="font-semibold">
                O valor recebido ({formatMT(parsedRepayAmount)}) é superior ao valor ainda por receber ({formatMT(selectedRepayLoan?.remaining_amount ?? 0)}).
              </p>
              <label className="flex items-center gap-2 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={confirmOverpay}
                  onChange={(e) => setConfirmOverpay(e.target.checked)}
                  className="accent-amber-600"
                />
                Confirmo explicitamente o registo deste excedente.
              </label>
            </div>
          )}

          {repayError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {repayError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setRepayModalOpen(false)}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              id="btn-confirm-loan-repayment"
              type="submit"
              disabled={savingRepay}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingRepay ? 'A registar...' : 'Confirmar devolução'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Detalhes e Histórico do Empréstimo */}
      <Modal
        open={Boolean(detailsLoan)}
        onClose={() => setDetailsLoanId(null)}
        title={detailsLoan ? `Empréstimo — ${detailsLoan.borrower_name}` : 'Detalhes'}
      >
        {detailsLoan && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
                <span className="text-slate-500 block">Valor original</span>
                <span className="font-bold text-sm tabular-nums">{formatMT(detailsLoan.principal_amount)}</span>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30">
                <span className="text-emerald-700 dark:text-emerald-400 block">Já devolvido</span>
                <span className="font-bold text-sm text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {formatMT(detailsLoan.returned_amount)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30">
                <span className="text-[#0f2544] dark:text-sky-300 block">Por receber</span>
                <span className="font-bold text-sm text-[#0f2544] dark:text-sky-300 tabular-nums">
                  {formatMT(detailsLoan.remaining_amount)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
                <span className="text-slate-500 block">Estado</span>
                <span
                  className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[11px] font-semibold ${statusBadgeClasses(
                    detailsLoan.status
                  )}`}
                >
                  {LOAN_STATUS_LABELS[detailsLoan.status]}
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
              <p>
                <strong>Data do empréstimo:</strong> {formatDateMZ(detailsLoan.loan_date)} •{' '}
                <strong>Data prevista de devolução:</strong>{' '}
                {formatDateMZ(detailsLoan.expected_return_date)}
              </p>
              <p>
                <strong>Carteira de saída:</strong> {detailsLoan.account_name}
                {detailsLoan.account_deleted_at ? ' (Eliminada)' : ''}
                {detailsLoan.borrower_contact ? ` • Contacto: ${detailsLoan.borrower_contact}` : ''}
              </p>
              {detailsLoan.description && (
                <p>
                  <strong>Motivo:</strong> {detailsLoan.description}
                </p>
              )}
              {detailsLoan.notes && (
                <p>
                  <strong>Observações:</strong> {detailsLoan.notes}
                </p>
              )}
              <p className="text-slate-500">
                <strong>Lembretes:</strong>{' '}
                {detailsLoan.remaining_amount <= 0
                  ? 'Encerrados automaticamente (empréstimo devolvido)'
                  : detailsLoan.reminder_enabled
                  ? `Activos (${detailsLoan.reminder_days_before} dias antes${
                      detailsLoan.reminder_on_due_date ? ', no dia' : ''
                    }${detailsLoan.reminder_when_overdue ? ', em atraso' : ''})`
                  : 'Desactivados'}
              </p>
            </div>

            <div className="space-y-2">
              <h4 className="font-bold text-xs uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" />
                Histórico de devoluções ({detailsRepayments.length})
              </h4>
              {detailsRepayments.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  Ainda não foram registadas devoluções para este empréstimo.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                  {detailsRepayments.map((rep) => {
                    const destAcc = accMap.get(rep.account_id);
                    return (
                      <div key={rep.id} className="p-3 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-white">
                            Recebido em {destAcc ? `${destAcc.name}${destAcc.deleted_at ? ' (Eliminada)' : ''}` : 'Carteira'}
                          </p>
                          <p className="text-slate-500">
                            {formatDateMZ(rep.repayment_date)}
                            {rep.notes ? ` • ${rep.notes}` : ''}
                          </p>
                        </div>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          +{formatMT(rep.amount)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
