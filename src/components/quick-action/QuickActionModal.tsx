import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  PiggyBank,
  Mic,
  MicOff,
  AlertTriangle,
  Plus,
  RotateCcw,
  CheckCircle2,
  Info,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { useVoiceInput } from '../../hooks/useVoiceInput';
import { matchTransferFeeRule } from '../../utils/feeCalculator';
import {
  formatMT,
  fromCents,
  multiplyRateExact,
  parseAmountInput,
  subtractExact,
  sumExact,
  toCents,
  todayISO,
} from '../../lib/money';
import type {
  FeeMode,
  FeeReserveSource,
  QuickActionType,
  TransactionRecord,
} from '../../types/finance';

interface QuickActionModalProps {
  initialTab?: QuickActionType;
  editingTransaction?: TransactionRecord | null;
  repeatFrom?: TransactionRecord | null;
  defaultAccountId?: string;
  defaultGoalId?: string;
  onClose: () => void;
  onSuccessToast?: (msg: string) => void;
}

const QUICK_AMOUNTS = [100, 500, 1000, 2500, 5000, 10000];

export const QuickActionModal: React.FC<QuickActionModalProps> = ({
  initialTab = 'expense',
  editingTransaction = null,
  repeatFrom = null,
  defaultAccountId,
  defaultGoalId,
  onClose,
  onSuccessToast,
}) => {
  const {
    accounts,
    categories,
    savingsCategories,
    savingsGoals,
    savingsGoalAccounts,
    transactions,
    feeRules,
    settings,
    createIncome,
    updateIncome,
    createExpense,
    updateExpense,
    createTransfer,
    createCategory,
    createSavingsGoal,
    recordSavingsAllocation,
  } = useFinance();

  const isEditing = Boolean(editingTransaction);
  const titheRate = settings?.default_tithe_rate ?? 0.1;

  const [tab, setTab] = useState<QuickActionType>(() => {
    if (editingTransaction) {
      return editingTransaction.type === 'income' ? 'income' : 'expense';
    }
    if (repeatFrom) {
      return repeatFrom.type === 'income' ? 'income' : 'expense';
    }
    return initialTab;
  });

  // Campos comuns
  const [amountRaw, setAmountRaw] = useState<string>(() => {
    const src = editingTransaction || repeatFrom;
    return src ? String(src.amount) : '';
  });
  const [description, setDescription] = useState<string>(() => {
    const src = editingTransaction || repeatFrom;
    return src ? src.description : '';
  });
  const [date, setDate] = useState<string>(() =>
    editingTransaction ? editingTransaction.transaction_date : todayISO()
  );
  const [notes, setNotes] = useState<string>(() => {
    const src = editingTransaction || repeatFrom;
    return src ? src.notes : '';
  });

  // Conta e Categoria (Entrada / Despesa / Poupança)
  const [accountId, setAccountId] = useState<string>(() => {
    const src = editingTransaction || repeatFrom;
    if (src) return src.account_id;
    if (defaultAccountId) return defaultAccountId;
    return accounts[0]?.id ?? '';
  });
  const [categoryId, setCategoryId] = useState<string>(() => {
    const src = editingTransaction || repeatFrom;
    return src?.category_id ?? '';
  });

  // Dízimo (activado por predefinição nas entradas!)
  const [applyTithe, setApplyTithe] = useState<boolean>(() => {
    if (editingTransaction) return editingTransaction.apply_tithe;
    if (repeatFrom) return repeatFrom.apply_tithe;
    return settings?.default_tithe_enabled ?? true;
  });

  // Nova categoria inline
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [creatingCat, setCreatingCat] = useState(false);

  // Campos Poupança (tab === 'savings')
  const [goalId, setGoalId] = useState<string>(() => {
    if (defaultGoalId) return defaultGoalId;
    return savingsGoals.find((g) => g.status !== 'paused')?.id ?? savingsGoals[0]?.id ?? '';
  });
  const [showNewGoalInline, setShowNewGoalInline] = useState(false);
  const [newGoalName, setNewGoalName] = useState('');
  const [newGoalTargetRaw, setNewGoalTargetRaw] = useState('');
  const [newGoalCategory, setNewGoalCategory] = useState('Objectivos pessoais');
  const [creatingGoal, setCreatingGoal] = useState(false);

  // Campos Transferência
  const [fromAccountId, setFromAccountId] = useState<string>(() => {
    if (defaultAccountId) return defaultAccountId;
    return accounts.find((a) => a.name === 'M-Pesa')?.id ?? accounts[0]?.id ?? '';
  });
  const [toAccountId, setToAccountId] = useState<string>(() => {
    const bci = accounts.find((a) => a.name === 'BCI')?.id;
    if (bci && bci !== (defaultAccountId || accounts.find((a) => a.name === 'M-Pesa')?.id)) {
      return bci;
    }
    return accounts.find((a) => a.id !== (defaultAccountId || accounts[0]?.id))?.id ?? '';
  });
  const [feeEnabled, setFeeEnabled] = useState<boolean>(true);
  const [feeInputMode, setFeeInputMode] = useState<'auto' | 'manual'>('auto');
  const [autoAdjustedFeeRaw, setAutoAdjustedFeeRaw] = useState<string | null>(null);
  const [manualFeeRaw, setManualFeeRaw] = useState<string>('0');
  const [feeMode, setFeeMode] = useState<FeeMode>('additional');

  // Preservar reservas em transferências
  const [moveTitheReserve, setMoveTitheReserve] = useState<boolean>(false);
  const [titheMoveRaw, setTitheMoveRaw] = useState<string>('0');
  const [savingsMovesRaw, setSavingsMovesRaw] = useState<Record<string, string>>({});
  const [feeReserveSource, setFeeReserveSource] = useState<FeeReserveSource>('available');
  const [feeSavingsGoalId, setFeeSavingsGoalId] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { isSupported, isListening, voiceError, startListening, stopListening } = useVoiceInput(
    (transcript) => {
      setDescription((prev) => (prev ? `${prev} ${transcript}` : transcript));
    }
  );

  const filteredCategories = useMemo(
    () =>
      categories.filter(
        (c) => c.type === (tab === 'income' ? 'income' : 'expense') && !c.is_system
      ),
    [categories, tab]
  );

  useEffect(() => {
    if (tab !== 'income' && tab !== 'expense') return;
    if (!filteredCategories.some((c) => c.id === categoryId)) {
      setCategoryId(filteredCategories[0]?.id ?? '');
    }
  }, [tab, filteredCategories, categoryId]);

  const parsedAmount = parseAmountInput(amountRaw);
  const selectedAccount = accounts.find((a) => a.id === accountId);
  const selectedGoal = savingsGoals.find((g) => g.id === goalId);
  const fromAccount = accounts.find((a) => a.id === fromAccountId);
  const toAccount = accounts.find((a) => a.id === toAccountId);

  // Reservas de poupança existentes na conta de origem
  const fromAccountSavingsGoals = useMemo(
    () =>
      savingsGoalAccounts
        .filter((sa) => sa.account_id === fromAccountId && sa.reserved_amount > 0)
        .map((sa) => ({
          ...sa,
          goalName: savingsGoals.find((g) => g.id === sa.goal_id)?.name ?? 'Objectivo',
        })),
    [savingsGoalAccounts, fromAccountId, savingsGoals]
  );

  // Resetar reservas movidas quando a conta de origem muda
  useEffect(() => {
    setSavingsMovesRaw({});
    setMoveTitheReserve(false);
    setTitheMoveRaw('0');
    setFeeReserveSource('available');
    setFeeSavingsGoalId(fromAccountSavingsGoals[0]?.goal_id ?? '');
  }, [fromAccountId]);

  // Cálculo automático de taxa de transferência
  const autoFeeMatch = useMemo(
    () => matchTransferFeeRule(feeRules, fromAccount, toAccount, parsedAmount),
    [feeRules, fromAccount, toAccount, parsedAmount]
  );

  useEffect(() => {
    setAutoAdjustedFeeRaw(null);
    if (feeInputMode === 'auto' && autoFeeMatch.rule) {
      setFeeMode(autoFeeMatch.feeMode);
    }
  }, [feeInputMode, autoFeeMatch.rule?.id, autoFeeMatch.calculatedFee, autoFeeMatch.feeMode]);

  const effectiveFee = !feeEnabled
    ? 0
    : feeInputMode === 'auto'
    ? autoAdjustedFeeRaw !== null
      ? parseAmountInput(autoAdjustedFeeRaw)
      : autoFeeMatch.calculatedFee
    : parseAmountInput(manualFeeRaw);

  const feeMethodLabel = !feeEnabled
    ? 'Sem taxa'
    : feeInputMode === 'auto'
    ? autoAdjustedFeeRaw !== null
      ? 'Automática ajustada'
      : autoFeeMatch.rule
      ? `Automática (${autoFeeMatch.rule.name})`
      : 'Automática (0,00 MT)'
    : 'Manual';

  const transferTotalDebited =
    feeMode === 'additional'
      ? fromCents(toCents(parsedAmount) + toCents(effectiveFee))
      : parsedAmount;

  const transferNetReceived =
    feeMode === 'additional'
      ? parsedAmount
      : Math.max(0, fromCents(toCents(parsedAmount) - toCents(effectiveFee)));

  const parsedTitheMove = moveTitheReserve ? parseAmountInput(titheMoveRaw) : 0;

  const parsedSavingsMoves = useMemo(
    () =>
      fromAccountSavingsGoals
        .map((g) => ({
          goal_id: g.goal_id,
          goalName: g.goalName,
          availableInAccount: g.reserved_amount,
          amount: parseAmountInput(savingsMovesRaw[g.goal_id] ?? '0'),
        }))
        .filter((m) => m.amount > 0),
    [fromAccountSavingsGoals, savingsMovesRaw]
  );

  const totalSavingsMoved = useMemo(
    () => sumExact(parsedSavingsMoves.map((m) => m.amount)),
    [parsedSavingsMoves]
  );

  // Verificar se a transferência utiliza reservas da conta de origem
  const transferTouchesReserves = useMemo(() => {
    if (tab !== 'transfer' || !fromAccount || transferTotalDebited <= 0) return false;
    return (
      (fromAccount.savings_reserved > 0 || fromAccount.tithe_reserved > 0) &&
      transferTotalDebited > fromAccount.available_balance
    );
  }, [tab, fromAccount, transferTotalDebited]);

  const feeNeedsReserveSelection = useMemo(() => {
    if (tab !== 'transfer' || !fromAccount || !feeEnabled || effectiveFee <= 0) return false;
    return (
      fromAccount.savings_reserved > 0 &&
      fromAccount.available_balance < effectiveFee
    );
  }, [tab, fromAccount, feeEnabled, effectiveFee]);

  // Cálculo prévio do dízimo na entrada
  const previewTithe = tab === 'income' && applyTithe ? multiplyRateExact(parsedAmount, titheRate) : 0;
  const previewAvailableAdded = tab === 'income' ? subtractExact(parsedAmount, previewTithe) : 0;

  // Aviso não-bloqueante de saldo insuficiente nas despesas
  const expenseInsufficientWarning = useMemo(() => {
    if (tab !== 'expense' || !selectedAccount || parsedAmount <= 0) return null;
    const avail = selectedAccount.available_balance;
    const real = selectedAccount.real_balance;
    if (parsedAmount > real) {
      return `Saldo insuficiente em ${selectedAccount.name} (real: ${formatMT(real)}). O registo deixará a conta com saldo negativo de ${formatMT(subtractExact(real, parsedAmount))}. Pode continuar se desejar.`;
    }
    if (parsedAmount > avail) {
      return `Atenção: esta despesa ultrapassa o saldo disponível (${formatMT(avail)}) de ${selectedAccount.name} e afectará valores reservados (dízimo/poupança). Pode continuar, mas reveja as suas reservas.`;
    }
    return null;
  }, [tab, selectedAccount, parsedAmount]);

  // Aviso de saldo insuficiente na transferência (permite saldo negativo se não houver conflito de reservas)
  const transferInsufficientWarning = useMemo(() => {
    if (tab !== 'transfer' || !fromAccount || transferTotalDebited <= 0) return null;
    const feeCoveredBySavings = feeReserveSource === 'savings' ? effectiveFee : 0;
    const availAfterMovedReserves = fromCents(
      toCents(fromAccount.available_balance) +
        toCents(parsedTitheMove) +
        toCents(totalSavingsMoved) +
        toCents(feeCoveredBySavings)
    );
    if (transferTotalDebited > fromAccount.real_balance) {
      return `Saldo insuficiente em ${fromAccount.name} (real: ${formatMT(fromAccount.real_balance)}). A transferência deixará a conta com saldo negativo de ${formatMT(subtractExact(fromAccount.real_balance, transferTotalDebited))}. Pode continuar se desejar.`;
    }
    if (transferTotalDebited > availAfterMovedReserves) {
      return `Esta transferência utiliza ${formatMT(subtractExact(transferTotalDebited, Math.max(0, availAfterMovedReserves)))} acima do saldo disponível livre. Indique abaixo quais reservas de poupança ou dízimo acompanham a transferência.`;
    }
    return null;
  }, [tab, fromAccount, transferTotalDebited, parsedTitheMove, totalSavingsMoved, feeReserveSource, effectiveFee]);

  // Aviso de saldo insuficiente na poupança (impede dupla reserva)
  const savingsInsufficientWarning = useMemo(() => {
    if (tab !== 'savings' || !selectedAccount || parsedAmount <= 0) return null;
    if (parsedAmount > selectedAccount.available_balance) {
      return `Saldo disponível insuficiente em ${selectedAccount.name} (${formatMT(selectedAccount.available_balance)} disponíveis). Não é possível reservar dinheiro já utilizado ou reservado noutro objectivo/dízimo.`;
    }
    return null;
  }, [tab, selectedAccount, parsedAmount]);

  const recentRepeatable = useMemo(
    () =>
      transactions
        .filter((t) => (t.type === 'income' || t.type === 'expense') && !t.is_transfer_fee)
        .slice(0, 4),
    [transactions]
  );

  const handleRepeatFill = (tx: TransactionRecord) => {
    setTab(tx.type === 'income' ? 'income' : 'expense');
    setAmountRaw(String(tx.amount));
    setDescription(tx.description);
    setAccountId(tx.account_id);
    if (tx.category_id) setCategoryId(tx.category_id);
    setNotes(tx.notes || '');
    setApplyTithe(tx.type === 'income' ? tx.apply_tithe : false);
    setDate(todayISO());
  };

  const handleCreateInlineCategory = async () => {
    if (!newCatName.trim()) return;
    setCreatingCat(true);
    try {
      const created = await createCategory({
        name: newCatName.trim(),
        type: tab === 'income' ? 'income' : 'expense',
      });
      setCategoryId(created.id);
      setNewCatName('');
      setShowNewCat(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar categoria.');
    } finally {
      setCreatingCat(false);
    }
  };

  const handleCreateInlineGoal = async () => {
    const target = parseAmountInput(newGoalTargetRaw);
    if (!newGoalName.trim() || target <= 0) {
      setErrorMsg('Indique o nome e a meta (valor > 0 MT) do novo objectivo.');
      return;
    }
    setCreatingGoal(true);
    setErrorMsg(null);
    try {
      await createSavingsGoal({
        name: newGoalName.trim(),
        category: newGoalCategory,
        target_amount: target,
        start_date: todayISO(),
        status: 'active',
      });
      setNewGoalName('');
      setNewGoalTargetRaw('');
      setShowNewGoalInline(false);
      onSuccessToast?.('Novo objectivo de poupança criado!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar objectivo.');
    } finally {
      setCreatingGoal(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (parsedAmount <= 0) {
      setErrorMsg('Introduza um valor válido superior a 0 MT.');
      return;
    }

    setSubmitting(true);
    try {
      if (tab === 'income') {
        if (!accountId) throw new Error('Seleccione a conta de destino.');
        if (isEditing && editingTransaction) {
          const res = await updateIncome({
            transaction_id: editingTransaction.id,
            account_id: accountId,
            category_id: categoryId || null,
            amount: parsedAmount,
            description: description.trim() || 'Entrada',
            transaction_date: date,
            notes,
            apply_tithe: applyTithe,
          });
          onSuccessToast?.(
            res.tithe_reconciliation_warning
              ? `Entrada actualizada. Atenção: existe crédito de dízimo pago de ${formatMT(res.tithe_credit)} (ver módulo Dízimo).`
              : 'Entrada actualizada com sucesso!'
          );
        } else {
          const res = await createIncome({
            account_id: accountId,
            category_id: categoryId || null,
            amount: parsedAmount,
            description: description.trim() || 'Entrada',
            transaction_date: date,
            notes,
            apply_tithe: applyTithe,
          });
          onSuccessToast?.(
            applyTithe
              ? `Entrada de ${formatMT(parsedAmount)} registada (${formatMT(res.tithe_reserved)} reservados para dízimo).`
              : `Entrada de ${formatMT(parsedAmount)} registada sem reserva de dízimo.`
          );
        }
      } else if (tab === 'expense') {
        if (!accountId) throw new Error('A selecção da conta ou carteira de origem é obrigatória.');
        if (isEditing && editingTransaction) {
          await updateExpense({
            transaction_id: editingTransaction.id,
            account_id: accountId,
            category_id: categoryId || null,
            amount: parsedAmount,
            description: description.trim() || 'Despesa',
            transaction_date: date,
            notes,
          });
          onSuccessToast?.('Despesa actualizada com sucesso!');
        } else {
          await createExpense({
            account_id: accountId,
            category_id: categoryId || null,
            amount: parsedAmount,
            description: description.trim() || 'Despesa',
            transaction_date: date,
            notes,
          });
          onSuccessToast?.(`Despesa de ${formatMT(parsedAmount)} registada com sucesso.`);
        }
      } else if (tab === 'savings') {
        if (!goalId) throw new Error('Seleccione o objectivo de poupança.');
        if (!accountId) throw new Error('Seleccione a carteira de origem.');
        if (selectedAccount && parsedAmount > selectedAccount.available_balance) {
          throw new Error(
            `Saldo disponível insuficiente em ${selectedAccount.name} (${formatMT(selectedAccount.available_balance)} disponíveis).`
          );
        }
        await recordSavingsAllocation({
          goal_id: goalId,
          account_id: accountId,
          allocation_type: 'deposit',
          amount: parsedAmount,
          allocation_date: date,
          notes: description.trim() || notes,
          idempotency_key: crypto.randomUUID(),
        });
        onSuccessToast?.(
          `Reservados ${formatMT(parsedAmount)} de ${selectedAccount?.name} para "${selectedGoal?.name}"!`
        );
      } else {
        if (!fromAccountId || !toAccountId) {
          throw new Error('Seleccione a conta de origem e a conta de destino.');
        }
        if (fromAccountId === toAccountId) {
          throw new Error('A conta de origem e a conta de destino não podem ser iguais.');
        }
        if (feeMode === 'deducted' && effectiveFee >= parsedAmount) {
          throw new Error('A taxa retirada da transferência deve ser inferior ao valor transferido.');
        }
        if (parsedTitheMove > (fromAccount?.tithe_reserved ?? 0)) {
          throw new Error(
            `A reserva de dízimo a transferir (${formatMT(parsedTitheMove)}) excede o reservado em ${fromAccount?.name}.`
          );
        }
        if (sumExact([parsedTitheMove, totalSavingsMoved]) > transferNetReceived) {
          throw new Error(
            `A soma das reservas acompanhadas (${formatMT(sumExact([parsedTitheMove, totalSavingsMoved]))}) excede o valor recebido no destino (${formatMT(transferNetReceived)}).`
          );
        }
        if (feeEnabled && effectiveFee > 0 && feeReserveSource === 'savings' && !feeSavingsGoalId) {
          throw new Error('Seleccione o objectivo de poupança cuja reserva cobre a taxa de envio.');
        }

        await createTransfer({
          from_account_id: fromAccountId,
          to_account_id: toAccountId,
          amount: parsedAmount,
          fee_amount: effectiveFee,
          fee_mode: feeMode,
          fee_rule_id: feeEnabled && feeInputMode === 'auto' ? autoFeeMatch.rule?.id ?? null : null,
          tithe_reserve_transferred: parsedTitheMove,
          savings_moves: parsedSavingsMoves.map((m) => ({ goal_id: m.goal_id, amount: m.amount })),
          fee_reserve_source: feeEnabled && effectiveFee > 0 ? feeReserveSource : 'available',
          fee_savings_goal_id:
            feeEnabled && effectiveFee > 0 && feeReserveSource === 'savings'
              ? feeSavingsGoalId
              : null,
          transfer_date: date,
          description: description.trim(),
          notes,
        });
        onSuccessToast?.(
          effectiveFee > 0
            ? `Transferência concluída: ${formatMT(transferNetReceived)} recebidos (taxa de ${formatMT(effectiveFee)} registada como despesa financeira).`
            : `Transferência de ${formatMT(parsedAmount)} concluída com sucesso.`
        );
      }

      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ocorreu um erro ao guardar.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-2xl w-full max-w-lg max-h-[92dvh] flex flex-col shadow-2xl">
        {/* Cabeçalho */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="font-bold text-base text-slate-900 dark:text-white">
              {isEditing
                ? tab === 'income'
                  ? 'Editar entrada'
                  : 'Editar despesa'
                : 'Nova movimentação'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Registo rápido em Meticais (MT)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Selector de tipo (4 acções rápidas: Entrada, Despesa, Transferência, Poupança) */}
        {!isEditing && (
          <div className="px-5 pt-4">
            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
              <button
                id="tab-quick-income"
                type="button"
                onClick={() => setTab('income')}
                className={`py-2 px-1.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 transition cursor-pointer ${
                  tab === 'income'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60'
                }`}
              >
                <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
                <span>Entrada</span>
              </button>
              <button
                id="tab-quick-expense"
                type="button"
                onClick={() => setTab('expense')}
                className={`py-2 px-1.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 transition cursor-pointer ${
                  tab === 'expense'
                    ? 'bg-red-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60'
                }`}
              >
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                <span>Despesa</span>
              </button>
              <button
                id="tab-quick-transfer"
                type="button"
                onClick={() => setTab('transfer')}
                className={`py-2 px-1.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 transition cursor-pointer ${
                  tab === 'transfer'
                    ? 'bg-[#0f2544] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                <span>Transf.</span>
              </button>
              <button
                id="tab-quick-savings"
                type="button"
                onClick={() => setTab('savings')}
                className={`py-2 px-1.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 transition cursor-pointer ${
                  tab === 'savings'
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60'
                }`}
              >
                <PiggyBank className="w-3.5 h-3.5 shrink-0" />
                <span>Poupança</span>
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300"
              >
                {errorMsg}
              </div>
            )}

            {/* Repetir movimentação anterior */}
            {!isEditing && (tab === 'income' || tab === 'expense') && recentRepeatable.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1.5 flex items-center gap-1">
                  <RotateCcw className="w-3 h-3" /> Repetir anterior
                </p>
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {recentRepeatable.map((tx) => (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => handleRepeatFill(tx)}
                      className="shrink-0 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:border-[#0f2544] text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      {tx.description || (tx.type === 'income' ? 'Entrada' : 'Despesa')} •{' '}
                      <span className="font-semibold tabular-nums">{formatMT(tx.amount)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Valor + sugestões rápidas */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                {tab === 'income'
                  ? 'Valor recebido (MT) *'
                  : tab === 'expense'
                  ? 'Valor da despesa (MT) *'
                  : tab === 'savings'
                  ? 'Valor a reservar para poupança (MT) *'
                  : 'Valor da transferência (MT) *'}
              </label>
              <div className="relative">
                <input
                  id="quick-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  autoFocus
                  value={amountRaw}
                  onChange={(e) => setAmountRaw(e.target.value)}
                  placeholder="0,00"
                  className="w-full pr-14 pl-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-2xl font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0f2544]"
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">
                  MT
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {QUICK_AMOUNTS.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setAmountRaw(String(val))}
                    className="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 tabular-nums cursor-pointer"
                  >
                    {val.toLocaleString('pt-MZ')} MT
                  </button>
                ))}
              </div>
            </div>

            {/* CAMPOS POUPANÇA (Adicionar dinheiro à poupança) */}
            {tab === 'savings' && (
              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                      Objectivo de poupança *
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowNewGoalInline((s) => !s)}
                      className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Novo objectivo
                    </button>
                  </div>
                  <select
                    id="quick-savings-goal"
                    value={goalId}
                    onChange={(e) => setGoalId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {savingsGoals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} (Poupado: {formatMT(g.accumulated_amount)} / Falta:{' '}
                        {formatMT(g.remaining_amount)})
                      </option>
                    ))}
                  </select>
                </div>

                {showNewGoalInline && (
                  <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900 space-y-2.5">
                    <p className="text-xs font-bold text-teal-900 dark:text-teal-200">
                      Criar novo objectivo de poupança
                    </p>
                    <input
                      type="text"
                      value={newGoalName}
                      onChange={(e) => setNewGoalName(e.target.value)}
                      placeholder="Nome (Ex.: Comprar computador)"
                      className="w-full px-3 py-2 rounded-lg border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 text-sm"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={newGoalTargetRaw}
                        onChange={(e) => setNewGoalTargetRaw(e.target.value)}
                        placeholder="Meta (MT)"
                        className="px-3 py-2 rounded-lg border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 text-sm tabular-nums"
                      />
                      <select
                        value={newGoalCategory}
                        onChange={(e) => setNewGoalCategory(e.target.value)}
                        className="px-2.5 py-2 rounded-lg border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 text-xs"
                      >
                        {(savingsCategories.length > 0
                          ? savingsCategories.map((c) => c.name)
                          : [
                              'Reserva de emergência',
                              'Comprar algo importante',
                              'Investimentos',
                              'Objectivos pessoais',
                              'Outros',
                            ]
                        ).map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={creatingGoal}
                      onClick={handleCreateInlineGoal}
                      className="px-3.5 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      {creatingGoal ? 'A criar...' : 'Guardar objectivo'}
                    </button>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                    Carteira de origem *
                  </label>
                  <select
                    id="quick-savings-account"
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} (Disponível: {formatMT(acc.available_balance)})
                      </option>
                    ))}
                  </select>
                </div>

                {selectedAccount && selectedGoal && parsedAmount > 0 && (
                  <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600 dark:text-slate-300">
                        Saldo real de {selectedAccount.name}
                      </span>
                      <span className="font-semibold tabular-nums">
                        {formatMT(selectedAccount.real_balance)} (inalterado)
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600 dark:text-slate-300">
                        Novo disponível em {selectedAccount.name}
                      </span>
                      <span className="font-bold tabular-nums">
                        {formatMT(subtractExact(selectedAccount.available_balance, parsedAmount))}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-teal-200/70 dark:border-teal-900">
                      <span className="text-slate-600 dark:text-slate-300">
                        Poupado em {selectedGoal.name}
                      </span>
                      <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatMT(sumExact([selectedGoal.accumulated_amount, parsedAmount]))} /{' '}
                        {formatMT(selectedGoal.target_amount)}
                      </span>
                    </div>
                  </div>
                )}

                {savingsInsufficientWarning && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{savingsInsufficientWarning}</span>
                  </div>
                )}
              </div>
            )}

            {/* Descrição com introdução por voz */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                Descrição {tab === 'income' || tab === 'expense' ? '*' : '(opcional)'}
              </label>
              <div className="flex gap-2">
                <input
                  id="quick-description"
                  type="text"
                  required={tab === 'income' || tab === 'expense'}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={
                    tab === 'income'
                      ? 'Ex.: Salário de Dezembro, Venda de serviço...'
                      : tab === 'expense'
                      ? 'Ex.: Supermercado, Transporte, Recarga...'
                      : tab === 'savings'
                      ? 'Ex.: Reforço mensal para computador...'
                      : 'Ex.: Reforço de conta BCI'
                  }
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0f2544]"
                />
                <button
                  type="button"
                  onClick={isListening ? stopListening : startListening}
                  disabled={!isSupported}
                  title={
                    isSupported
                      ? isListening
                        ? 'Parar gravação de voz'
                        : 'Ditar descrição por voz'
                      : 'Introdução por voz não suportada neste navegador'
                  }
                  className={`px-3 rounded-xl border flex items-center justify-center transition cursor-pointer disabled:opacity-40 ${
                    isListening
                      ? 'bg-red-600 border-red-600 text-white animate-pulse'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              </div>
              {isListening && (
                <p className="text-xs text-red-600 dark:text-red-400 mt-1">
                  A ouvir... fale a descrição e reveja o texto antes de guardar.
                </p>
              )}
              {voiceError && <p className="text-xs text-amber-600 mt-1">{voiceError}</p>}
            </div>

            {/* CAMPOS ENTRADA E DESPESA */}
            {(tab === 'income' || tab === 'expense') && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                      {tab === 'income' ? 'Conta de destino *' : 'Conta de origem *'}
                    </label>
                    <select
                      id="quick-account"
                      required
                      value={accountId}
                      onChange={(e) => setAccountId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0f2544]"
                    >
                      {accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} (Disp.: {formatMT(acc.available_balance)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                        Categoria
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowNewCat((s) => !s)}
                        className="text-xs font-semibold text-[#0f2544] dark:text-sky-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" /> Nova
                      </button>
                    </div>
                    <select
                      id="quick-category"
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0f2544]"
                    >
                      {filteredCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {showNewCat && (
                  <div className="flex gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    <input
                      type="text"
                      value={newCatName}
                      onChange={(e) => setNewCatName(e.target.value)}
                      placeholder="Nome da nova categoria..."
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                    />
                    <button
                      type="button"
                      onClick={handleCreateInlineCategory}
                      disabled={creatingCat}
                      className="px-3 py-1.5 rounded-lg bg-[#0f2544] text-white text-xs font-semibold cursor-pointer"
                    >
                      Adicionar
                    </button>
                  </div>
                )}

                {tab === 'income' && (
                  <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 space-y-2.5">
                    <label className="flex items-center justify-between gap-3 cursor-pointer">
                      <div>
                        <span className="text-sm font-semibold text-slate-900 dark:text-white block">
                          Aplicar dízimo de {(titheRate * 100).toFixed(0)}%
                        </span>
                        <span className="text-xs text-slate-600 dark:text-slate-400">
                          Reserva associada a esta conta sem alterar o saldo real.
                        </span>
                      </div>
                      <input
                        id="quick-apply-tithe"
                        type="checkbox"
                        checked={applyTithe}
                        onChange={(e) => setApplyTithe(e.target.checked)}
                        className="w-5 h-5 accent-[#0f2544] rounded cursor-pointer"
                      />
                    </label>

                    {parsedAmount > 0 && (
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-emerald-200/70 dark:border-emerald-900/50 text-xs">
                        <div>
                          <span className="text-slate-500 block">Recebido</span>
                          <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                            {formatMT(parsedAmount)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Dízimo reservado</span>
                          <span className="font-bold tabular-nums text-amber-700 dark:text-amber-400">
                            {formatMT(previewTithe)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Disponível</span>
                          <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatMT(previewAvailableAdded)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {expenseInsufficientWarning && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200"
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>{expenseInsufficientWarning}</span>
                  </div>
                )}
              </>
            )}

            {/* CAMPOS TRANSFERÊNCIA COM TAXAS E PRESERVAÇÃO DE RESERVAS */}
            {tab === 'transfer' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                      Carteira de origem *
                    </label>
                    <select
                      id="transfer-from"
                      required
                      value={fromAccountId}
                      onChange={(e) => setFromAccountId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      {accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} (Disp.: {formatMT(acc.available_balance)} | Real:{' '}
                          {formatMT(acc.real_balance)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                      Carteira de destino *
                    </label>
                    <select
                      id="transfer-to"
                      required
                      value={toAccountId}
                      onChange={(e) => setToAccountId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      {accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} (Real: {formatMT(acc.real_balance)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Gestão de taxa de envio */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-3">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      Aplicar taxa de envio
                    </span>
                    <input
                      id="transfer-fee-toggle"
                      type="checkbox"
                      checked={feeEnabled}
                      onChange={(e) => setFeeEnabled(e.target.checked)}
                      className="w-4.5 h-4.5 accent-[#0f2544] cursor-pointer"
                    />
                  </label>

                  {feeEnabled && (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setFeeInputMode('auto')}
                          className={`py-1.5 px-3 rounded-lg text-xs font-semibold border cursor-pointer ${
                            feeInputMode === 'auto'
                              ? 'bg-[#0f2544] text-white border-[#0f2544]'
                              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          Taxa automática
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFeeInputMode('manual');
                            if (manualFeeRaw === '0' && autoFeeMatch.calculatedFee > 0) {
                              setManualFeeRaw(String(autoFeeMatch.calculatedFee));
                            }
                          }}
                          className={`py-1.5 px-3 rounded-lg text-xs font-semibold border cursor-pointer ${
                            feeInputMode === 'manual'
                              ? 'bg-[#0f2544] text-white border-[#0f2544]'
                              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          Taxa manual
                        </button>
                      </div>

                      {feeInputMode === 'auto' ? (
                        <div className="space-y-2">
                          <div className="text-xs text-slate-600 dark:text-slate-400 flex items-center justify-between bg-white dark:bg-slate-900 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700">
                            <span>
                              {autoFeeMatch.rule
                                ? `Regra: ${autoFeeMatch.rule.name}`
                                : 'Sem regra configurada (0,00 MT)'}
                            </span>
                            <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                              {formatMT(autoFeeMatch.calculatedFee)}
                            </span>
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">
                              Ajustar taxa calculada antes de confirmar (opcional):
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={
                                autoAdjustedFeeRaw !== null
                                  ? autoAdjustedFeeRaw
                                  : String(autoFeeMatch.calculatedFee)
                              }
                              onChange={(e) => setAutoAdjustedFeeRaw(e.target.value)}
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold tabular-nums"
                            />
                          </div>
                        </div>
                      ) : (
                        <div>
                          <label className="block text-xs text-slate-500 mb-1">
                            Valor da taxa (MT)
                          </label>
                          <input
                            id="transfer-manual-fee"
                            type="text"
                            inputMode="decimal"
                            value={manualFeeRaw}
                            onChange={(e) => setManualFeeRaw(e.target.value)}
                            placeholder="0,00"
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold tabular-nums"
                          />
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <span className="text-xs font-medium text-slate-500 block">
                          Forma de cobrança da taxa:
                        </span>
                        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                          <input
                            type="radio"
                            name="feeMode"
                            checked={feeMode === 'additional'}
                            onChange={() => setFeeMode('additional')}
                            className="accent-[#0f2544]"
                          />
                          Taxa adicional ao valor transferido
                        </label>
                        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                          <input
                            type="radio"
                            name="feeMode"
                            checked={feeMode === 'deducted'}
                            onChange={() => setFeeMode('deducted')}
                            className="accent-[#0f2544]"
                          />
                          Taxa descontada do valor transferido
                        </label>
                      </div>
                    </>
                  )}
                </div>

                {/* Preservar reservas de Poupança e Dízimo na transferência */}
                {fromAccount && (fromAccountSavingsGoals.length > 0 || fromAccount.tithe_reserved > 0) && (
                  <div
                    className={`p-3.5 rounded-xl border space-y-2.5 ${
                      transferTouchesReserves
                        ? 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30'
                        : 'border-sky-200 dark:border-sky-900/60 bg-sky-50/60 dark:bg-sky-950/30'
                    }`}
                  >
                    <div className="text-xs">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        Reservas associadas a {fromAccount.name}
                      </p>
                      <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                        {transferTouchesReserves
                          ? 'Atenção: esta transferência utiliza dinheiro reservado. Indique que parcelas acompanham para a carteira de destino sem duplicar poupanças ou dízimo.'
                          : 'Se desejar, pode mover reservas de poupança ou dízimo junto com esta transferência.'}
                      </p>
                    </div>

                    {fromAccountSavingsGoals.map((sg) => (
                      <div
                        key={sg.goal_id}
                        className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold truncate">{sg.goalName}</p>
                          <p className="text-[11px] text-slate-500">
                            Reservado na origem: {formatMT(sg.reserved_amount)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setSavingsMovesRaw((prev) => ({
                                ...prev,
                                [sg.goal_id]: String(
                                  Math.min(sg.reserved_amount, transferNetReceived || sg.reserved_amount)
                                ),
                              }))
                            }
                            className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold cursor-pointer"
                          >
                            Tudo
                          </button>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={savingsMovesRaw[sg.goal_id] ?? ''}
                            onChange={(e) =>
                              setSavingsMovesRaw((prev) => ({
                                ...prev,
                                [sg.goal_id]: e.target.value,
                              }))
                            }
                            placeholder="0,00"
                            className="w-24 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-right font-semibold tabular-nums"
                          />
                        </div>
                      </div>
                    ))}

                    {fromAccount.tithe_reserved > 0 && (
                      <div className="space-y-1.5 bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700">
                        <label className="flex items-center justify-between gap-2 cursor-pointer text-xs">
                          <div>
                            <span className="font-semibold block">Transferir reserva de dízimo</span>
                            <span className="text-[11px] text-slate-500">
                              Reservado na origem: {formatMT(fromAccount.tithe_reserved)}
                            </span>
                          </div>
                          <input
                            type="checkbox"
                            checked={moveTitheReserve}
                            onChange={(e) => {
                              setMoveTitheReserve(e.target.checked);
                              if (e.target.checked) {
                                setTitheMoveRaw(
                                  String(
                                    Math.min(
                                      fromAccount.tithe_reserved,
                                      transferNetReceived || fromAccount.tithe_reserved
                                    )
                                  )
                                );
                              }
                            }}
                            className="w-4 h-4 accent-[#0f2544]"
                          />
                        </label>
                        {moveTitheReserve && (
                          <input
                            type="text"
                            inputMode="decimal"
                            value={titheMoveRaw}
                            onChange={(e) => setTitheMoveRaw(e.target.value)}
                            placeholder="Valor da reserva de dízimo (MT)"
                            className="w-full px-3 py-1.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-slate-50 dark:bg-slate-950 text-xs tabular-nums"
                          />
                        )}
                      </div>
                    )}

                    {/* Origem de pagamento da taxa quando o disponível livre não chega */}
                    {feeNeedsReserveSelection && (
                      <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 space-y-2 text-xs">
                        <p className="font-semibold text-amber-900 dark:text-amber-200">
                          Cobertura da taxa ({formatMT(effectiveFee)}) — disponível livre insuficiente (
                          {formatMT(fromAccount.available_balance)}):
                        </p>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name="feeReserveSource"
                            checked={feeReserveSource === 'savings'}
                            onChange={() => setFeeReserveSource('savings')}
                          />
                          Debitar taxa da reserva de poupança:
                        </label>
                        {feeReserveSource === 'savings' && (
                          <select
                            value={feeSavingsGoalId}
                            onChange={(e) => setFeeSavingsGoalId(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                          >
                            {fromAccountSavingsGoals.map((sg) => (
                              <option key={sg.goal_id} value={sg.goal_id}>
                                {sg.goalName} (Reservado: {formatMT(sg.reserved_amount)})
                              </option>
                            ))}
                          </select>
                        )}
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name="feeReserveSource"
                            checked={feeReserveSource === 'available'}
                            onChange={() => setFeeReserveSource('available')}
                          />
                          Manter reservas intactas (deixar disponível negativo)
                        </label>
                      </div>
                    )}
                  </div>
                )}

                {/* Resumo transparente antes da confirmação (Secção 12) */}
                {parsedAmount > 0 && (
                  <div className="p-4 rounded-xl bg-[#0f2544]/5 dark:bg-[#0f2544]/30 border border-[#0f2544]/15 space-y-1.5 text-xs">
                    <p className="font-bold text-slate-900 dark:text-white mb-1">
                      Resumo da transferência
                    </p>
                    <div className="flex justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Origem → Destino</span>
                      <span className="font-semibold">
                        {fromAccount?.name} → {toAccount?.name}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Valor indicado</span>
                      <span className="font-semibold tabular-nums">{formatMT(parsedAmount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600 dark:text-slate-400">
                        Taxa ({feeMethodLabel})
                      </span>
                      <span className="font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                        {formatMT(effectiveFee)}
                      </span>
                    </div>
                    {feeEnabled && effectiveFee > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-600 dark:text-slate-400">Cobrança</span>
                        <span>
                          {feeMode === 'additional'
                            ? 'Adicional ao valor'
                            : 'Descontada do valor'}
                        </span>
                      </div>
                    )}
                    {(totalSavingsMoved > 0 || parsedTitheMove > 0) && (
                      <div className="flex justify-between text-teal-700 dark:text-teal-300">
                        <span>Reservas acompanhadas</span>
                        <span className="font-semibold tabular-nums">
                          Poup.: {formatMT(totalSavingsMoved)} | Díz.: {formatMT(parsedTitheMove)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-slate-700">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        Total descontado de {fromAccount?.name}
                      </span>
                      <span className="font-bold tabular-nums text-red-600 dark:text-red-400">
                        -{formatMT(transferTotalDebited)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        Valor recebido em {toAccount?.name}
                      </span>
                      <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        +{formatMT(transferNetReceived)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 flex items-center gap-1 pt-1">
                      <Info className="w-3.5 h-3.5 shrink-0" />
                      Apenas a taxa é registada em Despesas financeiras — Taxas de transferência.
                    </p>
                  </div>
                )}

                {transferInsufficientWarning && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200"
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>{transferInsufficientWarning}</span>
                  </div>
                )}
              </>
            )}

            {/* Data e Observações */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                  Data *
                </label>
                <input
                  id="quick-date"
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                  Observações (opcional)
                </label>
                <input
                  id="quick-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Notas adicionais..."
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>
          </div>

          {/* Botões fixos no rodapé */}
          <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-b-2xl flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              id="quick-submit"
              type="submit"
              disabled={submitting}
              className={`px-5 py-2.5 rounded-xl text-white text-sm font-semibold flex items-center gap-2 transition disabled:opacity-60 cursor-pointer ${
                tab === 'income'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : tab === 'expense'
                  ? 'bg-red-600 hover:bg-red-700'
                  : tab === 'savings'
                  ? 'bg-teal-700 hover:bg-teal-800'
                  : 'bg-[#0f2544] hover:bg-[#16335c]'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              {submitting
                ? 'A guardar...'
                : isEditing
                ? 'Guardar alterações'
                : tab === 'income'
                ? 'Registar entrada'
                : tab === 'expense'
                ? 'Registar despesa'
                : tab === 'savings'
                ? 'Adicionar à poupança'
                : 'Executar transferência'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
