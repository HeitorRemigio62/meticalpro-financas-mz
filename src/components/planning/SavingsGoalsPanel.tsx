import React, { useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  ArrowDownCircle,
  ArrowUpCircle,
  ArrowLeftRight,
  Eye,
  Edit3,
  Tags,
  AlertTriangle,
  X,
  ShieldCheck,
  Wallet,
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
import { useFinance } from '../../context/FinanceContext';
import { matchTransferFeeRule } from '../../utils/feeCalculator';
import {
  formatDateMZ,
  formatMT,
  fromCents,
  MONTHS_PT,
  parseAmountInput,
  subtractExact,
  sumExact,
  toCents,
  todayISO,
} from '../../lib/money';
import {
  SAVINGS_STATUS_LABELS,
  type FeeMode,
  type QuickActionType,
  type SavingsAllocation,
  type SavingsGoalStatus,
  type SavingsGoalSummary,
  type TransferPurpose,
} from '../../types/finance';

interface SavingsGoalsPanelProps {
  onToast: (msg: string) => void;
  onOpenQuickAction?: (
    type?: QuickActionType,
    opts?: {
      fromAccountId?: string;
      toAccountId?: string;
      transferPurpose?: TransferPurpose;
      amount?: number;
      goalId?: string;
    }
  ) => void;
}

export const SavingsGoalsPanel: React.FC<SavingsGoalsPanelProps> = ({
  onToast,
  onOpenQuickAction,
}) => {
  const {
    accounts,
    transfers,
    feeRules,
    settings,
    savingsCategories,
    savingsGoals,
    savingsGoalAccounts,
    savingsAllocations,
    otherReserveBalances,
    createAccount,
    updateSettings,
    createSavingsCategory,
    deleteSavingsCategory,
    createSavingsGoal,
    updateSavingsGoal,
    deleteSavingsGoal,
    recordSavingsAllocation,
    withdrawSavingsWithTransfer,
    updateSavingsAllocation,
    deleteSavingsAllocation,
    recordOtherReserveAllocation,
    createTransfer,
  } = useFinance();

  const accMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  // Configuração rápida da carteira de destino das reservas (Parte 1)
  const [newReserveWalletModal, setNewReserveWalletModal] = useState(false);
  const [newResWalletName, setNewResWalletName] = useState('Reserva Financeira');
  const [newResWalletBalRaw, setNewResWalletBalRaw] = useState('0');
  const [savingResWallet, setSavingResWallet] = useState(false);

  // Modal rápida para associar/retirar "Outra reserva" na mesma carteira
  const [otherResModalOpen, setOtherResModalOpen] = useState(false);
  const [otherResAccId, setOtherResAccId] = useState(() => accounts[0]?.id ?? '');
  const [otherResName, setOtherResName] = useState('Reserva Financeira');
  const [otherResType, setOtherResType] = useState<'deposit' | 'withdrawal'>('deposit');
  const [otherResAmountRaw, setOtherResAmountRaw] = useState('');
  const [otherResDate, setOtherResDate] = useState(todayISO());
  const [otherResNotes, setOtherResNotes] = useState('');
  const [savingOtherRes, setSavingOtherRes] = useState(false);

  // Filtros da lista de objectivos
  const [statusFilter, setStatusFilter] = useState<'all' | SavingsGoalStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Modal criar/editar objectivo (Parte 4.1 & 4.2)
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<SavingsGoalSummary | null>(null);
  const [goalName, setGoalName] = useState('');
  const [goalCategory, setGoalCategory] = useState('Objectivos pessoais');
  const [goalTargetRaw, setGoalTargetRaw] = useState('');
  const [goalPlannedMonthlyRaw, setGoalPlannedMonthlyRaw] = useState('');
  const [goalDefaultAccId, setGoalDefaultAccId] = useState('');
  const [goalStartDate, setGoalStartDate] = useState(todayISO());
  const [goalTargetDate, setGoalTargetDate] = useState('');
  const [goalStatus, setGoalStatus] = useState<SavingsGoalStatus>('active');
  const [goalDesc, setGoalDesc] = useState('');
  const [savingGoal, setSavingGoal] = useState(false);

  // Modal categorias personalizadas
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [savingCat, setSavingCat] = useState(false);

  // Modal adicionar / levantar dinheiro (com suporte multi-carteira e taxas unificadas — Parte 4.3 e 4.5)
  const [allocModal, setAllocModal] = useState<{
    goal: SavingsGoalSummary;
    mode: 'deposit' | 'withdrawal';
    editingAllocation?: SavingsAllocation | null;
  } | null>(null);
  const [allocAccountId, setAllocAccountId] = useState(() => accounts[0]?.id ?? '');
  const [allocDestAccountId, setAllocDestAccountId] = useState(() => accounts[0]?.id ?? '');
  const [allocAmountRaw, setAllocAmountRaw] = useState('');
  const [allocDate, setAllocDate] = useState(todayISO());
  const [allocNotes, setAllocNotes] = useState('');
  const [allocFeeEnabled, setAllocFeeEnabled] = useState(true);
  const [allocFeeInputMode, setAllocFeeInputMode] = useState<'auto' | 'manual'>('auto');
  const [allocManualFeeRaw, setAllocManualFeeRaw] = useState('0');
  const [allocFeeMode, setAllocFeeMode] = useState<FeeMode>('additional');
  const [allocFeeSource, setAllocFeeSource] = useState<'available' | 'savings'>('available');
  const [allocError, setAllocError] = useState<string | null>(null);
  const [savingAlloc, setSavingAlloc] = useState(false);

  // Modal detalhes + histórico do objectivo
  const [detailGoalId, setDetailGoalId] = useState<string | null>(null);
  const [histTypeFilter, setHistTypeFilter] = useState<string>('all');
  const [histAccFilter, setHistAccFilter] = useState<string>('all');

  const detailGoal = useMemo(
    () => savingsGoals.find((g) => g.id === detailGoalId) ?? null,
    [savingsGoals, detailGoalId]
  );

  const defaultReserveWallet = useMemo(
    () =>
      accounts.find((a) => a.id === settings?.default_savings_reserve_account_id) ??
      accounts.find((a) => a.is_reserve_wallet && a.reserve_purpose !== 'tithe') ??
      null,
    [accounts, settings]
  );

  // Métricas completas do Painel Geral de Reservas & Poupanças (Parte 6.1)
  const overview = useMemo(() => {
    const totalSaved = sumExact(savingsGoals.map((g) => g.accumulated_amount));
    const totalTitheReserved = sumExact(accounts.map((a) => a.tithe_reserved));
    const totalOtherReserved = sumExact(accounts.map((a) => a.other_reserved));
    const reserveWalletsTotal = sumExact(
      accounts.filter((a) => a.is_reserve_wallet).map((a) => a.real_balance)
    );
    const totalAvailableFree = sumExact(accounts.map((a) => a.available_balance));
    const totalTarget = sumExact(
      savingsGoals.filter((g) => g.status !== 'paused').map((g) => g.target_amount)
    );
    const totalRemaining = Math.max(0, subtractExact(totalTarget, totalSaved));
    const activeCount = savingsGoals.filter((g) => g.status !== 'paused').length;
    const inProgressCount = savingsGoals.filter((g) => g.status === 'active').length;
    const completedCount = savingsGoals.filter((g) => g.status === 'completed').length;
    const overallPct =
      totalTarget > 0 ? Math.min(100, Math.round((totalSaved / totalTarget) * 1000) / 10) : 0;

    const totalReserveTransfers = sumExact(
      transfers
        .filter(
          (t) =>
            t.transfer_purpose === 'savings' ||
            t.transfer_purpose === 'tithe' ||
            t.transfer_purpose === 'other_reserve' ||
            t.savings_reserve_transferred > 0 ||
            t.tithe_reserve_transferred > 0 ||
            t.other_reserve_transferred > 0
        )
        .map((t) => t.net_received)
    );
    const totalWithdrawals = sumExact(
      savingsAllocations.filter((a) => a.allocation_type === 'withdrawal').map((a) => a.amount)
    );

    return {
      totalSaved,
      totalTitheReserved,
      totalOtherReserved,
      reserveWalletsTotal,
      totalAvailableFree,
      totalTarget,
      totalRemaining,
      activeCount,
      inProgressCount,
      completedCount,
      overallPct,
      totalReserveTransfers,
      totalWithdrawals,
    };
  }, [savingsGoals, accounts, transfers, savingsAllocations]);

  // Distribuição total das reservas por carteira real
  const walletDistribution = useMemo(() => {
    const byAcc = new Map<string, number>();
    for (const row of savingsGoalAccounts) {
      byAcc.set(row.account_id, sumExact([byAcc.get(row.account_id) ?? 0, row.reserved_amount]));
    }
    return Array.from(byAcc.entries())
      .map(([accId, total]) => ({
        accountId: accId,
        name: accMap.get(accId)?.name ?? 'Conta',
        total,
      }))
      .filter((x) => x.total > 0)
      .sort((a, b) => b.total - a.total);
  }, [savingsGoalAccounts, accMap]);

  // Evolução mensal das contribuições vs levantamentos (últimos 6 meses)
  const monthlyChartData = useMemo(() => {
    const now = new Date();
    const map = new Map<string, { label: string; contribuicoes: number; levantamentos: number }>();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      map.set(key, {
        label: `${MONTHS_PT[d.getMonth()].slice(0, 3)}/${String(d.getFullYear()).slice(2)}`,
        contribuicoes: 0,
        levantamentos: 0,
      });
    }
    for (const a of savingsAllocations) {
      const key = a.allocation_date.slice(0, 7);
      const bucket = map.get(key);
      if (!bucket) continue;
      if (a.allocation_type === 'deposit') {
        bucket.contribuicoes = sumExact([bucket.contribuicoes, a.amount]);
      } else if (a.allocation_type === 'withdrawal') {
        bucket.levantamentos = sumExact([bucket.levantamentos, a.amount]);
      }
    }
    return Array.from(map.values());
  }, [savingsAllocations]);

  const filteredGoals = useMemo(
    () =>
      savingsGoals.filter((g) => {
        if (statusFilter !== 'all' && g.status !== statusFilter) return false;
        if (categoryFilter !== 'all' && g.category !== categoryFilter) return false;
        return true;
      }),
    [savingsGoals, statusFilter, categoryFilter]
  );

  // Histórico com saldo acumulado progressivo para o objectivo seleccionado
  const detailHistory = useMemo(() => {
    if (!detailGoal) return [];
    const asc = savingsAllocations
      .filter((a) => a.goal_id === detailGoal.id)
      .slice()
      .sort(
        (a, b) =>
          a.allocation_date.localeCompare(b.allocation_date) ||
          a.created_at.localeCompare(b.created_at)
      );

    let running = 0;
    const withRunning = asc.map((a) => {
      const delta =
        a.allocation_type === 'deposit' || a.allocation_type === 'transfer_in'
          ? a.amount
          : -a.amount;
      running = sumExact([running, delta]);
      return { ...a, balanceAfter: running };
    });

    return withRunning
      .reverse()
      .filter((item) => {
        if (histTypeFilter !== 'all' && item.allocation_type !== histTypeFilter) return false;
        if (histAccFilter !== 'all' && item.account_id !== histAccFilter) return false;
        return true;
      });
  }, [detailGoal, savingsAllocations, histTypeFilter, histAccFilter]);

  const detailWalletBreakdown = useMemo(() => {
    if (!detailGoal) return [];
    return savingsGoalAccounts.filter((sa) => sa.goal_id === detailGoal.id);
  }, [detailGoal, savingsGoalAccounts]);

  const categoryOptions = useMemo(() => {
    const names = savingsCategories.map((c) => c.name);
    for (const fallback of [
      'Reserva de emergência',
      'Comprar algo importante',
      'Investimentos',
      'Objectivos pessoais',
      'Outros',
    ]) {
      if (!names.includes(fallback)) names.push(fallback);
    }
    return names;
  }, [savingsCategories]);

  // Cálculo de taxa no modal Adicionar / Levantar entre carteiras diferentes
  const allocOriginAcc = accMap.get(allocAccountId);
  const allocDestAcc = accMap.get(allocDestAccountId);
  const allocAmount = parseAmountInput(allocAmountRaw);
  const isAllocCrossWallet = Boolean(
    allocModal && !allocModal.editingAllocation && allocAccountId && allocDestAccountId && allocAccountId !== allocDestAccountId
  );

  const allocAutoFeeMatch = useMemo(
    () => matchTransferFeeRule(feeRules, allocOriginAcc, allocDestAcc, allocAmount),
    [feeRules, allocOriginAcc, allocDestAcc, allocAmount]
  );

  const allocEffectiveFee = !isAllocCrossWallet || !allocFeeEnabled
    ? 0
    : allocFeeInputMode === 'auto'
    ? allocAutoFeeMatch.calculatedFee
    : parseAmountInput(allocManualFeeRaw);

  const allocTotalDebited =
    allocFeeMode === 'additional'
      ? fromCents(toCents(allocAmount) + toCents(allocEffectiveFee))
      : allocAmount;

  const allocNetReceived =
    allocFeeMode === 'additional'
      ? allocAmount
      : Math.max(0, fromCents(toCents(allocAmount) - toCents(allocEffectiveFee)));

  const handleCreateDefaultReserveWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newResWalletName.trim()) return;
    setSavingResWallet(true);
    try {
      const createdId = await createAccount({
        name: newResWalletName.trim(),
        account_type: 'other',
        initial_balance: parseAmountInput(newResWalletBalRaw),
        color: '#0f766e',
        is_reserve_wallet: true,
        reserve_purpose: 'general',
      });
      if (createdId) {
        await updateSettings({ default_savings_reserve_account_id: createdId });
      }
      setNewReserveWalletModal(false);
      setNewResWalletName('Reserva Financeira');
      setNewResWalletBalRaw('0');
      onToast(`Carteira de reserva "${newResWalletName.trim()}" criada e definida como destino padrão!`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao criar carteira de reserva.');
    } finally {
      setSavingResWallet(false);
    }
  };

  const openCreateGoal = () => {
    setEditingGoal(null);
    setGoalName('');
    setGoalCategory(categoryOptions[0] ?? 'Objectivos pessoais');
    setGoalTargetRaw('');
    setGoalPlannedMonthlyRaw('');
    setGoalDefaultAccId(settings?.default_savings_reserve_account_id ?? '');
    setGoalStartDate(todayISO());
    setGoalTargetDate('');
    setGoalStatus('active');
    setGoalDesc('');
    setGoalModalOpen(true);
  };

  const openEditGoal = (goal: SavingsGoalSummary) => {
    setEditingGoal(goal);
    setGoalName(goal.name);
    setGoalCategory(goal.category || 'Objectivos pessoais');
    setGoalTargetRaw(String(goal.target_amount));
    setGoalPlannedMonthlyRaw(
      goal.planned_monthly_contribution > 0 ? String(goal.planned_monthly_contribution) : ''
    );
    setGoalDefaultAccId(goal.default_account_id ?? '');
    setGoalStartDate(goal.start_date || todayISO());
    setGoalTargetDate(goal.target_date ?? '');
    setGoalStatus(goal.status);
    setGoalDesc(goal.description ?? '');
    setGoalModalOpen(true);
  };

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = parseAmountInput(goalTargetRaw);
    if (!goalName.trim() || target <= 0) {
      onToast('Indique o nome e uma meta superior a 0 MT.');
      return;
    }
    const plannedMonthly = parseAmountInput(goalPlannedMonthlyRaw);
    setSavingGoal(true);
    try {
      if (editingGoal) {
        await updateSavingsGoal(editingGoal.id, {
          name: goalName.trim(),
          category: goalCategory,
          start_date: goalStartDate,
          status: goalStatus,
          target_amount: target,
          target_date: goalTargetDate || null,
          default_account_id: goalDefaultAccId || null,
          planned_monthly_contribution: plannedMonthly,
          description: goalDesc,
        });
        onToast(`Objectivo "${goalName.trim()}" actualizado.`);
      } else {
        await createSavingsGoal({
          name: goalName.trim(),
          category: goalCategory,
          start_date: goalStartDate,
          status: goalStatus,
          target_amount: target,
          target_date: goalTargetDate || null,
          default_account_id: goalDefaultAccId || null,
          planned_monthly_contribution: plannedMonthly,
          description: goalDesc,
        });
        onToast(`Objectivo "${goalName.trim()}" criado com sucesso.`);
      }
      setGoalModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao guardar objectivo.');
    } finally {
      setSavingGoal(false);
    }
  };

  const openAllocModal = (
    goal: SavingsGoalSummary,
    mode: 'deposit' | 'withdrawal',
    editingAllocation?: SavingsAllocation | null
  ) => {
    setAllocError(null);
    setAllocFeeEnabled(true);
    setAllocFeeInputMode('auto');
    setAllocManualFeeRaw('0');
    setAllocFeeMode('additional');
    setAllocFeeSource('available');

    if (editingAllocation) {
      setAllocAccountId(editingAllocation.account_id);
      setAllocDestAccountId(editingAllocation.account_id);
      setAllocAmountRaw(String(editingAllocation.amount));
      setAllocDate(editingAllocation.allocation_date);
      setAllocNotes(editingAllocation.notes ?? '');
      setAllocModal({ goal, mode, editingAllocation });
      return;
    }

    if (mode === 'withdrawal') {
      const firstGoalAcc = savingsGoalAccounts.find(
        (sa) => sa.goal_id === goal.id && sa.reserved_amount > 0
      );
      const originAcc = firstGoalAcc?.account_id ?? accounts[0]?.id ?? '';
      setAllocAccountId(originAcc);
      setAllocDestAccountId(originAcc);
    } else {
      const originAcc = accounts.find((a) => !a.is_reserve_wallet)?.id ?? accounts[0]?.id ?? '';
      const destAcc =
        goal.default_account_id ||
        settings?.default_savings_reserve_account_id ||
        originAcc;
      setAllocAccountId(originAcc);
      setAllocDestAccountId(destAcc);
    }
    setAllocAmountRaw('');
    setAllocDate(todayISO());
    setAllocNotes('');
    setAllocModal({ goal, mode, editingAllocation: null });
  };

  const handleSaveAlloc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocModal) return;
    setAllocError(null);
    if (allocAmount <= 0) {
      setAllocError('Introduza um valor superior a 0 MT.');
      return;
    }

    setSavingAlloc(true);
    try {
      if (allocModal.editingAllocation) {
        await updateSavingsAllocation({
          allocation_id: allocModal.editingAllocation.id,
          account_id: allocAccountId,
          amount: allocAmount,
          allocation_date: allocDate,
          notes: allocNotes,
        });
        onToast('Operação de poupança actualizada e saldos recalculados.');
      } else if (allocModal.mode === 'deposit') {
        if (allocAccountId === allocDestAccountId) {
          await recordSavingsAllocation({
            goal_id: allocModal.goal.id,
            account_id: allocAccountId,
            allocation_type: 'deposit',
            amount: allocAmount,
            allocation_date: allocDate,
            notes: allocNotes,
            idempotency_key: crypto.randomUUID(),
          });
          onToast(`Associados ${formatMT(allocAmount)} em ${allocOriginAcc?.name} a "${allocModal.goal.name}".`);
        } else {
          if (allocFeeMode === 'deducted' && allocEffectiveFee >= allocAmount) {
            throw new Error('A taxa descontada deve ser inferior ao valor transferido.');
          }
          await createTransfer({
            from_account_id: allocAccountId,
            to_account_id: allocDestAccountId,
            amount: allocAmount,
            fee_amount: allocEffectiveFee,
            fee_mode: allocFeeMode,
            fee_rule_id:
              allocFeeEnabled && allocFeeInputMode === 'auto' ? allocAutoFeeMatch.rule?.id ?? null : null,
            transfer_purpose: 'savings',
            savings_goal_id: allocModal.goal.id,
            transfer_date: allocDate,
            description: allocNotes.trim() || `Reserva para ${allocModal.goal.name}`,
            notes: allocNotes,
            idempotency_key: crypto.randomUUID(),
          });
          onToast(
            `Transferidos e reservados ${formatMT(allocNetReceived)} em ${allocDestAcc?.name} para "${allocModal.goal.name}".`
          );
        }
      } else {
        // Parte 4.5 — Retirar da reserva (mesma carteira ou com transferência real + taxas)
        await withdrawSavingsWithTransfer({
          goal_id: allocModal.goal.id,
          from_account_id: allocAccountId,
          to_account_id: allocDestAccountId,
          amount: allocAmount,
          fee_amount: allocAccountId === allocDestAccountId ? 0 : allocEffectiveFee,
          fee_mode: allocFeeMode,
          fee_rule_id:
            allocAccountId !== allocDestAccountId && allocFeeEnabled && allocFeeInputMode === 'auto'
              ? allocAutoFeeMatch.rule?.id ?? null
              : null,
          fee_reserve_source: allocFeeSource,
          withdrawal_date: allocDate,
          notes: allocNotes,
          idempotency_key: crypto.randomUUID(),
        });
        onToast(
          allocAccountId === allocDestAccountId
            ? `Retirados ${formatMT(allocAmount)} da reserva "${allocModal.goal.name}".`
            : `Retirados e transferidos ${formatMT(allocNetReceived)} para ${allocDestAcc?.name}.`
        );
      }
      setAllocModal(null);
    } catch (err) {
      setAllocError(err instanceof Error ? err.message : 'Erro na operação de poupança.');
    } finally {
      setSavingAlloc(false);
    }
  };

  const handleDeleteAlloc = async (allocId: string) => {
    try {
      await deleteSavingsAllocation(allocId);
      onToast('Registo de poupança anulado e saldos recalculados.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Não foi possível anular este registo.');
    }
  };

  const depositExceedsAvailable =
    allocModal?.mode === 'deposit' &&
    !allocModal.editingAllocation &&
    allocOriginAcc &&
    (isAllocCrossWallet ? allocNetReceived : allocAmount) > allocOriginAcc.available_balance;

  return (
    <div className="space-y-6">
      {/* ================================================================
          PARTE 1: CONFIGURAÇÃO DA CARTEIRA DE DESTINO DAS RESERVAS
         ================================================================ */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-base text-slate-900 dark:text-white">
                Carteira de destino das reservas
              </h2>
              <p className="text-xs text-slate-500">
                Escolha ou crie uma carteira real para guardar poupanças e reservas separadas das contas do dia-a-dia.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenQuickAction && (
              <button
                id="btn-reservar-dinheiro"
                type="button"
                onClick={() =>
                  onOpenQuickAction('transfer', {
                    toAccountId: defaultReserveWallet?.id,
                    transferPurpose: 'savings',
                  })
                }
                className="px-4 py-2 rounded-xl bg-[#0f2544] hover:bg-[#16335c] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                Reservar dinheiro
              </button>
            )}
            <button
              type="button"
              onClick={() => setOtherResModalOpen(true)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Outras reservas
            </button>
            <button
              type="button"
              onClick={() => setNewReserveWalletModal(true)}
              className="px-3.5 py-2 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 text-teal-800 dark:text-teal-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Criar carteira de reservas
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="md:col-span-6">
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
              Carteira de destino padrão para novas reservas
            </label>
            <select
              id="default-reserve-wallet-select"
              value={settings?.default_savings_reserve_account_id ?? ''}
              onChange={async (e) => {
                await updateSettings({
                  default_savings_reserve_account_id: e.target.value || null,
                });
                onToast('Carteira de destino padrão das reservas actualizada.');
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
            >
              <option value="">Escolher em cada operação (sem padrão fixo)</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} — Real: {formatMT(acc.real_balance)}
                  {acc.is_reserve_wallet ? ' (Carteira de reserva)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-6 grid grid-cols-3 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60">
              <span className="text-[11px] text-slate-500 block">Saldo actual da carteira</span>
              <span className="font-bold tabular-nums">
                {defaultReserveWallet ? formatMT(defaultReserveWallet.real_balance) : '—'}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60">
              <span className="text-[11px] text-slate-500 block">Alocado nela</span>
              <span className="font-bold tabular-nums text-sky-700 dark:text-sky-400">
                {defaultReserveWallet
                  ? formatMT(
                      sumExact([
                        defaultReserveWallet.savings_reserved,
                        defaultReserveWallet.other_reserved,
                        defaultReserveWallet.tithe_reserved,
                      ])
                    )
                  : '—'}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60">
              <span className="text-[11px] text-slate-500 block">Não alocado</span>
              <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                {defaultReserveWallet ? formatMT(defaultReserveWallet.available_balance) : '—'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Cabeçalho e acções principais dos objectivos */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-base text-slate-900 dark:text-white">
            Painel geral de reservas e poupanças por objectivos
          </h2>
          <p className="text-xs text-slate-500">
            Dinheiro reservado com rastreabilidade exacta por carteira e sem dupla dedução do saldo disponível.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCatModalOpen(true)}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Tags className="w-3.5 h-3.5" />
            Categorias
          </button>
          <button
            id="btn-new-savings-goal"
            type="button"
            onClick={openCreateGoal}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Novo objectivo
          </button>
        </div>
      </div>

      {/* KPIs Completos do Painel Geral de Reservas (Parte 6.1) */}
      <div id="reserves-overview-panel" className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-[#0f2544] text-white rounded-2xl p-4">
          <span className="text-xs text-slate-300">Total reservado (poupanças)</span>
          <p id="savings-total-saved" className="text-xl sm:text-2xl font-bold tabular-nums mt-1">
            {formatMT(overview.totalSaved)}
          </p>
          <span className="text-[11px] text-slate-300">
            Falta p/ metas: {formatMT(overview.totalRemaining)} ({overview.overallPct.toFixed(0)}%)
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <span className="text-xs text-slate-500">Dízimo & Outras reservas</span>
          <p className="text-xl sm:text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400 mt-1">
            {formatMT(sumExact([overview.totalTitheReserved, overview.totalOtherReserved]))}
          </p>
          <span className="text-[11px] text-slate-400">
            Dízimo: {formatMT(overview.totalTitheReserved)} • Outras: {formatMT(overview.totalOtherReserved)}
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <span className="text-xs text-slate-500">Saldo em carteiras de reservas</span>
          <p className="text-xl sm:text-2xl font-bold tabular-nums text-teal-700 dark:text-teal-400 mt-1">
            {formatMT(overview.reserveWalletsTotal)}
          </p>
          <span className="text-[11px] text-slate-400">
            Disponível livre geral: {formatMT(overview.totalAvailableFree)}
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <span className="text-xs text-slate-500">Transferências p/ reservas</span>
          <p className="text-xl sm:text-2xl font-bold tabular-nums mt-1">
            {formatMT(overview.totalReserveTransfers)}
          </p>
          <span className="text-[11px] text-slate-400">
            Levantamentos: {formatMT(overview.totalWithdrawals)} • {overview.activeCount} obj. activos ({overview.completedCount} concl.)
          </span>
        </div>
      </div>

      {/* Outras reservas activas (se existirem) */}
      {otherReserveBalances.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between mb-2.5">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">
              Outras reservas personalizadas ({otherReserveBalances.length})
            </h3>
            <button
              type="button"
              onClick={() => setOtherResModalOpen(true)}
              className="text-xs font-semibold text-[#0f2544] dark:text-sky-400 hover:underline cursor-pointer"
            >
              Gerir outras reservas
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {otherReserveBalances.map((o) => (
              <div
                key={`${o.account_id}-${o.reserve_name}`}
                className="flex items-center justify-between p-3 rounded-xl bg-teal-50/50 dark:bg-teal-950/20 border border-teal-100 dark:border-teal-900 text-xs"
              >
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">{o.reserve_name}</p>
                  <p className="text-slate-500">{o.account_name}</p>
                </div>
                <span className="font-bold tabular-nums text-teal-700 dark:text-teal-400">
                  {formatMT(o.reserved_amount)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Evolução Mensal + Distribuição por Carteira */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <h3 className="font-bold text-sm mb-1">Evolução mensal das contribuições</h3>
          <p className="text-xs text-slate-500 mb-3">Contribuições vs levantamentos (6 meses)</p>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(v) => formatMT(Number(v))} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar
                  dataKey="contribuicoes"
                  name="Contribuições"
                  fill="#059669"
                  radius={[5, 5, 0, 0]}
                />
                <Bar
                  dataKey="levantamentos"
                  name="Levantamentos"
                  fill="#d97706"
                  radius={[5, 5, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <h3 className="font-bold text-sm mb-1">Distribuição das poupanças por carteira</h3>
          <p className="text-xs text-slate-500 mb-3">
            Onde está guardado cada metical dos objectivos
          </p>
          {walletDistribution.length === 0 ? (
            <p className="text-xs text-slate-400 py-14 text-center">
              Nenhuma reserva de poupança alocada ainda.
            </p>
          ) : (
            <div className="space-y-3">
              {walletDistribution.map((w) => {
                const pct =
                  overview.totalSaved > 0
                    ? Math.round((w.total / overview.totalSaved) * 100)
                    : 0;
                return (
                  <div key={w.accountId} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold">{w.name}</span>
                      <span className="font-bold tabular-nums">
                        {formatMT(w.total)} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0f2544] dark:bg-emerald-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Filtros de objectivos */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | SavingsGoalStatus)}
          className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
        >
          <option value="all">Todos os estados</option>
          <option value="active">Em curso</option>
          <option value="completed">Concluídos</option>
          <option value="paused">Pausados</option>
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
        >
          <option value="all">Todas as categorias</option>
          {categoryOptions.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Cartões individuais de cada objectivo */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredGoals.map((goal) => {
          const dist = savingsGoalAccounts.filter((sa) => sa.goal_id === goal.id);
          const prefAcc = goal.default_account_id ? accMap.get(goal.default_account_id) : null;
          return (
            <div
              key={goal.id}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-bold text-base text-slate-900 dark:text-white">
                      {goal.name}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        goal.status === 'completed'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : goal.status === 'paused'
                          ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          : 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300'
                      }`}
                    >
                      {SAVINGS_STATUS_LABELS[goal.status]}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {goal.category}
                    {goal.target_date ? ` • Meta até ${formatDateMZ(goal.target_date)}` : ''}
                  </p>
                  {prefAcc && (
                    <p className="text-[11px] text-teal-700 dark:text-teal-400 mt-0.5 flex items-center gap-1">
                      <Wallet className="w-3 h-3" /> Carteira preferencial: {prefAcc.name}
                    </p>
                  )}
                  {goal.description && (
                    <p className="text-xs text-slate-400 mt-1">{goal.description}</p>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditGoal(goal)}
                    title="Editar objectivo"
                    className="p-1.5 text-slate-400 hover:text-[#0f2544] cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteSavingsGoal(goal.id);
                      onToast('Objectivo eliminado.');
                    }}
                    title="Eliminar objectivo"
                    className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="text-slate-500 block">Acumulado</span>
                    <span className="font-bold text-sm tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatMT(goal.accumulated_amount)}
                    </span>
                  </div>
                  <div className="text-center">
                    <span className="text-slate-500 block">Falta</span>
                    <span className="font-bold text-sm tabular-nums text-slate-800 dark:text-slate-200">
                      {formatMT(goal.remaining_amount)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-slate-500 block">Meta ({goal.progress_percent.toFixed(0)}%)</span>
                    <span className="font-semibold text-sm tabular-nums">
                      {formatMT(goal.target_amount)}
                    </span>
                  </div>
                </div>

                <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all"
                    style={{ width: `${Math.min(100, goal.progress_percent)}%` }}
                  />
                </div>

                {goal.planned_monthly_contribution > 0 && (
                  <div className="flex justify-between text-[11px] text-slate-500 pt-0.5">
                    <span>Contribuição mensal planeada: {formatMT(goal.planned_monthly_contribution)}</span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      Realizada este mês: {formatMT(goal.current_month_contributed)}
                    </span>
                  </div>
                )}
              </div>

              {/* Distribuição por carteira dentro do cartão */}
              {dist.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {dist.map((d) => (
                    <span
                      key={d.account_id}
                      className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-[11px] font-medium tabular-nums"
                    >
                      {d.account_name}: <strong>{formatMT(d.reserved_amount)}</strong>
                    </span>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => openAllocModal(goal, 'deposit')}
                  className="py-2 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                >
                  <ArrowDownCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Adicionar</span>
                </button>
                <button
                  type="button"
                  disabled={goal.accumulated_amount <= 0}
                  onClick={() => openAllocModal(goal, 'withdrawal')}
                  className="py-2 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Retirar</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHistTypeFilter('all');
                    setHistAccFilter('all');
                    setDetailGoalId(goal.id);
                  }}
                  className="py-2 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[#0f2544] dark:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                  <span>Detalhes</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal Criar Carteira de Reservas */}
      {newReserveWalletModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Nova carteira para reservas</h3>
              <button
                type="button"
                onClick={() => setNewReserveWalletModal(false)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateDefaultReserveWallet} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Nome personalizado *
                </label>
                <input
                  type="text"
                  required
                  value={newResWalletName}
                  onChange={(e) => setNewResWalletName(e.target.value)}
                  placeholder="Ex.: Reserva Financeira, Fundo de Emergência..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Saldo inicial (MT)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={newResWalletBalRaw}
                  onChange={(e) => setNewResWalletBalRaw(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNewReserveWalletModal(false)}
                  className="px-4 py-2 rounded-xl text-sm text-slate-600 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingResWallet}
                  className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold cursor-pointer"
                >
                  {savingResWallet ? 'A criar...' : 'Criar e definir padrão'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Gerir Outras Reservas (na carteira seleccionada) */}
      {otherResModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-5 space-y-3.5 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Outras reservas personalizadas</h3>
              <button
                type="button"
                onClick={() => setOtherResModalOpen(false)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Associe ou liberte valores que já estão numa carteira. Para transferir dinheiro de outra carteira para reserva, clique em "Reservar dinheiro".
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const amt = parseAmountInput(otherResAmountRaw);
                if (!otherResName.trim() || amt <= 0) {
                  onToast('Indique o nome e valor > 0 MT.');
                  return;
                }
                setSavingOtherRes(true);
                try {
                  await recordOtherReserveAllocation({
                    account_id: otherResAccId,
                    reserve_name: otherResName.trim(),
                    allocation_type: otherResType,
                    amount: amt,
                    allocation_date: otherResDate,
                    notes: otherResNotes,
                    idempotency_key: crypto.randomUUID(),
                  });
                  onToast('Outra reserva actualizada com sucesso.');
                  setOtherResModalOpen(false);
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Erro ao actualizar reserva.');
                } finally {
                  setSavingOtherRes(false);
                }
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setOtherResType('deposit')}
                  className={`py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                    otherResType === 'deposit'
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Reservar
                </button>
                <button
                  type="button"
                  onClick={() => setOtherResType('withdrawal')}
                  className={`py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                    otherResType === 'withdrawal'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Retirar
                </button>
              </div>
              <input
                type="text"
                required
                value={otherResName}
                onChange={(e) => setOtherResName(e.target.value)}
                placeholder="Nome da reserva (Ex.: Reserva Financeira)"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <select
                value={otherResAccId}
                onChange={(e) => setOtherResAccId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} (Disp.: {formatMT(a.available_balance)} | Outras: {formatMT(a.other_reserved)})
                  </option>
                ))}
              </select>
              <input
                type="text"
                inputMode="decimal"
                required
                value={otherResAmountRaw}
                onChange={(e) => setOtherResAmountRaw(e.target.value)}
                placeholder="Valor (MT)"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-bold tabular-nums"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={otherResDate}
                  onChange={(e) => setOtherResDate(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
                <input
                  type="text"
                  value={otherResNotes}
                  onChange={(e) => setOtherResNotes(e.target.value)}
                  placeholder="Descrição..."
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setOtherResModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-sm text-slate-600 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingOtherRes}
                  className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold cursor-pointer"
                >
                  {savingOtherRes ? 'A guardar...' : 'Confirmar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Criar / Editar Objectivo */}
      {goalModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full max-h-[92dvh] flex flex-col shadow-xl">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-bold text-base">
                {editingGoal ? 'Editar objectivo de poupança' : 'Novo objectivo de poupança'}
              </h3>
              <button
                type="button"
                onClick={() => setGoalModalOpen(false)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveGoal} className="p-5 space-y-3.5 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Nome do objectivo *
                </label>
                <input
                  type="text"
                  required
                  value={goalName}
                  onChange={(e) => setGoalName(e.target.value)}
                  placeholder="Ex.: Comprar computador"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Categoria
                  </label>
                  <select
                    value={goalCategory}
                    onChange={(e) => setGoalCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    {categoryOptions.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Estado
                  </label>
                  <select
                    value={goalStatus}
                    onChange={(e) => setGoalStatus(e.target.value as SavingsGoalStatus)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="active">Em curso</option>
                    <option value="completed">Concluído</option>
                    <option value="paused">Pausado</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Valor da meta (MT) *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={goalTargetRaw}
                    onChange={(e) => setGoalTargetRaw(e.target.value)}
                    placeholder="Ex.: 50000"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Contribuição mensal (MT)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={goalPlannedMonthlyRaw}
                    onChange={(e) => setGoalPlannedMonthlyRaw(e.target.value)}
                    placeholder="Ex.: 5000"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Carteira onde guardar (opcional)
                </label>
                <select
                  value={goalDefaultAccId}
                  onChange={(e) => setGoalDefaultAccId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="">Escolher por contribuição</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {a.is_reserve_wallet ? ' ★ Reserva' : ''} (Real: {formatMT(a.real_balance)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Data de início</label>
                  <input
                    type="date"
                    value={goalStartDate}
                    onChange={(e) => setGoalStartDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Conclusão prevista</label>
                  <input
                    type="date"
                    value={goalTargetDate}
                    onChange={(e) => setGoalTargetDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
              </div>

              <textarea
                rows={2}
                value={goalDesc}
                onChange={(e) => setGoalDesc(e.target.value)}
                placeholder="Descrição opcional..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setGoalModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-sm text-slate-600 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingGoal}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
                >
                  {savingGoal
                    ? 'A guardar...'
                    : editingGoal
                    ? 'Guardar alterações'
                    : 'Criar objectivo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Categorias Personalizadas de Poupança */}
      {catModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Categorias de poupança</h3>
              <button
                type="button"
                onClick={() => setCatModalOpen(false)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newCatName.trim()) return;
                setSavingCat(true);
                try {
                  await createSavingsCategory({ name: newCatName.trim() });
                  setNewCatName('');
                  onToast('Categoria de poupança criada.');
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Erro ao criar categoria.');
                } finally {
                  setSavingCat(false);
                }
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Nova categoria (Ex.: Educação)..."
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <button
                type="submit"
                disabled={savingCat}
                className="px-4 py-2 rounded-xl bg-[#0f2544] text-white text-xs font-semibold cursor-pointer"
              >
                Adicionar
              </button>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
              {savingsCategories.map((c) => (
                <div key={c.id} className="py-2 flex items-center justify-between text-sm">
                  <span>{c.name}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteSavingsCategory(c.id);
                      onToast('Categoria removida.');
                    }}
                    className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal Adicionar / Retirar da Reserva (com transferência entre carteiras e taxas — Parte 4.3 e 4.5) */}
      {allocModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full max-h-[92dvh] flex flex-col shadow-xl">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-bold text-base">
                {allocModal.editingAllocation
                  ? 'Editar operação'
                  : allocModal.mode === 'deposit'
                  ? 'Adicionar dinheiro à poupança'
                  : 'Retirar da reserva'}{' '}
                — {allocModal.goal.name}
              </h3>
              <button
                type="button"
                onClick={() => setAllocModal(null)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAlloc} className="p-5 space-y-3.5 overflow-y-auto">
              <p className="text-xs text-slate-500">
                {allocModal.mode === 'deposit'
                  ? 'Se origem e destino forem a mesma carteira, associa o valor já existente sem transferência fictícia; se forem diferentes, transfere com o módulo geral de taxas.'
                  : 'Escolha a carteira onde o dinheiro está guardado e a carteira de destino. Se forem diferentes, efectua transferência real.'}
              </p>

              {allocError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300"
                >
                  {allocError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {allocModal.mode === 'deposit'
                    ? 'Carteira de origem *'
                    : 'Carteira onde está guardado *'}
                </label>
                <select
                  value={allocAccountId}
                  onChange={(e) => setAllocAccountId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {accounts.map((a) => {
                    const goalBalOnAcc =
                      savingsGoalAccounts.find(
                        (sa) => sa.goal_id === allocModal.goal.id && sa.account_id === a.id
                      )?.reserved_amount ?? 0;
                    return (
                      <option key={a.id} value={a.id}>
                        {a.name}{' '}
                        {allocModal.mode === 'deposit'
                          ? `(Disp.: ${formatMT(a.available_balance)})`
                          : `(Reservado aqui: ${formatMT(goalBalOnAcc)})`}
                      </option>
                    );
                  })}
                </select>
              </div>

              {!allocModal.editingAllocation && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {allocModal.mode === 'deposit'
                      ? 'Carteira de destino da reserva *'
                      : 'Carteira de destino do levantamento *'}
                  </label>
                  <select
                    value={allocDestAccountId}
                    onChange={(e) => setAllocDestAccountId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                        {a.id === allocAccountId ? ' (Mesma carteira)' : ''} — Real: {formatMT(a.real_balance)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Valor (MT) *
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={allocAmountRaw}
                  onChange={(e) => setAllocAmountRaw(e.target.value)}
                  placeholder="0,00"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-bold tabular-nums"
                />
              </div>

              {/* Taxa de transferência unificada quando origem != destino */}
              {isAllocCrossWallet && (
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2.5 text-xs">
                  <label className="flex items-center justify-between cursor-pointer font-semibold">
                    <span>Aplicar taxa de transferência?</span>
                    <input
                      type="checkbox"
                      checked={allocFeeEnabled}
                      onChange={(e) => setAllocFeeEnabled(e.target.checked)}
                      className="w-4 h-4 accent-[#0f2544]"
                    />
                  </label>
                  {allocFeeEnabled && (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setAllocFeeInputMode('auto')}
                          className={`py-1.5 rounded-lg font-semibold border cursor-pointer ${
                            allocFeeInputMode === 'auto'
                              ? 'bg-[#0f2544] text-white border-[#0f2544]'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          Taxa automática ({formatMT(allocAutoFeeMatch.calculatedFee)})
                        </button>
                        <button
                          type="button"
                          onClick={() => setAllocFeeInputMode('manual')}
                          className={`py-1.5 rounded-lg font-semibold border cursor-pointer ${
                            allocFeeInputMode === 'manual'
                              ? 'bg-[#0f2544] text-white border-[#0f2544]'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          Taxa manual
                        </button>
                      </div>
                      {allocFeeInputMode === 'manual' && (
                        <input
                          type="text"
                          inputMode="decimal"
                          value={allocManualFeeRaw}
                          onChange={(e) => setAllocManualFeeRaw(e.target.value)}
                          placeholder="Taxa (MT)"
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                        />
                      )}
                      <div className="flex gap-3">
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="allocFeeMode"
                            checked={allocFeeMode === 'additional'}
                            onChange={() => setAllocFeeMode('additional')}
                          />
                          Adicional
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="allocFeeMode"
                            checked={allocFeeMode === 'deducted'}
                            onChange={() => setAllocFeeMode('deducted')}
                          />
                          Descontada do valor
                        </label>
                      </div>
                      {allocModal.mode === 'withdrawal' && allocFeeMode === 'additional' && allocEffectiveFee > 0 && (
                        <div className="space-y-1 pt-1 border-t border-slate-200 dark:border-slate-800">
                          <span className="text-[11px] text-slate-500 block">Cobertura da taxa:</span>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="radio"
                              name="allocFeeSrc"
                              checked={allocFeeSource === 'available'}
                              onChange={() => setAllocFeeSource('available')}
                            />
                            Saldo livre da origem
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="radio"
                              name="allocFeeSrc"
                              checked={allocFeeSource === 'savings'}
                              onChange={() => setAllocFeeSource('savings')}
                            />
                            Deduzir da reserva deste objectivo
                          </label>
                        </div>
                      )}
                    </>
                  )}
                  {allocAmount > 0 && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                      <div className="flex justify-between">
                        <span>Descontado de {allocOriginAcc?.name}</span>
                        <strong className="text-red-600 tabular-nums">-{formatMT(allocTotalDebited)}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Recebido em {allocDestAcc?.name}</span>
                        <strong className="text-emerald-700 tabular-nums">+{formatMT(allocNetReceived)}</strong>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {depositExceedsAvailable && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    O valor excede o saldo disponível de {allocOriginAcc?.name} (
                    {formatMT(allocOriginAcc?.available_balance)}). Não é possível reservar dinheiro já utilizado ou reservado.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="date"
                  required
                  value={allocDate}
                  onChange={(e) => setAllocDate(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
                <input
                  type="text"
                  value={allocNotes}
                  onChange={(e) => setAllocNotes(e.target.value)}
                  placeholder="Descrição opcional..."
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAllocModal(null)}
                  className="px-4 py-2 rounded-xl text-sm text-slate-600 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingAlloc}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
                >
                  {savingAlloc ? 'A processar...' : 'Confirmar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Detalhes, Distribuição por Carteira e Histórico Auditável */}
      {detailGoal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-2xl w-full max-h-[92dvh] flex flex-col shadow-2xl">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base">
                  {detailGoal.name} — Distribuição e Histórico
                </h3>
                <p className="text-xs text-slate-500">
                  Poupado: {formatMT(detailGoal.accumulated_amount)} • Meta:{' '}
                  {formatMT(detailGoal.target_amount)} • Falta:{' '}
                  {formatMT(detailGoal.remaining_amount)}
                  {detailGoal.planned_monthly_contribution > 0
                    ? ` • Plano mensal: ${formatMT(detailGoal.planned_monthly_contribution)} (Realizado: ${formatMT(detailGoal.current_month_contributed)})`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailGoalId(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Tabela de distribuição exacta por carteira */}
              <div>
                <h4 className="font-bold text-xs uppercase tracking-wide text-slate-500 mb-2">
                  Distribuição por carteira real
                </h4>
                {detailWalletBreakdown.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Nenhuma reserva alocada a carteiras neste momento.
                  </p>
                ) : (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                        <tr>
                          <th className="text-left px-3.5 py-2 font-semibold">Carteira</th>
                          <th className="text-right px-3.5 py-2 font-semibold">Valor reservado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {detailWalletBreakdown.map((row) => (
                          <tr key={row.account_id}>
                            <td className="px-3.5 py-2 font-medium">{row.account_name}</td>
                            <td className="px-3.5 py-2 text-right font-bold tabular-nums">
                              {formatMT(row.reserved_amount)}
                            </td>
                          </tr>
                        ))}
                        <tr className="bg-slate-50/70 dark:bg-slate-950/60 font-bold">
                          <td className="px-3.5 py-2">Total acumulado</td>
                          <td className="px-3.5 py-2 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatMT(detailGoal.accumulated_amount)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Filtros e histórico do objectivo */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <h4 className="font-bold text-xs uppercase tracking-wide text-slate-500">
                    Histórico de movimentos ({detailHistory.length})
                  </h4>
                  <div className="flex gap-2">
                    <select
                      value={histTypeFilter}
                      onChange={(e) => setHistTypeFilter(e.target.value)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    >
                      <option value="all">Todos os tipos</option>
                      <option value="deposit">Contribuições</option>
                      <option value="withdrawal">Levantamentos</option>
                      <option value="transfer_in">Reservas recebidas</option>
                      <option value="transfer_out">Reservas transferidas</option>
                    </select>
                    <select
                      value={histAccFilter}
                      onChange={(e) => setHistAccFilter(e.target.value)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    >
                      <option value="all">Todas as carteiras</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {detailHistory.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">
                    Sem movimentos registados neste objectivo.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                    {detailHistory.map((item) => {
                      const isPositive =
                        item.allocation_type === 'deposit' ||
                        item.allocation_type === 'transfer_in';
                      const isTransferMove =
                        item.allocation_type === 'transfer_in' ||
                        item.allocation_type === 'transfer_out' ||
                        Boolean(item.transfer_id);

                      return (
                        <div
                          key={item.id}
                          className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            {isTransferMove ? (
                              <ArrowLeftRight className="w-4 h-4 text-[#0f2544] dark:text-sky-400 shrink-0 mt-0.5" />
                            ) : isPositive ? (
                              <ArrowDownCircle className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                            ) : (
                              <ArrowUpCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            )}
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-white">
                                {item.allocation_type === 'deposit'
                                  ? 'Contribuição'
                                  : item.allocation_type === 'withdrawal'
                                  ? 'Levantamento'
                                  : item.allocation_type === 'transfer_in'
                                  ? 'Reserva recebida via transferência'
                                  : 'Reserva enviada via transferência'}{' '}
                                • {accMap.get(item.account_id)?.name ?? 'Carteira'}
                              </p>
                              <p className="text-slate-500">
                                {formatDateMZ(item.allocation_date)}
                                {item.notes ? ` • ${item.notes}` : ''} • Acumulado após:{' '}
                                <strong className="tabular-nums">
                                  {formatMT(item.balanceAfter)}
                                </strong>
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                            <span
                              className={`font-bold tabular-nums ${
                                isPositive ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-600'
                              }`}
                            >
                              {isPositive ? '+' : '-'}
                              {formatMT(item.amount)}
                            </span>
                            {!isTransferMove && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    openAllocModal(
                                      detailGoal,
                                      item.allocation_type === 'deposit' ? 'deposit' : 'withdrawal',
                                      item
                                    )
                                  }
                                  title="Editar operação"
                                  className="p-1 text-slate-400 hover:text-[#0f2544] cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteAlloc(item.id)}
                                  title="Anular operação"
                                  className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
