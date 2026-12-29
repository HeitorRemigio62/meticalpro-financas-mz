import React, { useMemo, useState } from 'react';
import {
  Search,
  Filter,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  HeartHandshake,
  Edit3,
  Trash2,
  RotateCcw,
  Plus,
  CalendarClock,
  CheckCircle2,
  AlertTriangle,
  Percent,
  Tags,
  X,
  HandCoins,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { formatDateMZ, formatMT, parseAmountInput, todayISO } from '../lib/money';
import type {
  AccountType,
  FeeMode,
  FeeRuleType,
  QuickActionType,
  TransactionRecord,
} from '../types/finance';

interface TransactionsPageProps {
  onOpenQuickAction: (
    type?: QuickActionType,
    opts?: { editing?: TransactionRecord | null; repeatFrom?: TransactionRecord | null }
  ) => void;
  onToast: (msg: string) => void;
}

type SubTab = 'history' | 'recurring' | 'fee_rules' | 'categories';
type TypeFilter =
  | 'all'
  | 'income'
  | 'expense'
  | 'transfer'
  | 'tithe_payment'
  | 'loan_disbursement'
  | 'loan_repayment';

export const TransactionsPage: React.FC<TransactionsPageProps> = ({
  onOpenQuickAction,
  onToast,
}) => {
  const {
    accounts,
    allAccounts,
    categories,
    allCategories,
    transactions,
    transfers,
    feeRules,
    recurringTransactions,
    deleteTransaction,
    deleteTransfer,
    deleteTithePayment,
    tithePayments,
    createRecurring,
    toggleRecurringActive,
    deleteRecurring,
    confirmRecurring,
    saveFeeRule,
    deleteFeeRule,
    createCategory,
    updateCategory,
    deleteCategory,
  } = useFinance();

  const [subTab, setSubTab] = useState<SubTab>('history');

  // Filtros do histórico
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [accountFilter, setAccountFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  // Modal de confirmação / reconciliação de eliminação
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'transaction'; tx: TransactionRecord }
    | { kind: 'transfer'; id: string; label: string }
    | null
  >(null);
  const [reconcilePrompt, setReconcilePrompt] = useState<{
    txId: string;
    message: string;
    overpaidAmount: number;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Formulário Nova Recorrente
  const [recType, setRecType] = useState<'income' | 'expense'>('expense');
  const [recDesc, setRecDesc] = useState('');
  const [recAmount, setRecAmount] = useState('');
  const [recAccountId, setRecAccountId] = useState(() => accounts[0]?.id ?? '');
  const [recCategoryId, setRecCategoryId] = useState('');
  const [recFreq, setRecFreq] = useState<'weekly' | 'monthly'>('monthly');
  const [recNextDate, setRecNextDate] = useState(todayISO());
  const [recApplyTithe, setRecApplyTithe] = useState(true);
  const [savingRec, setSavingRec] = useState(false);

  // Formulário Regra de Taxa
  const [ruleName, setRuleName] = useState('');
  const [ruleFromAcc, setRuleFromAcc] = useState('');
  const [ruleToAcc, setRuleToAcc] = useState('');
  const [ruleFromType, setRuleFromType] = useState<string>('');
  const [ruleToType, setRuleToType] = useState<string>('');
  const [ruleFeeType, setRuleFeeType] = useState<FeeRuleType>('fixed');
  const [ruleFixedFee, setRuleFixedFee] = useState('50');
  const [rulePctFee, setRulePctFee] = useState('0');
  const [ruleMin, setRuleMin] = useState('0');
  const [ruleMax, setRuleMax] = useState('');
  const [ruleMode, setRuleMode] = useState<FeeMode>('additional');
  const [savingRule, setSavingRule] = useState(false);

  // Formulário Categorias
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<'income' | 'expense'>('expense');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [savingCat, setSavingCat] = useState(false);

  const accMap = useMemo(() => new Map(allAccounts.map((a) => [a.id, a])), [allAccounts]);
  const catMap = useMemo(() => new Map(allCategories.map((c) => [c.id, c])), [allCategories]);

  // Lista unificada (movimentações + transferências)
  const unifiedFeed = useMemo(() => {
    const minVal = minAmount ? parseAmountInput(minAmount) : null;
    const maxVal = maxAmount ? parseAmountInput(maxAmount) : null;
    const q = search.trim().toLowerCase();

    type FeedItem =
      | {
          key: string;
          kind: 'transaction';
          date: string;
          createdAt: string;
          amount: number;
          tx: TransactionRecord;
        }
      | {
          key: string;
          kind: 'transfer';
          date: string;
          createdAt: string;
          amount: number;
          transfer: (typeof transfers)[number];
        };

    const items: FeedItem[] = [];

    if (typeFilter !== 'transfer') {
      for (const tx of transactions) {
        if (typeFilter !== 'all' && tx.type !== typeFilter) continue;
        if (accountFilter !== 'all' && tx.account_id !== accountFilter) continue;
        if (categoryFilter !== 'all' && tx.category_id !== categoryFilter) continue;
        if (dateFrom && tx.transaction_date < dateFrom) continue;
        if (dateTo && tx.transaction_date > dateTo) continue;
        if (minVal !== null && tx.amount < minVal) continue;
        if (maxVal !== null && tx.amount > maxVal) continue;
        if (q) {
          const hay = `${tx.description} ${tx.notes} ${catMap.get(tx.category_id ?? '')?.name ?? ''} ${accMap.get(tx.account_id)?.name ?? ''}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        items.push({
          key: `tx-${tx.id}`,
          kind: 'transaction',
          date: tx.transaction_date,
          createdAt: tx.created_at,
          amount: tx.amount,
          tx,
        });
      }
    }

    if (typeFilter === 'all' || typeFilter === 'transfer') {
      for (const tr of transfers) {
        if (
          accountFilter !== 'all' &&
          tr.from_account_id !== accountFilter &&
          tr.to_account_id !== accountFilter
        ) {
          continue;
        }
        if (categoryFilter !== 'all') continue;
        if (dateFrom && tr.transfer_date < dateFrom) continue;
        if (dateTo && tr.transfer_date > dateTo) continue;
        if (minVal !== null && tr.amount < minVal) continue;
        if (maxVal !== null && tr.amount > maxVal) continue;
        if (q) {
          const fromN = accMap.get(tr.from_account_id)?.name ?? '';
          const toN = accMap.get(tr.to_account_id)?.name ?? '';
          const hay = `${tr.description} ${tr.notes} ${fromN} ${toN} transferencia`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        items.push({
          key: `tr-${tr.id}`,
          kind: 'transfer',
          date: tr.transfer_date,
          createdAt: tr.created_at,
          amount: tr.amount,
          transfer: tr,
        });
      }
    }

    return items.sort(
      (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
    );
  }, [
    transactions,
    transfers,
    typeFilter,
    accountFilter,
    categoryFilter,
    dateFrom,
    dateTo,
    minAmount,
    maxAmount,
    search,
    accMap,
    catMap,
  ]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.kind === 'transfer') {
        await deleteTransfer(deleteTarget.id);
        onToast('Transferência eliminada e saldos recalculados.');
        setDeleteTarget(null);
      } else {
        const tx = deleteTarget.tx;
        if (tx.type === 'tithe_payment') {
          const payment = tithePayments.find((p) => p.transaction_id === tx.id);
          if (payment) {
            await deleteTithePayment(payment.id);
            onToast('Pagamento de dízimo eliminado e saldo restaurado.');
          }
          setDeleteTarget(null);
        } else {
          const res = await deleteTransaction(tx.id, false);
          if (res.reconciliation_required) {
            setDeleteTarget(null);
            setReconcilePrompt({
              txId: tx.id,
              message: res.message || 'É necessária reconciliação de dízimo.',
              overpaidAmount: res.overpaid_amount ?? 0,
            });
          } else {
            onToast('Movimentação eliminada e saldos recalculados.');
            setDeleteTarget(null);
          }
        }
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao eliminar movimentação.');
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmReconcileDelete = async () => {
    if (!reconcilePrompt) return;
    setDeleting(true);
    try {
      await deleteTransaction(reconcilePrompt.txId, true);
      onToast(
        'Entrada eliminada com reconciliação explícita. Os pagamentos de dízimo anteriores foram preservados.'
      );
      setReconcilePrompt(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro na reconciliação.');
    } finally {
      setDeleting(false);
    }
  };

  const handleCreateRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseAmountInput(recAmount);
    if (!recDesc.trim() || amt <= 0 || !recAccountId) return;
    if (recType === 'expense' && !recCategoryId) {
      onToast('Seleccione uma categoria para continuar.');
      return;
    }
    setSavingRec(true);
    try {
      await createRecurring({
        type: recType,
        account_id: recAccountId,
        category_id: recCategoryId || null,
        amount: amt,
        description: recDesc.trim(),
        apply_tithe: recType === 'income' ? recApplyTithe : false,
        frequency: recFreq,
        next_due_date: recNextDate,
      });
      setRecDesc('');
      setRecAmount('');
      onToast('Movimentação recorrente agendada (aguardará sempre confirmação antes de afectar saldos).');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao agendar recorrente.');
    } finally {
      setSavingRec(false);
    }
  };

  const handleCreateFeeRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim()) return;
    setSavingRule(true);
    try {
      await saveFeeRule({
        name: ruleName.trim(),
        from_account_id: ruleFromAcc || null,
        to_account_id: ruleToAcc || null,
        from_account_type: (ruleFromType as AccountType) || null,
        to_account_type: (ruleToType as AccountType) || null,
        min_amount: parseAmountInput(ruleMin),
        max_amount: ruleMax ? parseAmountInput(ruleMax) : null,
        fee_type: ruleFeeType,
        fixed_fee: parseAmountInput(ruleFixedFee),
        percentage_fee: Number(rulePctFee.replace(',', '.')) || 0,
        default_fee_mode: ruleMode,
        is_active: true,
      });
      setRuleName('');
      onToast('Regra de taxa guardada com sucesso.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao guardar regra de taxa.');
    } finally {
      setSavingRule(false);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    setSavingCat(true);
    try {
      if (editingCatId) {
        await updateCategory(editingCatId, { name: catName.trim() });
        setEditingCatId(null);
        onToast('Categoria actualizada.');
      } else {
        await createCategory({ name: catName.trim(), type: catType });
        onToast('Categoria criada.');
      }
      setCatName('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao guardar categoria.');
    } finally {
      setSavingCat(false);
    }
  };

  const clearFilters = () => {
    setSearch('');
    setTypeFilter('all');
    setAccountFilter('all');
    setCategoryFilter('all');
    setDateFrom('');
    setDateTo('');
    setMinAmount('');
    setMaxAmount('');
  };

  return (
    <div className="space-y-5">
      {/* Sub-navegação */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
          {(
            [
              { id: 'history', label: 'Histórico', icon: ArrowLeftRight },
              { id: 'recurring', label: 'Recorrentes', icon: CalendarClock },
              { id: 'fee_rules', label: 'Regras de Taxas', icon: Percent },
              { id: 'categories', label: 'Categorias', icon: Tags },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                  subTab === t.id
                    ? 'bg-[#0f2544] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => onOpenQuickAction('expense')}
          className="px-3.5 py-2 rounded-xl bg-[#0f2544] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Registar movimentação
        </button>
      </div>

      {/* ABA 1: HISTÓRICO COMPLETO */}
      {subTab === 'history' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Pesquisar por descrição, observação, conta ou categoria..."
                  className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f2544]"
                />
              </div>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="all">Todos os tipos</option>
                <option value="income">Entradas</option>
                <option value="expense">Despesas e taxas</option>
                <option value="transfer">Transferências</option>
                <option value="tithe_payment">Pagamentos de dízimo</option>
                <option value="loan_disbursement">Empréstimos concedidos</option>
                <option value="loan_repayment">Devoluções de empréstimo</option>
              </select>
              <button
                type="button"
                onClick={() => setShowFilters((s) => !s)}
                className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                  showFilters
                    ? 'bg-[#0f2544] text-white border-[#0f2544]'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
                Filtros avançados
              </button>
            </div>

            {showFilters && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <select
                  value={accountFilter}
                  onChange={(e) => setAccountFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="all">Todas as contas</option>
                  {allAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {a.deleted_at ? ' (Eliminada)' : ''}
                    </option>
                  ))}
                </select>

                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="all">Todas as categorias</option>
                  {allCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.type === 'income' ? 'Entr.' : 'Desp.'}
                      {!c.is_active ? ' — Antiga' : ''})
                    </option>
                  ))}
                </select>

                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  title="Data inicial"
                  className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  title="Data final"
                  className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
                <input
                  type="text"
                  inputMode="decimal"
                  value={minAmount}
                  onChange={(e) => setMinAmount(e.target.value)}
                  placeholder="Valor mín. (MT)"
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={maxAmount}
                    onChange={(e) => setMaxAmount(e.target.value)}
                    placeholder="Valor máx. (MT)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                  <button
                    type="button"
                    onClick={clearFilters}
                    title="Limpar filtros"
                    className="px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs text-slate-500 hover:bg-slate-100 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Lista de resultados */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
              <span>{unifiedFeed.length} registos encontrados</span>
            </div>

            {unifiedFeed.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Nenhuma movimentação encontrada com os filtros seleccionados.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {unifiedFeed.map((item) => {
                  if (item.kind === 'transfer') {
                    const tr = item.transfer;
                    const fromAcc = accMap.get(tr.from_account_id);
                    const toAcc = accMap.get(tr.to_account_id);
                    const fromName = fromAcc
                      ? `${fromAcc.name}${fromAcc.deleted_at ? ' (Eliminada)' : ''}`
                      : 'Origem';
                    const toName = toAcc
                      ? `${toAcc.name}${toAcc.deleted_at ? ' (Eliminada)' : ''}`
                      : 'Destino';
                    return (
                      <div
                        key={item.key}
                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-[#0f2544]/10 dark:bg-[#0f2544]/50 text-[#0f2544] dark:text-sky-300 flex items-center justify-center shrink-0">
                            <ArrowLeftRight className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {fromName} → {toName}
                            </p>
                            <p className="text-xs text-slate-500">
                              {tr.description || 'Transferência'} • {formatDateMZ(tr.transfer_date)}
                              {tr.fee_amount > 0
                                ? ` • Taxa: ${formatMT(tr.fee_amount)} (${
                                    tr.fee_mode === 'additional' ? 'adicional' : 'descontada'
                                  })`
                                : ' • Sem taxa'}
                              {tr.savings_reserve_transferred > 0
                                ? ` • Poupança: ${formatMT(tr.savings_reserve_transferred)}`
                                : ''}
                              {tr.other_reserve_transferred > 0
                                ? ` • Outra reserva${tr.other_reserve_name ? ` (${tr.other_reserve_name})` : ''}: ${formatMT(tr.other_reserve_transferred)}`
                                : ''}
                              {tr.tithe_reserve_transferred > 0
                                ? ` • Dízimo: ${formatMT(tr.tithe_reserve_transferred)}`
                                : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-3">
                          <div className="text-right">
                            <span className="text-sm font-bold tabular-nums text-[#0f2544] dark:text-sky-300 block">
                              {formatMT(tr.net_received)}
                            </span>
                            {tr.fee_amount > 0 && (
                              <span className="text-[11px] text-slate-400">
                                Debitado: {formatMT(tr.total_debited)}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                kind: 'transfer',
                                id: tr.id,
                                label: `${fromName} → ${toName} (${formatMT(tr.amount)})`,
                              })
                            }
                            title="Eliminar transferência"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  }

                  const tx = item.tx;
                  const acc = accMap.get(tx.account_id);
                  const cat = tx.category_id ? catMap.get(tx.category_id) : null;
                  const isIncome = tx.type === 'income';
                  const isTithe = tx.type === 'tithe_payment';
                  const isLoanOut = tx.type === 'loan_disbursement';
                  const isLoanIn = tx.type === 'loan_repayment';
                  const isLoanTx = isLoanOut || isLoanIn;
                  const isPositive = isIncome || isLoanIn;

                  return (
                    <div
                      key={item.key}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                    >
                      <div className="flex items-start gap-3 min-w-0">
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
                          ) : isLoanTx ? (
                            <HandCoins className="w-4 h-4" />
                          ) : (
                            <ArrowUpRight className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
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
                            {isIncome && tx.apply_tithe && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
                                Dízimo 10%
                              </span>
                            )}
                            {tx.is_transfer_fee && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                Taxa financeira
                              </span>
                            )}
                            {isLoanOut && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300">
                                Empréstimo concedido
                              </span>
                            )}
                            {isLoanIn && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300">
                                Devolução de empréstimo
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500">
                            {acc ? `${acc.name}${acc.deleted_at ? ' (Eliminada)' : ''}` : 'Conta'} •{' '}
                            {isTithe
                              ? 'Dízimo'
                              : isLoanOut
                              ? 'Empréstimo concedido'
                              : isLoanIn
                              ? 'Devolução de empréstimo'
                              : cat?.name ?? 'Geral'}{' '}
                            • {formatDateMZ(tx.transaction_date)}
                            {tx.notes ? ` • ${tx.notes}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2">
                        <span
                          className={`text-sm font-bold tabular-nums mr-2 ${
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

                        {!tx.is_transfer_fee && !isTithe && !isLoanTx && (
                          <>
                            <button
                              type="button"
                              onClick={() => onOpenQuickAction(undefined, { repeatFrom: tx })}
                              title="Repetir movimentação"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <RotateCcw className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenQuickAction(undefined, { editing: tx })}
                              title="Editar"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-[#0f2544] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                          </>
                        )}

                        {!tx.is_transfer_fee && !isLoanTx && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ kind: 'transaction', tx })}
                            title="Eliminar"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ABA 2: MOVIMENTAÇÕES RECORRENTES */}
      {subTab === 'recurring' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateRecurring}
            className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3.5 h-fit"
          >
            <div>
              <h2 className="font-bold text-base">Programar recorrente</h2>
              <p className="text-xs text-slate-500">
                Movimentações programadas exigem sempre confirmação explícita antes de entrar nos saldos reais.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setRecType('income');
                  setRecCategoryId('');
                }}
                className={`py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                  recType === 'income' ? 'bg-emerald-600 text-white' : 'bg-slate-100 dark:bg-slate-800'
                }`}
              >
                Entrada recorrente
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecType('expense');
                  setRecCategoryId('');
                }}
                className={`py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                  recType === 'expense' ? 'bg-red-600 text-white' : 'bg-slate-100 dark:bg-slate-800'
                }`}
              >
                Despesa recorrente
              </button>
            </div>

            <input
              type="text"
              required
              value={recDesc}
              onChange={(e) => setRecDesc(e.target.value)}
              placeholder="Descrição (Ex.: Salário mensal, Internet, Renda...)"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />

            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                inputMode="decimal"
                required
                value={recAmount}
                onChange={(e) => setRecAmount(e.target.value)}
                placeholder="Valor (MT)"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
              />
              <select
                value={recFreq}
                onChange={(e) => setRecFreq(e.target.value as 'weekly' | 'monthly')}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="monthly">Mensal</option>
                <option value="weekly">Semanal</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={recAccountId}
                onChange={(e) => setRecAccountId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <select
                value={recCategoryId}
                onChange={(e) => setRecCategoryId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="">
                  {recType === 'expense' ? '-- Seleccione uma categoria * --' : 'Sem categoria'}
                </option>
                {categories
                  .filter((c) => c.type === recType && !c.is_system)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">Próxima data prevista</label>
              <input
                type="date"
                required
                value={recNextDate}
                onChange={(e) => setRecNextDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            {recType === 'income' && (
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={recApplyTithe}
                  onChange={(e) => setRecApplyTithe(e.target.checked)}
                  className="accent-[#0f2544]"
                />
                Aplicar dízimo de 10% ao confirmar
              </label>
            )}

            <button
              type="submit"
              disabled={savingRec}
              className="w-full py-2.5 rounded-xl bg-[#0f2544] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingRec ? 'A guardar...' : 'Agendar recorrente'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h2 className="font-bold text-base">
              Movimentações agendadas ({recurringTransactions.length})
            </h2>
            {recurringTransactions.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                Nenhuma entrada ou despesa recorrente programada.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {recurringTransactions.map((rec) => (
                  <div
                    key={rec.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm">{rec.description}</span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800">
                          {rec.frequency === 'monthly' ? 'Mensal' : 'Semanal'}
                        </span>
                        {!rec.is_active && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800">
                            Pausada
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        {rec.type === 'income' ? 'Entrada' : 'Despesa'} • {accMap.get(rec.account_id)?.name} • Próx.:{' '}
                        {formatDateMZ(rec.next_due_date)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-sm font-bold tabular-nums ${
                          rec.type === 'income' ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {formatMT(rec.amount)}
                      </span>
                      {rec.is_active && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              if (rec.type === 'expense' && !rec.category_id) {
                                onToast('Seleccione uma categoria para continuar.');
                                return;
                              }
                              await confirmRecurring(rec.id);
                              onToast(`"${rec.description}" confirmada e lançada na conta.`);
                            } catch (err) {
                              onToast(
                                err instanceof Error
                                  ? err.message
                                  : 'Não foi possível confirmar a movimentação recorrente.'
                              );
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[#0f2544] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Confirmar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleRecurringActive(rec.id, !rec.is_active)}
                        className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                      >
                        {rec.is_active ? 'Pausar' : 'Activar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteRecurring(rec.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ABA 3: REGRAS DE TAXAS DE TRANSFERÊNCIA */}
      {subTab === 'fee_rules' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateFeeRule}
            className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3.5 h-fit"
          >
            <div>
              <h2 className="font-bold text-base">Nova regra de taxa automática</h2>
              <p className="text-xs text-slate-500">
                Usada automaticamente ao transferir entre contas correspondentes.
              </p>
            </div>
            <input
              type="text"
              required
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder="Nome (Ex.: M-Pesa → BCI até 5.000 MT)"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={ruleFromAcc}
                onChange={(e) => setRuleFromAcc(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">Qualquer origem</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    De: {a.name}
                  </option>
                ))}
              </select>
              <select
                value={ruleToAcc}
                onChange={(e) => setRuleToAcc(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">Qualquer destino</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    Para: {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={ruleFromType}
                onChange={(e) => setRuleFromType(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">Tipo origem: qualquer</option>
                <option value="mobile_wallet">Carteira móvel</option>
                <option value="bank">Banco</option>
                <option value="cash">Dinheiro físico</option>
              </select>
              <select
                value={ruleToType}
                onChange={(e) => setRuleToType(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">Tipo destino: qualquer</option>
                <option value="mobile_wallet">Carteira móvel</option>
                <option value="bank">Banco</option>
                <option value="cash">Dinheiro físico</option>
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select
                value={ruleFeeType}
                onChange={(e) => setRuleFeeType(e.target.value as FeeRuleType)}
                className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="fixed">Valor fixo</option>
                <option value="percentage">Percentagem</option>
                <option value="fixed_plus_percentage">Fixo + %</option>
              </select>
              <input
                type="text"
                inputMode="decimal"
                value={ruleFixedFee}
                onChange={(e) => setRuleFixedFee(e.target.value)}
                placeholder="Fixo (MT)"
                className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs tabular-nums"
              />
              <input
                type="text"
                inputMode="decimal"
                value={rulePctFee}
                onChange={(e) => setRulePctFee(e.target.value)}
                placeholder="Taxa (%)"
                className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs tabular-nums"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                inputMode="decimal"
                value={ruleMin}
                onChange={(e) => setRuleMin(e.target.value)}
                placeholder="Mínimo (MT)"
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <input
                type="text"
                inputMode="decimal"
                value={ruleMax}
                onChange={(e) => setRuleMax(e.target.value)}
                placeholder="Máximo (opcional)"
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <select
              value={ruleMode}
              onChange={(e) => setRuleMode(e.target.value as FeeMode)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="additional">Cobrança adicional ao saldo de origem</option>
              <option value="deducted">Retirada do valor da transferência</option>
            </select>
            <button
              type="submit"
              disabled={savingRule}
              className="w-full py-2.5 rounded-xl bg-[#0f2544] text-white text-sm font-semibold cursor-pointer"
            >
              {savingRule ? 'A guardar...' : 'Guardar regra de taxa'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h2 className="font-bold text-base">Regras configuradas ({feeRules.length})</h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {feeRules.map((r) => (
                <div key={r.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-sm">{r.name}</p>
                    <p className="text-xs text-slate-500">
                      {r.fee_type === 'fixed'
                        ? `Taxa fixa: ${formatMT(r.fixed_fee)}`
                        : r.fee_type === 'percentage'
                        ? `Percentagem: ${r.percentage_fee}%`
                        : `${formatMT(r.fixed_fee)} + ${r.percentage_fee}%`}{' '}
                      • {r.default_fee_mode === 'additional' ? 'Adicional' : 'Deduzida'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteFeeRule(r.id);
                      onToast('Regra eliminada.');
                    }}
                    className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ABA 4: GESTÃO DE CATEGORIAS */}
      {subTab === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveCategory}
            className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3.5 h-fit"
          >
            <h2 className="font-bold text-base">
              {editingCatId ? 'Editar categoria' : 'Nova categoria'}
            </h2>
            {!editingCatId && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCatType('income')}
                  className={`py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                    catType === 'income' ? 'bg-emerald-600 text-white' : 'bg-slate-100 dark:bg-slate-800'
                  }`}
                >
                  Rendimento
                </button>
                <button
                  type="button"
                  onClick={() => setCatType('expense')}
                  className={`py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                    catType === 'expense' ? 'bg-red-600 text-white' : 'bg-slate-100 dark:bg-slate-800'
                  }`}
                >
                  Despesa
                </button>
              </div>
            )}
            <input
              type="text"
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Nome da categoria..."
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <div className="flex gap-2">
              {editingCatId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCatId(null);
                    setCatName('');
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs cursor-pointer"
                >
                  Cancelar
                </button>
              )}
              <button
                type="submit"
                disabled={savingCat}
                className="flex-1 py-2 rounded-xl bg-[#0f2544] text-white text-sm font-semibold cursor-pointer"
              >
                {editingCatId ? 'Guardar alterações' : 'Criar categoria'}
              </button>
            </div>
          </form>

          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {(['income', 'expense'] as const).map((t) => (
              <div
                key={t}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5"
              >
                <h3 className="font-bold text-sm mb-3">
                  {t === 'income' ? 'Categorias de Entradas' : 'Categorias de Despesas'}
                </h3>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {categories
                    .filter((c) => c.type === t)
                    .map((c) => (
                      <div key={c.id} className="py-2 flex items-center justify-between gap-2">
                        <span className="text-sm">
                          {c.name}
                          {c.is_system && (
                            <span className="ml-1.5 text-[10px] text-slate-400">(sistema)</span>
                          )}
                        </span>
                        {!c.is_system && (
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCatId(c.id);
                                setCatName(c.name);
                              }}
                              className="p-1 text-slate-400 hover:text-[#0f2544] cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteCategory(c.id);
                                onToast('Categoria eliminada.');
                              }}
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal de confirmação de eliminação */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-5 space-y-4 shadow-xl">
            <h3 className="font-bold text-base text-slate-900 dark:text-white">
              Confirmar eliminação
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Tem a certeza de que pretende eliminar{' '}
              <strong>
                {deleteTarget.kind === 'transfer'
                  ? deleteTarget.label
                  : `${deleteTarget.tx.description || 'esta movimentação'} (${formatMT(deleteTarget.tx.amount)})`}
              </strong>
              ? Os saldos, reservas e relatórios serão recalculados automaticamente.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl text-sm text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'A eliminar...' : 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal explícito de reconciliação de dízimo */}
      {reconcilePrompt && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-amber-300 dark:border-amber-800 max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="font-bold text-base text-slate-900 dark:text-white">
                  Reconciliação explícita de dízimo
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
                  {reconcilePrompt.message}
                </p>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200">
              Os pagamentos de dízimo já efectuados <strong>NÃO serão apagados</strong>. O excedente de{' '}
              <strong>{formatMT(reconcilePrompt.overpaidAmount)}</strong> ficará registado no histórico de auditoria como crédito de dízimo.
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReconcilePrompt(null)}
                className="px-4 py-2 rounded-xl text-sm text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmReconcileDelete}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'A reconciliar...' : 'Confirmar e reconciliar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
