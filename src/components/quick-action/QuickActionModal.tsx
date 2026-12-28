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
  ShieldCheck,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { useVoiceInput } from '../../hooks/useVoiceInput';
import { matchTransferFeeRule } from '../../utils/feeCalculator';
import { calculateDailySpendingLimit } from '../../lib/dailyLimit';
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
import {
  TRANSFER_PURPOSE_LABELS,
  type FeeMode,
  type FeeReserveSource,
  type IncomeDistributionTemplate,
  type PlannedMonthlyExpense,
  type QuickActionType,
  type ReservePurpose,
  type TransactionRecord,
  type TransferPurpose,
} from '../../types/finance';

interface QuickActionModalProps {
  initialTab?: QuickActionType;
  editingTransaction?: TransactionRecord | null;
  repeatFrom?: TransactionRecord | null;
  payingPlannedExpense?: PlannedMonthlyExpense | null;
  defaultAccountId?: string;
  defaultToAccountId?: string;
  defaultTransferPurpose?: TransferPurpose;
  defaultAmount?: number;
  defaultGoalId?: string;
  onClose: () => void;
  onSuccessToast?: (msg: string) => void;
}

const QUICK_AMOUNTS = [100, 500, 1000, 2500, 5000, 10000];

export const QuickActionModal: React.FC<QuickActionModalProps> = ({
  initialTab = 'expense',
  editingTransaction = null,
  repeatFrom = null,
  payingPlannedExpense = null,
  defaultAccountId,
  defaultToAccountId,
  defaultTransferPurpose = 'normal',
  defaultAmount,
  defaultGoalId,
  onClose,
  onSuccessToast,
}) => {
  const {
    accounts,
    categories,
    allCategories,
    savingsCategories,
    savingsGoals,
    savingsGoalAccounts,
    otherReserveBalances,
    transactions,
    feeRules,
    distributionTemplates,
    plannedExpenses,
    plannedExpensePayments,
    commitments,
    recurringTransactions,
    settings,
    createAccount,
    createIncome,
    updateIncome,
    createExpense,
    updateExpense,
    payPlannedExpense,
    saveIncomeDistribution,
    createTransfer,
    createCategory,
    createSavingsGoal,
    recordSavingsAllocation,
  } = useFinance();

  const isEditing = Boolean(editingTransaction);
  const isPayingPlanned = Boolean(payingPlannedExpense);
  const titheRate = settings?.default_tithe_rate ?? 0.1;

  const [tab, setTab] = useState<QuickActionType>(() => {
    if (payingPlannedExpense) return 'expense';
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
    if (payingPlannedExpense) {
      const due =
        payingPlannedExpense.remaining_amount > 0
          ? payingPlannedExpense.remaining_amount
          : payingPlannedExpense.expected_amount;
      return String(due);
    }
    const src = editingTransaction || repeatFrom;
    if (src) return String(src.amount);
    return defaultAmount && defaultAmount > 0 ? String(defaultAmount) : '';
  });
  const [description, setDescription] = useState<string>(() => {
    if (payingPlannedExpense) return payingPlannedExpense.name;
    const src = editingTransaction || repeatFrom;
    return src ? src.description : '';
  });
  const [date, setDate] = useState<string>(() => {
    if (payingPlannedExpense) return todayISO();
    return editingTransaction ? editingTransaction.transaction_date : todayISO();
  });
  const [notes, setNotes] = useState<string>(() => {
    if (payingPlannedExpense) return payingPlannedExpense.notes || '';
    const src = editingTransaction || repeatFrom;
    return src ? src.notes : '';
  });

  // Conta e Categoria (Entrada / Despesa / Poupança)
  const [accountId, setAccountId] = useState<string>(() => {
    if (payingPlannedExpense) return payingPlannedExpense.planned_account_id ?? '';
    const src = editingTransaction || repeatFrom;
    if (src) return src.account_id;
    if (defaultAccountId) return defaultAccountId;
    return accounts.find((a) => !a.is_reserve_wallet)?.id ?? accounts[0]?.id ?? '';
  });
  const [categoryId, setCategoryId] = useState<string>(() => {
    if (payingPlannedExpense) return payingPlannedExpense.category_id ?? '';
    const src = editingTransaction || repeatFrom;
    return src?.category_id ?? '';
  });
  const [confirmOverpay, setConfirmOverpay] = useState(false);

  // Dízimo (activado por predefinição nas entradas!)
  const [applyTithe, setApplyTithe] = useState<boolean>(() => {
    if (editingTransaction) return editingTransaction.apply_tithe;
    if (repeatFrom) return repeatFrom.apply_tithe;
    return settings?.default_tithe_enabled ?? true;
  });
  const [transferTitheAfterIncome, setTransferTitheAfterIncome] = useState<boolean>(false);

  // Distribuição planeada nas entradas (Secção 1.1)
  const defaultTemplate = useMemo(
    () =>
      distributionTemplates.find((t) => t.is_default) ?? distributionTemplates[0] ?? null,
    [distributionTemplates]
  );
  const [enableDistribution, setEnableDistribution] = useState(false);
  const [distTemplateId, setDistTemplateId] = useState<string>(() => defaultTemplate?.id ?? '');
  const [distTitheRaw, setDistTitheRaw] = useState('0');
  const [distExpensesRaw, setDistExpensesRaw] = useState('0');
  const [distSavingsRaw, setDistSavingsRaw] = useState('0');
  const [distInvestmentsRaw, setDistInvestmentsRaw] = useState('0');
  const [distFreeRaw, setDistFreeRaw] = useState('0');

  // Nova categoria inline
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [creatingCat, setCreatingCat] = useState(false);

  // Campos Poupança (tab === 'savings') + Objectivo associado em Transferência
  const [goalId, setGoalId] = useState<string>(() => {
    if (defaultGoalId) return defaultGoalId;
    return savingsGoals.find((g) => g.status !== 'paused')?.id ?? savingsGoals[0]?.id ?? '';
  });
  const [savingsDestAccountId, setSavingsDestAccountId] = useState<string>(() => {
    const targetGoal =
      savingsGoals.find((g) => g.id === defaultGoalId) ??
      savingsGoals.find((g) => g.status !== 'paused') ??
      savingsGoals[0];
    if (defaultToAccountId) return defaultToAccountId;
    if (targetGoal?.default_account_id) return targetGoal.default_account_id;
    if (settings?.default_savings_reserve_account_id) return settings.default_savings_reserve_account_id;
    if (defaultAccountId) return defaultAccountId;
    return accounts.find((a) => !a.is_reserve_wallet)?.id ?? accounts[0]?.id ?? '';
  });
  const [showNewGoalInline, setShowNewGoalInline] = useState(false);
  const [newGoalName, setNewGoalName] = useState('');
  const [newGoalTargetRaw, setNewGoalTargetRaw] = useState('');
  const [newGoalCategory, setNewGoalCategory] = useState('Objectivos pessoais');
  const [creatingGoal, setCreatingGoal] = useState(false);

  // Criar carteira de reserva inline
  const [showNewReserveWallet, setShowNewReserveWallet] = useState(false);
  const [newReserveWalletName, setNewReserveWalletName] = useState('Reserva Financeira');
  const [newReserveWalletPurpose, setNewReserveWalletPurpose] = useState<ReservePurpose>('general');
  const [creatingReserveWallet, setCreatingReserveWallet] = useState(false);

  // Campos Transferência Unificada (Normal, Poupanças, Dízimo, Outra reserva)
  const [transferPurpose, setTransferPurpose] = useState<TransferPurpose>(defaultTransferPurpose);
  const [otherReserveName, setOtherReserveName] = useState('Reserva Financeira');

  const [fromAccountId, setFromAccountId] = useState<string>(() => {
    if (defaultAccountId) return defaultAccountId;
    if (defaultTransferPurpose === 'tithe') {
      return (
        accounts.find((a) => a.tithe_reserved > 0)?.id ??
        accounts.find((a) => !a.is_reserve_wallet)?.id ??
        accounts[0]?.id ??
        ''
      );
    }
    return accounts.find((a) => a.name === 'M-Pesa')?.id ?? accounts[0]?.id ?? '';
  });

  const [toAccountId, setToAccountId] = useState<string>(() => {
    if (defaultToAccountId) return defaultToAccountId;
    if (defaultTransferPurpose === 'tithe' && settings?.default_tithe_reserve_account_id) {
      return settings.default_tithe_reserve_account_id;
    }
    if (
      (defaultTransferPurpose === 'savings' || defaultTransferPurpose === 'other_reserve') &&
      settings?.default_savings_reserve_account_id
    ) {
      return settings.default_savings_reserve_account_id;
    }
    const bci = accounts.find((a) => a.name === 'BCI')?.id;
    const origin = defaultAccountId || accounts.find((a) => a.name === 'M-Pesa')?.id || accounts[0]?.id;
    if (bci && bci !== origin) return bci;
    return accounts.find((a) => a.id !== origin)?.id ?? '';
  });

  const [feeEnabled, setFeeEnabled] = useState<boolean>(true);
  const [feeInputMode, setFeeInputMode] = useState<'auto' | 'manual'>('auto');
  const [autoAdjustedFeeRaw, setAutoAdjustedFeeRaw] = useState<string | null>(null);
  const [manualFeeRaw, setManualFeeRaw] = useState<string>('0');
  const [feeMode, setFeeMode] = useState<FeeMode>('additional');

  // Preservar reservas em transferências existentes
  const [moveTitheReserve, setMoveTitheReserve] = useState<boolean>(
    defaultTransferPurpose === 'tithe'
  );
  const [titheMoveRaw, setTitheMoveRaw] = useState<string>(() =>
    defaultTransferPurpose === 'tithe' && defaultAmount ? String(defaultAmount) : '0'
  );
  const [savingsMovesRaw, setSavingsMovesRaw] = useState<Record<string, string>>({});
  const [otherMovesRaw, setOtherMovesRaw] = useState<Record<string, string>>({});
  const [feeReserveSource, setFeeReserveSource] = useState<FeeReserveSource>('available');
  const [feeSavingsGoalId, setFeeSavingsGoalId] = useState<string>('');
  const [confirmReservedFeeUse, setConfirmReservedFeeUse] = useState<boolean>(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { isSupported, isListening, voiceError, startListening, stopListening } = useVoiceInput(
    (transcript) => {
      setDescription((prev) => (prev ? `${prev} ${transcript}` : transcript));
    }
  );

  const filteredCategories = useMemo(() => {
    const active = categories.filter(
      (c) => c.type === (tab === 'income' ? 'income' : 'expense') && !c.is_system
    );
    const preservedId =
      editingTransaction?.category_id ?? payingPlannedExpense?.category_id ?? null;
    if (preservedId && !active.some((c) => c.id === preservedId)) {
      const legacy = allCategories.find(
        (c) => c.id === preservedId && c.type === (tab === 'income' ? 'income' : 'expense')
      );
      if (legacy) return [...active, legacy];
    }
    return active;
  }, [categories, allCategories, tab, editingTransaction, payingPlannedExpense]);

  useEffect(() => {
    if (tab !== 'income' && tab !== 'expense') return;
    if (tab === 'income') {
      if (!filteredCategories.some((c) => c.id === categoryId)) {
        setCategoryId(filteredCategories[0]?.id ?? '');
      }
      return;
    }
    // Em despesas: nunca pré-seleccionar categoria automaticamente; limpar se mudar de separador com categoria de entrada
    if (categoryId && !filteredCategories.some((c) => c.id === categoryId)) {
      setCategoryId('');
    }
  }, [tab, filteredCategories, categoryId]);

  const parsedAmount = parseAmountInput(amountRaw);
  const selectedAccount = accounts.find((a) => a.id === accountId);
  const savingsDestAccount = accounts.find((a) => a.id === savingsDestAccountId);
  const selectedGoal = savingsGoals.find((g) => g.id === goalId);

  // Origem/destino efectivos conforme tab ('transfer' usa fromAccountId/toAccountId; 'savings' usa accountId/savingsDestAccountId quando diferentes)
  const isCrossWalletSavings =
    tab === 'savings' && Boolean(accountId && savingsDestAccountId && accountId !== savingsDestAccountId);
  const effectiveTransferOrigin = tab === 'savings' ? selectedAccount : accounts.find((a) => a.id === fromAccountId);
  const effectiveTransferDest = tab === 'savings' ? savingsDestAccount : accounts.find((a) => a.id === toAccountId);
  const fromAccount = accounts.find((a) => a.id === fromAccountId);

  const titheTargetAccountId =
    settings?.default_tithe_reserve_account_id ??
    accounts.find((a) => a.is_reserve_wallet && a.reserve_purpose === 'tithe')?.id ??
    '';

  // Quando o objectivo muda em tab 'savings' e não havia destino explícito, actualizar destino sugerido
  const handleSelectGoal = (newGid: string) => {
    setGoalId(newGid);
    const g = savingsGoals.find((x) => x.id === newGid);
    if (g?.default_account_id) {
      setSavingsDestAccountId(g.default_account_id);
      if (tab === 'transfer' && transferPurpose === 'savings') {
        setToAccountId(g.default_account_id);
      }
    } else if (settings?.default_savings_reserve_account_id) {
      setSavingsDestAccountId(settings.default_savings_reserve_account_id);
      if (tab === 'transfer' && transferPurpose === 'savings') {
        setToAccountId(settings.default_savings_reserve_account_id);
      }
    }
  };

  // Reservas existentes na conta de origem (para preservar quando se transfere)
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

  const fromAccountOtherReserves = useMemo(
    () => otherReserveBalances.filter((o) => o.account_id === fromAccountId && o.reserved_amount > 0),
    [otherReserveBalances, fromAccountId]
  );

  // Resetar reservas movidas quando a conta de origem muda
  useEffect(() => {
    setSavingsMovesRaw({});
    setOtherMovesRaw({});
    setFeeReserveSource('available');
    setConfirmReservedFeeUse(false);
    setFeeSavingsGoalId(fromAccountSavingsGoals[0]?.goal_id ?? '');
    if (transferPurpose !== 'tithe') {
      setMoveTitheReserve(false);
      setTitheMoveRaw('0');
    }
  }, [fromAccountId]);

  // Pre-preenchimento inteligente ao mudar finalidade na tab Transferência (Parte 8)
  const handleSelectTransferPurpose = (purpose: TransferPurpose) => {
    setTransferPurpose(purpose);
    setErrorMsg(null);
    if (purpose === 'tithe') {
      const titheOrigin =
        accounts.find((a) => a.tithe_reserved > 0 && a.id !== titheTargetAccountId) ??
        accounts.find((a) => a.tithe_reserved > 0) ??
        fromAccount;
      if (titheOrigin) setFromAccountId(titheOrigin.id);
      const preferredTitheDest =
        titheTargetAccountId && titheTargetAccountId !== titheOrigin?.id
          ? titheTargetAccountId
          : accounts.find((a) => a.is_reserve_wallet && a.reserve_purpose === 'tithe')?.id ??
            accounts.find((a) => a.id !== titheOrigin?.id)?.id ??
            toAccountId;
      if (preferredTitheDest) setToAccountId(preferredTitheDest);
      setMoveTitheReserve(true);
      const suggested = Math.min(titheOrigin?.tithe_reserved ?? 0, parsedAmount || (titheOrigin?.tithe_reserved ?? 0));
      if (suggested > 0) {
        if (!amountRaw) setAmountRaw(String(suggested));
        setTitheMoveRaw(String(suggested));
      }
    } else if (purpose === 'savings') {
      const preferredDest =
        selectedGoal?.default_account_id ||
        settings?.default_savings_reserve_account_id ||
        accounts.find((a) => a.is_reserve_wallet && a.reserve_purpose !== 'tithe')?.id;
      if (preferredDest && preferredDest !== fromAccountId) {
        setToAccountId(preferredDest);
      }
      setMoveTitheReserve(false);
      setTitheMoveRaw('0');
    } else if (purpose === 'other_reserve') {
      const preferredDest =
        settings?.default_savings_reserve_account_id ||
        accounts.find((a) => a.is_reserve_wallet && a.reserve_purpose !== 'tithe')?.id;
      if (preferredDest && preferredDest !== fromAccountId) {
        setToAccountId(preferredDest);
      }
      setMoveTitheReserve(false);
      setTitheMoveRaw('0');
    }
  };

  // Cálculo automático de taxa (partilhado entre tab Transferência e Poupança entre carteiras)
  const autoFeeMatch = useMemo(
    () => matchTransferFeeRule(feeRules, effectiveTransferOrigin, effectiveTransferDest, parsedAmount),
    [feeRules, effectiveTransferOrigin, effectiveTransferDest, parsedAmount]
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

  const parsedOtherMoves = useMemo(
    () =>
      fromAccountOtherReserves
        .map((o) => ({
          reserve_name: o.reserve_name,
          availableInAccount: o.reserved_amount,
          amount: parseAmountInput(otherMovesRaw[o.reserve_name] ?? '0'),
        }))
        .filter((m) => m.amount > 0),
    [fromAccountOtherReserves, otherMovesRaw]
  );

  const totalSavingsMoved = useMemo(
    () => sumExact(parsedSavingsMoves.map((m) => m.amount)),
    [parsedSavingsMoves]
  );
  const totalOtherMoved = useMemo(
    () => sumExact(parsedOtherMoves.map((m) => m.amount)),
    [parsedOtherMoves]
  );

  const transferTouchesReserves = useMemo(() => {
    if (tab !== 'transfer' || !fromAccount || transferTotalDebited <= 0) return false;
    return (
      (fromAccount.savings_reserved > 0 || fromAccount.tithe_reserved > 0 || fromAccount.other_reserved > 0) &&
      transferTotalDebited > fromAccount.available_balance
    );
  }, [tab, fromAccount, transferTotalDebited]);

  const feeNeedsReserveSelection = useMemo(() => {
    if (tab !== 'transfer' || !fromAccount || !feeEnabled || effectiveFee <= 0) return false;
    return (
      (fromAccount.savings_reserved > 0 || fromAccount.tithe_reserved > 0) &&
      fromAccount.available_balance < effectiveFee
    );
  }, [tab, fromAccount, feeEnabled, effectiveFee]);

  // Cálculo prévio do dízimo na entrada
  const previewTithe = tab === 'income' && applyTithe ? multiplyRateExact(parsedAmount, titheRate) : 0;
  const previewAvailableAdded = tab === 'income' ? subtractExact(parsedAmount, previewTithe) : 0;

  // Distribuição planeada na entrada (Secção 1.1)
  const applyTemplateValues = (tpl: IncomeDistributionTemplate | null, amount: number) => {
    if (!tpl || amount <= 0) return;
    if (tpl.mode === 'fixed') {
      setDistTitheRaw(String(tpl.tithe_value));
      setDistExpensesRaw(String(tpl.expenses_value));
      setDistSavingsRaw(String(tpl.savings_value));
      setDistInvestmentsRaw(String(tpl.investments_value));
      setDistFreeRaw(String(tpl.free_value));
      return;
    }
    const tAmt = multiplyRateExact(amount, tpl.tithe_value / 100);
    const eAmt = multiplyRateExact(amount, tpl.expenses_value / 100);
    const sAmt = multiplyRateExact(amount, tpl.savings_value / 100);
    const iAmt = multiplyRateExact(amount, tpl.investments_value / 100);
    // Ajustar arredondamento de centavos na parcela Dinheiro Livre para soma exacta
    const fAmt = subtractExact(amount, sumExact([tAmt, eAmt, sAmt, iAmt]));
    setDistTitheRaw(String(tAmt));
    setDistExpensesRaw(String(eAmt));
    setDistSavingsRaw(String(sAmt));
    setDistInvestmentsRaw(String(iAmt));
    setDistFreeRaw(String(Math.max(0, fAmt)));
  };

  const distTithe = parseAmountInput(distTitheRaw);
  const distExpenses = parseAmountInput(distExpensesRaw);
  const distSavings = parseAmountInput(distSavingsRaw);
  const distInvestments = parseAmountInput(distInvestmentsRaw);
  const distFree = parseAmountInput(distFreeRaw);
  const distTotal = sumExact([distTithe, distExpenses, distSavings, distInvestments, distFree]);
  const distDiff = subtractExact(parsedAmount, distTotal);

  // Limite diário para aviso não-bloqueante em novas despesas livres (Secção 2.2)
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
        today: todayISO(),
      }),
    [
      accounts,
      transactions,
      plannedExpenses,
      plannedExpensePayments,
      commitments,
      recurringTransactions,
      settings,
    ]
  );

  const expenseDailyLimitWarning = useMemo(() => {
    if (tab !== 'expense' || isPayingPlanned || isEditing || parsedAmount <= 0) return null;
    if (dailyLimit.recommendedDailyLimit <= 0) return null;
    if (toCents(parsedAmount) > toCents(dailyLimit.remainingToday)) {
      return `Atenção: esta despesa de ${formatMT(parsedAmount)} ultrapassa o seu limite diário restante hoje (${formatMT(dailyLimit.remainingToday)}). Pode continuar se desejar.`;
    }
    return null;
  }, [tab, isPayingPlanned, isEditing, parsedAmount, dailyLimit]);

  const plannedExpenseOverpay = useMemo(() => {
    if (!payingPlannedExpense || parsedAmount <= 0) return false;
    return toCents(parsedAmount) > toCents(payingPlannedExpense.remaining_amount);
  }, [payingPlannedExpense, parsedAmount]);

  // Aviso não-bloqueante de saldo insuficiente nas despesas
  const expenseInsufficientWarning = useMemo(() => {
    if (tab !== 'expense' || !selectedAccount || parsedAmount <= 0) return null;
    const avail = selectedAccount.available_balance;
    const real = selectedAccount.real_balance;
    if (parsedAmount > real) {
      return `Saldo insuficiente em ${selectedAccount.name} (real: ${formatMT(real)}). O registo deixará a conta com saldo negativo de ${formatMT(subtractExact(real, parsedAmount))}. Pode continuar se desejar.`;
    }
    if (parsedAmount > avail) {
      return `Atenção: esta despesa ultrapassa o saldo disponível (${formatMT(avail)}) de ${selectedAccount.name} e afectará valores reservados. Pode continuar, mas reveja as suas reservas.`;
    }
    return null;
  }, [tab, selectedAccount, parsedAmount]);

  const transferInsufficientWarning = useMemo(() => {
    if (!effectiveTransferOrigin || parsedAmount <= 0) return null;
    if (tab === 'savings' && !isCrossWalletSavings) return null;
    if (tab !== 'transfer' && tab !== 'savings') return null;

    if (tab === 'transfer' && (transferPurpose === 'savings' || transferPurpose === 'other_reserve')) {
      if (transferNetReceived > effectiveTransferOrigin.available_balance) {
        return `Saldo disponível insuficiente em ${effectiveTransferOrigin.name} (${formatMT(effectiveTransferOrigin.available_balance)} disponíveis) para reservar ${formatMT(transferNetReceived)}. Não é possível reservar dinheiro já utilizado ou reservado.`;
      }
      return null;
    }

    const feeCoveredByReserve = feeReserveSource !== 'available' ? effectiveFee : 0;
    const availAfterMovedReserves = fromCents(
      toCents(effectiveTransferOrigin.available_balance) +
        toCents(parsedTitheMove) +
        toCents(totalSavingsMoved) +
        toCents(totalOtherMoved) +
        toCents(feeCoveredByReserve)
    );
    if (transferTotalDebited > effectiveTransferOrigin.real_balance) {
      return `Saldo insuficiente em ${effectiveTransferOrigin.name} (real: ${formatMT(effectiveTransferOrigin.real_balance)}). A transferência deixará a conta com saldo negativo de ${formatMT(subtractExact(effectiveTransferOrigin.real_balance, transferTotalDebited))}. Pode continuar se desejar.`;
    }
    if (transferTotalDebited > availAfterMovedReserves) {
      return `Esta transferência utiliza ${formatMT(subtractExact(transferTotalDebited, Math.max(0, availAfterMovedReserves)))} acima do saldo disponível livre. Indique abaixo quais reservas acompanham a transferência.`;
    }
    return null;
  }, [
    tab,
    isCrossWalletSavings,
    effectiveTransferOrigin,
    parsedAmount,
    transferPurpose,
    transferNetReceived,
    transferTotalDebited,
    parsedTitheMove,
    totalSavingsMoved,
    totalOtherMoved,
    feeReserveSource,
    effectiveFee,
  ]);

  const savingsSameWalletWarning = useMemo(() => {
    if (tab !== 'savings' || !selectedAccount || parsedAmount <= 0) return null;
    const requiredFromOrigin = isCrossWalletSavings ? transferNetReceived : parsedAmount;
    if (requiredFromOrigin > selectedAccount.available_balance) {
      return `Saldo disponível insuficiente em ${selectedAccount.name} (${formatMT(selectedAccount.available_balance)} disponíveis). Não é possível reservar dinheiro já utilizado ou reservado noutro objectivo/dízimo.`;
    }
    return null;
  }, [tab, isCrossWalletSavings, selectedAccount, parsedAmount, transferNetReceived]);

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
      const newId = await createSavingsGoal({
        name: newGoalName.trim(),
        category: newGoalCategory,
        target_amount: target,
        start_date: todayISO(),
        status: 'active',
        default_account_id:
          tab === 'savings'
            ? savingsDestAccountId || null
            : toAccountId || settings?.default_savings_reserve_account_id || null,
      });
      if (newId) setGoalId(newId);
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

  const handleCreateInlineReserveWallet = async () => {
    if (!newReserveWalletName.trim()) {
      setErrorMsg('Indique o nome da nova carteira de reservas.');
      return;
    }
    setCreatingReserveWallet(true);
    setErrorMsg(null);
    try {
      const createdId = await createAccount({
        name: newReserveWalletName.trim(),
        account_type: 'other',
        initial_balance: 0,
        color: '#0f766e',
        is_reserve_wallet: true,
        reserve_purpose: newReserveWalletPurpose === 'none' ? 'general' : newReserveWalletPurpose,
      });
      if (createdId) {
        if (tab === 'savings') setSavingsDestAccountId(createdId);
        else setToAccountId(createdId);
      }
      setShowNewReserveWallet(false);
      setNewReserveWalletName('');
      onSuccessToast?.(`Carteira de reservas "${newReserveWalletName.trim()}" criada!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar carteira de reservas.');
    } finally {
      setCreatingReserveWallet(false);
    }
  };

  const renderUnifiedFeeBox = () => (
    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-3">
      <label className="flex items-center justify-between cursor-pointer">
        <span className="text-sm font-semibold text-slate-900 dark:text-white">
          Aplicar taxa de transferência?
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
              <label className="block text-xs text-slate-500 mb-1">Valor da taxa (MT)</label>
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
                name="feeModeUnified"
                checked={feeMode === 'additional'}
                onChange={() => setFeeMode('additional')}
                className="accent-[#0f2544]"
              />
              Taxa adicional ao valor transferido
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="radio"
                name="feeModeUnified"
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
  );

  const renderTransferSummaryCard = (purposeLabel: string) =>
    parsedAmount > 0 && (
      <div className="p-4 rounded-xl bg-[#0f2544]/5 dark:bg-[#0f2544]/30 border border-[#0f2544]/15 space-y-1.5 text-xs">
        <p className="font-bold text-slate-900 dark:text-white mb-1">Resumo antes da confirmação</p>
        <div className="flex justify-between">
          <span className="text-slate-600 dark:text-slate-400">Origem → Destino</span>
          <span className="font-semibold">
            {effectiveTransferOrigin?.name} → {effectiveTransferDest?.name}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600 dark:text-slate-400">Finalidade / Objectivo</span>
          <span className="font-semibold text-teal-700 dark:text-teal-300">{purposeLabel}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600 dark:text-slate-400">Valor indicado</span>
          <span className="font-semibold tabular-nums">{formatMT(parsedAmount)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600 dark:text-slate-400">Taxa ({feeMethodLabel})</span>
          <span className="font-semibold tabular-nums text-amber-700 dark:text-amber-400">
            {formatMT(effectiveFee)}
          </span>
        </div>
        {feeEnabled && effectiveFee > 0 && (
          <div className="flex justify-between">
            <span className="text-slate-600 dark:text-slate-400">Cobrança</span>
            <span>
              {feeMode === 'additional' ? 'Adicional ao valor' : 'Descontada do valor'}
            </span>
          </div>
        )}
        {(totalSavingsMoved > 0 || totalOtherMoved > 0 || parsedTitheMove > 0) && (
          <div className="flex justify-between text-teal-700 dark:text-teal-300">
            <span>Reservas acompanhadas</span>
            <span className="font-semibold tabular-nums">
              Poup.: {formatMT(totalSavingsMoved)} | Outras: {formatMT(totalOtherMoved)} | Díz.:{' '}
              {formatMT(parsedTitheMove)}
            </span>
          </div>
        )}
        <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-slate-700">
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            Total descontado de {effectiveTransferOrigin?.name}
          </span>
          <span className="font-bold tabular-nums text-red-600 dark:text-red-400">
            -{formatMT(transferTotalDebited)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            Valor recebido em {effectiveTransferDest?.name}
          </span>
          <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            +{formatMT(transferNetReceived)}
          </span>
        </div>
        <p className="text-[11px] text-slate-500 flex items-center gap-1 pt-1">
          <Info className="w-3.5 h-3.5 shrink-0" />
          Transferências não contam como despesa/rendimento comum; apenas a taxa entra em Despesas financeiras.
        </p>
      </div>
    );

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
        if (!isEditing && enableDistribution && toCents(distDiff) !== 0) {
          throw new Error(
            `A distribuição (${formatMT(distTotal)}) deve corresponder exactamente ao valor recebido (${formatMT(parsedAmount)}). Diferença: ${formatMT(distDiff)}.`
          );
        }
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
          onClose();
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

          if (enableDistribution && res.transaction_id) {
            await saveIncomeDistribution({
              transaction_id: res.transaction_id,
              template_id: distTemplateId || null,
              tithe_planned: distTithe,
              expenses_planned: distExpenses,
              savings_planned: distSavings,
              investments_planned: distInvestments,
              free_planned: distFree,
            });
          }

          onSuccessToast?.(
            applyTithe
              ? `Entrada de ${formatMT(parsedAmount)} registada (${formatMT(res.tithe_reserved)} reservados para dízimo).`
              : `Entrada de ${formatMT(parsedAmount)} registada sem reserva de dízimo.`
          );

          // Se o utilizador optou por transferir imediatamente o dízimo para a carteira de dízimo (Parte 5.1)
          if (applyTithe && transferTitheAfterIncome && res.tithe_reserved > 0) {
            const destTithe =
              titheTargetAccountId && titheTargetAccountId !== accountId
                ? titheTargetAccountId
                : accounts.find((a) => a.id !== accountId)?.id ?? '';
            if (destTithe) {
              setTab('transfer');
              setTransferPurpose('tithe');
              setFromAccountId(accountId);
              setToAccountId(destTithe);
              setAmountRaw(String(res.tithe_reserved));
              setMoveTitheReserve(true);
              setTitheMoveRaw(String(res.tithe_reserved));
              setDescription(`Transferência de dízimo — ${description.trim() || 'Entrada'}`);
              setSubmitting(false);
              return;
            }
          }
          onClose();
        }
      } else if (tab === 'expense') {
        if (!accountId) throw new Error('A selecção da conta ou carteira de origem é obrigatória.');
        if (!categoryId) throw new Error('Seleccione uma categoria para continuar.');
        if (payingPlannedExpense) {
          if (plannedExpenseOverpay && !confirmOverpay) {
            throw new Error(
              'O valor introduzido ultrapassa o valor pendente desta despesa planeada. Confirme o excedente abaixo para prosseguir.'
            );
          }
          await payPlannedExpense({
            planned_expense_id: payingPlannedExpense.id,
            account_id: accountId,
            category_id: categoryId || null,
            amount: parsedAmount,
            description: description.trim() || payingPlannedExpense.name,
            payment_date: date,
            notes,
            confirm_overpay: plannedExpenseOverpay,
            idempotency_key: crypto.randomUUID(),
          });
          onSuccessToast?.(
            `Pagamento de ${formatMT(parsedAmount)} registado para "${payingPlannedExpense.name}"!`
          );
        } else if (isEditing && editingTransaction) {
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
        onClose();
      } else if (tab === 'savings') {
        if (!goalId) throw new Error('Seleccione o objectivo de poupança.');
        if (!accountId || !savingsDestAccountId) {
          throw new Error('Seleccione a carteira de origem e a carteira da reserva.');
        }

        if (accountId === savingsDestAccountId) {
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
            `Associados ${formatMT(parsedAmount)} já existentes em ${selectedAccount?.name} para "${selectedGoal?.name}"!`
          );
        } else {
          if (feeMode === 'deducted' && effectiveFee >= parsedAmount) {
            throw new Error('A taxa retirada da transferência deve ser inferior ao valor transferido.');
          }
          if (selectedAccount && transferNetReceived > selectedAccount.available_balance) {
            throw new Error(
              `Saldo disponível insuficiente em ${selectedAccount.name} (${formatMT(selectedAccount.available_balance)} disponíveis) para reservar ${formatMT(transferNetReceived)}.`
            );
          }
          await createTransfer({
            from_account_id: accountId,
            to_account_id: savingsDestAccountId,
            amount: parsedAmount,
            fee_amount: effectiveFee,
            fee_mode: feeMode,
            fee_rule_id: feeEnabled && feeInputMode === 'auto' ? autoFeeMatch.rule?.id ?? null : null,
            transfer_purpose: 'savings',
            savings_goal_id: goalId,
            transfer_date: date,
            description: description.trim() || `Reserva para ${selectedGoal?.name ?? 'Poupança'}`,
            notes,
            idempotency_key: crypto.randomUUID(),
          });
          onSuccessToast?.(
            `Transferidos e reservados ${formatMT(transferNetReceived)} em ${savingsDestAccount?.name} para "${selectedGoal?.name}"!`
          );
        }
        onClose();
      } else {
        if (!fromAccountId || !toAccountId) {
          throw new Error('Seleccione a carteira de origem e a carteira de destino.');
        }
        if (fromAccountId === toAccountId) {
          throw new Error('A carteira de origem e a carteira de destino não podem ser iguais.');
        }
        if (transferPurpose === 'savings' && !goalId) {
          throw new Error('Seleccione o objectivo de poupança associado à reserva.');
        }
        if (transferPurpose === 'other_reserve' && !otherReserveName.trim()) {
          throw new Error('Indique o nome da reserva personalizada.');
        }
        if (feeMode === 'deducted' && effectiveFee >= parsedAmount) {
          throw new Error('A taxa retirada da transferência deve ser inferior ao valor transferido.');
        }
        if (parsedTitheMove > (fromAccount?.tithe_reserved ?? 0)) {
          throw new Error(
            `A reserva de dízimo a transferir (${formatMT(parsedTitheMove)}) excede o reservado em ${fromAccount?.name}.`
          );
        }
        if (sumExact([parsedTitheMove, totalSavingsMoved, totalOtherMoved]) > transferNetReceived) {
          throw new Error(
            `A soma das reservas acompanhadas (${formatMT(sumExact([parsedTitheMove, totalSavingsMoved, totalOtherMoved]))}) excede o valor recebido no destino (${formatMT(transferNetReceived)}).`
          );
        }
        if (feeEnabled && effectiveFee > 0 && feeReserveSource === 'savings' && !feeSavingsGoalId) {
          throw new Error('Seleccione o objectivo de poupança cuja reserva cobre a taxa de envio.');
        }
        if (
          feeEnabled &&
          effectiveFee > 0 &&
          (feeReserveSource === 'savings' || feeReserveSource === 'tithe') &&
          !confirmReservedFeeUse
        ) {
          throw new Error(
            'Confirme explicitamente que pretende utilizar dinheiro reservado para pagar a taxa de envio.'
          );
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
          other_reserve_moves: parsedOtherMoves.map((m) => ({
            reserve_name: m.reserve_name,
            amount: m.amount,
          })),
          fee_reserve_source: feeEnabled && effectiveFee > 0 ? feeReserveSource : 'available',
          fee_savings_goal_id:
            feeEnabled && effectiveFee > 0 && feeReserveSource === 'savings'
              ? feeSavingsGoalId
              : null,
          transfer_purpose: transferPurpose,
          savings_goal_id: transferPurpose === 'savings' ? goalId : null,
          other_reserve_name: transferPurpose === 'other_reserve' ? otherReserveName.trim() : '',
          idempotency_key: crypto.randomUUID(),
          transfer_date: date,
          description: description.trim(),
          notes,
        });
        onSuccessToast?.(
          effectiveFee > 0
            ? `Transferência concluída: ${formatMT(transferNetReceived)} recebidos (taxa de ${formatMT(effectiveFee)} registada como despesa financeira).`
            : `Transferência de ${formatMT(parsedAmount)} concluída com sucesso.`
        );
        onClose();
      }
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
              {isPayingPlanned
                ? `Pagar despesa do mês: ${payingPlannedExpense?.name}`
                : isEditing
                ? tab === 'income'
                  ? 'Editar entrada'
                  : 'Editar despesa'
                : 'Nova movimentação'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isPayingPlanned
                ? `Previsto: ${formatMT(payingPlannedExpense?.expected_amount ?? 0)} · Pendente: ${formatMT(payingPlannedExpense?.remaining_amount ?? 0)}`
                : 'Registo rápido e integrado em Meticais (MT)'}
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
        {!isEditing && !isPayingPlanned && (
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

            {/* FINALIDADE DA TRANSFERÊNCIA (Parte 8) */}
            {tab === 'transfer' && (
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                  Finalidade da transferência
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'normal', label: 'Normal' },
                      { id: 'savings', label: 'Poupanças' },
                      { id: 'tithe', label: 'Dízimo' },
                      { id: 'other_reserve', label: 'Outra reserva' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      id={`transfer-purpose-${p.id}`}
                      type="button"
                      onClick={() => handleSelectTransferPurpose(p.id)}
                      className={`py-2 px-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        transferPurpose === p.id
                          ? 'bg-[#0f2544] text-white border-[#0f2544]'
                          : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                      }`}
                    >
                      {p.label}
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
                  ? 'Valor a reservar (MT) *'
                  : transferPurpose === 'normal'
                  ? 'Valor da transferência (MT) *'
                  : 'Valor a reservar / transferir (MT) *'}
              </label>
              <div className="relative">
                <input
                  id="quick-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  autoFocus
                  value={amountRaw}
                  onChange={(e) => {
                    setAmountRaw(e.target.value);
                    if (tab === 'transfer' && transferPurpose === 'tithe' && moveTitheReserve) {
                      setTitheMoveRaw(e.target.value);
                    }
                  }}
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
                    onClick={() => {
                      setAmountRaw(String(val));
                      if (tab === 'transfer' && transferPurpose === 'tithe' && moveTitheReserve) {
                        setTitheMoveRaw(String(val));
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 tabular-nums cursor-pointer"
                  >
                    {val.toLocaleString('pt-MZ')} MT
                  </button>
                ))}
              </div>
            </div>

            {/* BLOCO DE OBJECTIVO DE POUPANÇA INLINE (partilhado entre tab 'savings' e tab 'transfer' com finalidade 'savings') */}
            {(tab === 'savings' || (tab === 'transfer' && transferPurpose === 'savings')) && (
              <div className="space-y-2.5">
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
                    onChange={(e) => handleSelectGoal(e.target.value)}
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
              </div>
            )}

            {/* CAMPOS POUPANÇA DIRECTA OU VIA TRANSFERÊNCIA (Parte 4.3) */}
            {tab === 'savings' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                          {acc.name} (Disp.: {formatMT(acc.available_balance)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                        Carteira da reserva *
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowNewReserveWallet((s) => !s)}
                        className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                      >
                        <ShieldCheck className="w-3 h-3" /> Nova
                      </button>
                    </div>
                    <select
                      id="quick-savings-dest-account"
                      value={savingsDestAccountId}
                      onChange={(e) => setSavingsDestAccountId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      {accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name}
                          {acc.is_reserve_wallet ? ' ★ Reserva' : ''} (Real: {formatMT(acc.real_balance)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {showNewReserveWallet && (
                  <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900 space-y-2">
                    <p className="text-xs font-bold text-teal-900 dark:text-teal-200">
                      Criar nova carteira de reservas
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={newReserveWalletName}
                        onChange={(e) => setNewReserveWalletName(e.target.value)}
                        placeholder="Ex.: Reserva Financeira"
                        className="px-3 py-2 rounded-lg border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 text-xs"
                      />
                      <select
                        value={newReserveWalletPurpose}
                        onChange={(e) => setNewReserveWalletPurpose(e.target.value as ReservePurpose)}
                        className="px-2.5 py-2 rounded-lg border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 text-xs"
                      >
                        <option value="general">Reserva financeira</option>
                        <option value="savings">Poupanças</option>
                        <option value="emergency">Fundo de emergência</option>
                        <option value="tithe">Dízimo</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={creatingReserveWallet}
                      onClick={handleCreateInlineReserveWallet}
                      className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      {creatingReserveWallet ? 'A criar...' : 'Criar e seleccionar'}
                    </button>
                  </div>
                )}

                {isCrossWalletSavings ? (
                  <>
                    <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 text-xs text-sky-900 dark:text-sky-200">
                      Como a origem e a carteira da reserva são diferentes, o sistema efectuará uma{' '}
                      <strong>transferência real</strong> de {selectedAccount?.name} para{' '}
                      {savingsDestAccount?.name} e associará o valor líquido ao objectivo sem duplicar reservas.
                    </div>
                    {renderUnifiedFeeBox()}
                    {renderTransferSummaryCard(`Poupança: ${selectedGoal?.name ?? 'Objectivo'}`)}
                  </>
                ) : (
                  selectedAccount &&
                  selectedGoal &&
                  parsedAmount > 0 && (
                    <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900 space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-600 dark:text-slate-300">
                          Saldo real de {selectedAccount.name}
                        </span>
                        <span className="font-semibold tabular-nums">
                          {formatMT(selectedAccount.real_balance)} (sem transferência fictícia)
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
                  )
                )}

                {savingsSameWalletWarning && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{savingsSameWalletWarning}</span>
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
                      : 'Ex.: Reforço de carteira de reserva'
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
                      {(!accountId || isPayingPlanned) && (
                        <option value="">-- Seleccione a carteira --</option>
                      )}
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
                        Categoria {tab === 'expense' ? '*' : ''}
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
                      {tab === 'expense' && (
                        <option value="">-- Seleccione uma categoria --</option>
                      )}
                      {filteredCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {!c.is_active ? ' (Antiga)' : ''}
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
                  <div className="space-y-3">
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

                      {/* Possibilidade de transferir o dízimo gerado para a carteira específica de dízimo (Parte 5.1) */}
                      {!isEditing && applyTithe && previewTithe > 0 && accounts.length > 1 && (
                        <label className="flex items-center gap-2 pt-2 border-t border-emerald-200/70 dark:border-emerald-900/50 text-xs font-medium text-emerald-900 dark:text-emerald-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={transferTitheAfterIncome}
                            onChange={(e) => setTransferTitheAfterIncome(e.target.checked)}
                            className="accent-[#0f2544]"
                          />
                          <span>
                            Após guardar, transferir {formatMT(previewTithe)} para{' '}
                            {accounts.find((a) => a.id === titheTargetAccountId)?.name ?? 'carteira de dízimo'}
                          </span>
                        </label>
                      )}
                    </div>

                    {/* Planeamento e Distribuição Automática da Entrada (Secção 1.1) */}
                    {!isEditing && (
                      <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-3">
                        <label className="flex items-center justify-between gap-2 cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-100">
                          <span>Distribuir entrada no orçamento mensal (apenas planeamento)</span>
                          <input
                            id="quick-enable-distribution"
                            type="checkbox"
                            checked={enableDistribution}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setEnableDistribution(checked);
                              if (checked && parsedAmount > 0) {
                                const tpl =
                                  distributionTemplates.find((t) => t.id === distTemplateId) ??
                                  defaultTemplate;
                                if (tpl) {
                                  setDistTemplateId(tpl.id);
                                  applyTemplateValues(tpl, parsedAmount);
                                } else {
                                  const t = applyTithe ? previewTithe : 0;
                                  const rest = subtractExact(parsedAmount, t);
                                  const exp = multiplyRateExact(rest, 0.5);
                                  const sav = multiplyRateExact(rest, 0.25);
                                  const inv = multiplyRateExact(rest, 0.1);
                                  const free = subtractExact(parsedAmount, sumExact([t, exp, sav, inv]));
                                  setDistTitheRaw(String(t));
                                  setDistExpensesRaw(String(exp));
                                  setDistSavingsRaw(String(sav));
                                  setDistInvestmentsRaw(String(inv));
                                  setDistFreeRaw(String(Math.max(0, free)));
                                }
                              }
                            }}
                            className="w-4 h-4 accent-[#0f2544] cursor-pointer"
                          />
                        </label>

                        {enableDistribution && (
                          <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                            {distributionTemplates.length > 0 && (
                              <div className="flex flex-wrap items-center gap-2">
                                <select
                                  value={distTemplateId}
                                  onChange={(e) => {
                                    setDistTemplateId(e.target.value);
                                    const tpl =
                                      distributionTemplates.find((t) => t.id === e.target.value) ?? null;
                                    if (tpl && parsedAmount > 0) applyTemplateValues(tpl, parsedAmount);
                                  }}
                                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                                >
                                  <option value="">Personalizado</option>
                                  {distributionTemplates.map((t) => (
                                    <option key={t.id} value={t.id}>
                                      Modelo: {t.name} ({t.mode === 'percentage' ? '%' : 'MT'})
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const tpl =
                                      distributionTemplates.find((t) => t.id === distTemplateId) ?? null;
                                    if (tpl && parsedAmount > 0) applyTemplateValues(tpl, parsedAmount);
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  Recalcular
                                </button>
                              </div>
                            )}

                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-0.5">Dízimo (MT)</label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={distTitheRaw}
                                  onChange={(e) => setDistTitheRaw(e.target.value)}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-0.5">Despesas (MT)</label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={distExpensesRaw}
                                  onChange={(e) => setDistExpensesRaw(e.target.value)}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-0.5">Poupanças (MT)</label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={distSavingsRaw}
                                  onChange={(e) => setDistSavingsRaw(e.target.value)}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-0.5">Investimentos (MT)</label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={distInvestmentsRaw}
                                  onChange={(e) => setDistInvestmentsRaw(e.target.value)}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-0.5">Dinheiro livre (MT)</label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={distFreeRaw}
                                  onChange={(e) => setDistFreeRaw(e.target.value)}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                                />
                              </div>
                            </div>

                            <div
                              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold flex justify-between ${
                                toCents(distDiff) === 0
                                  ? 'bg-emerald-100/70 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'bg-amber-100/70 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              }`}
                            >
                              <span>Total distribuído: {formatMT(distTotal)}</span>
                              <span>
                                {toCents(distDiff) === 0
                                  ? 'Exacto ✓'
                                  : distDiff > 0
                                  ? `Falta alocar: ${formatMT(distDiff)}`
                                  : `Excedente: ${formatMT(Math.abs(distDiff))}`}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {plannedExpenseOverpay && payingPlannedExpense && (
                  <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 space-y-2 text-xs text-amber-900 dark:text-amber-200">
                    <p className="font-semibold">
                      O valor ({formatMT(parsedAmount)}) ultrapassa o valor pendente planeado (
                      {formatMT(payingPlannedExpense.remaining_amount)}). Deseja registar mesmo assim e actualizar o realizado?
                    </p>
                    <label className="flex items-center gap-2 font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmOverpay}
                        onChange={(e) => setConfirmOverpay(e.target.checked)}
                        className="accent-amber-700"
                      />
                      <span>Confirmo o pagamento acima do valor previsto</span>
                    </label>
                  </div>
                )}

                {expenseDailyLimitWarning && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200"
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>{expenseDailyLimitWarning}</span>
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

            {/* CAMPOS TRANSFERÊNCIA UNIFICADA */}
            {tab === 'transfer' && (
              <>
                {transferPurpose === 'other_reserve' && (
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400 mb-1.5">
                      Nome / tipo da reserva *
                    </label>
                    <input
                      id="transfer-other-reserve-name"
                      type="text"
                      value={otherReserveName}
                      onChange={(e) => setOtherReserveName(e.target.value)}
                      placeholder="Ex.: Reserva Financeira, Fundo de Reserva..."
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                )}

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
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                        Carteira de destino *
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowNewReserveWallet((s) => !s)}
                        className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                      >
                        <ShieldCheck className="w-3 h-3" /> Nova reserva
                      </button>
                    </div>
                    <select
                      id="transfer-to"
                      required
                      value={toAccountId}
                      onChange={(e) => setToAccountId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      {accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name}
                          {acc.is_reserve_wallet ? ' ★ Reserva' : ''} (Real: {formatMT(acc.real_balance)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {showNewReserveWallet && (
                  <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900 space-y-2">
                    <p className="text-xs font-bold text-teal-900 dark:text-teal-200">
                      Criar nova carteira de reservas
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={newReserveWalletName}
                        onChange={(e) => setNewReserveWalletName(e.target.value)}
                        placeholder="Ex.: Reserva Financeira"
                        className="px-3 py-2 rounded-lg border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 text-xs"
                      />
                      <select
                        value={newReserveWalletPurpose}
                        onChange={(e) => setNewReserveWalletPurpose(e.target.value as ReservePurpose)}
                        className="px-2.5 py-2 rounded-lg border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 text-xs"
                      >
                        <option value="general">Reserva financeira</option>
                        <option value="savings">Poupanças</option>
                        <option value="emergency">Fundo de emergência</option>
                        <option value="tithe">Dízimo</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={creatingReserveWallet}
                      onClick={handleCreateInlineReserveWallet}
                      className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      {creatingReserveWallet ? 'A criar...' : 'Criar e seleccionar como destino'}
                    </button>
                  </div>
                )}

                {renderUnifiedFeeBox()}

                {/* Preservar reservas de Poupança, Outras Reservas e Dízimo na transferência */}
                {fromAccount &&
                  (fromAccountSavingsGoals.length > 0 ||
                    fromAccountOtherReserves.length > 0 ||
                    fromAccount.tithe_reserved > 0) && (
                    <div
                      className={`p-3.5 rounded-xl border space-y-2.5 ${
                        transferTouchesReserves
                          ? 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30'
                          : 'border-sky-200 dark:border-sky-900/60 bg-sky-50/60 dark:bg-sky-950/30'
                      }`}
                    >
                      <div className="text-xs">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          Reservas existentes em {fromAccount.name}
                        </p>
                        <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                          {transferPurpose === 'tithe'
                            ? 'A reserva de dízimo seleccionada acompanha o dinheiro para a carteira de destino sem duplicar a obrigação.'
                            : transferTouchesReserves
                            ? 'Atenção: esta transferência toca reservas. Indique que parcelas acompanham para actualizar a localização sem duplicar valores.'
                            : 'Se desejar mover reservas já existentes para a carteira de destino, indique abaixo.'}
                        </p>
                      </div>

                      {transferPurpose === 'normal' &&
                        fromAccountSavingsGoals.map((sg) => (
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
                                      Math.min(
                                        sg.reserved_amount,
                                        transferNetReceived || sg.reserved_amount
                                      )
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

                      {transferPurpose === 'normal' &&
                        fromAccountOtherReserves.map((orv) => (
                          <div
                            key={orv.reserve_name}
                            className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold truncate">{orv.reserve_name}</p>
                              <p className="text-[11px] text-slate-500">
                                Reservado na origem: {formatMT(orv.reserved_amount)}
                              </p>
                            </div>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={otherMovesRaw[orv.reserve_name] ?? ''}
                              onChange={(e) =>
                                setOtherMovesRaw((prev) => ({
                                  ...prev,
                                  [orv.reserve_name]: e.target.value,
                                }))
                              }
                              placeholder="0,00"
                              className="w-24 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-right font-semibold tabular-nums"
                            />
                          </div>
                        ))}

                      {fromAccount.tithe_reserved > 0 &&
                        (transferPurpose === 'normal' || transferPurpose === 'tithe') && (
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
                              onChange={() => {
                                setFeeReserveSource('savings');
                                setConfirmReservedFeeUse(false);
                              }}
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
                          {fromAccount.tithe_reserved >= effectiveFee && (
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="radio"
                                name="feeReserveSource"
                                checked={feeReserveSource === 'tithe'}
                                onChange={() => {
                                  setFeeReserveSource('tithe');
                                  setConfirmReservedFeeUse(false);
                                }}
                              />
                              Utilizar reserva de dízimo restante
                            </label>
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

                          {(feeReserveSource === 'savings' || feeReserveSource === 'tithe') && (
                            <label className="flex items-center gap-2 pt-1 text-amber-900 dark:text-amber-200 font-semibold cursor-pointer">
                              <input
                                type="checkbox"
                                checked={confirmReservedFeeUse}
                                onChange={(e) => setConfirmReservedFeeUse(e.target.checked)}
                              />
                              Confirmo o desconto da taxa sobre a reserva seleccionada
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                {renderTransferSummaryCard(
                  transferPurpose === 'savings'
                    ? `Poupança: ${selectedGoal?.name ?? 'Objectivo'}`
                    : transferPurpose === 'other_reserve'
                    ? `Outra reserva: ${otherReserveName || 'Reserva Financeira'}`
                    : TRANSFER_PURPOSE_LABELS[transferPurpose]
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
                ? 'Confirmar reserva'
                : 'Confirmar transferência'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
