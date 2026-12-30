import React, { useMemo, useState } from 'react';
import {
  Plus,
  Banknote,
  Smartphone,
  Landmark,
  SlidersHorizontal,
  Edit3,
  X,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  HeartHandshake,
  ShieldCheck,
  PiggyBank,
  Trash2,
  AlertTriangle,
  HandCoins,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { TithePaymentModal } from '../components/tithe/TithePaymentModal';
import { formatDateMZ, formatMT, parseAmountInput, sumExact } from '../lib/money';
import {
  ACCOUNT_TYPE_LABELS,
  RESERVE_PURPOSE_LABELS,
  type AccountBalance,
  type AccountType,
  type QuickActionType,
  type ReservePurpose,
  type TransferPurpose,
} from '../types/finance';

interface WalletsPageProps {
  onOpenInitialBalances: () => void;
  onOpenQuickAction: (
    type?: QuickActionType,
    opts?:
      | string
      | {
          accountId?: string;
          toAccountId?: string;
          transferPurpose?: TransferPurpose;
          amount?: number;
        }
  ) => void;
  onToast: (msg: string) => void;
}

const ACCOUNT_COLORS = [
  '#0f2544',
  '#1d4ed8',
  '#0369a1',
  '#0f766e',
  '#15803d',
  '#dc2626',
  '#ea580c',
  '#475569',
];

function AccountTypeIcon({ type, className }: { type: AccountType; className?: string }) {
  if (type === 'cash') return <Banknote className={className} />;
  if (type === 'mobile_wallet') return <Smartphone className={className} />;
  return <Landmark className={className} />;
}

export const WalletsPage: React.FC<WalletsPageProps> = ({
  onOpenInitialBalances,
  onOpenQuickAction,
  onToast,
}) => {
  const {
    accounts,
    allAccounts,
    allCategories,
    transactions,
    transfers,
    savingsGoals,
    savingsGoalAccounts,
    otherReserveBalances,
    settings,
    createAccount,
    updateAccount,
    deleteAccount,
    updateSettings,
  } = useFinance();

  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [detailHistoryTab, setDetailHistoryTab] = useState<'all' | 'transfers' | 'fees'>('all');
  const [showModal, setShowModal] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AccountBalance | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AccountBalance | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [titheModalAccount, setTitheModalAccount] = useState<AccountBalance | null>(null);

  // Campos formulário criar/editar conta
  const [name, setName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('bank');
  const [initialBalanceRaw, setInitialBalanceRaw] = useState('0');
  const [color, setColor] = useState('#1d4ed8');
  const [isReserveWallet, setIsReserveWallet] = useState(false);
  const [reservePurpose, setReservePurpose] = useState<ReservePurpose>('none');
  const [setAsDefaultReserve, setSetAsDefaultReserve] = useState(false);
  const [setAsDefaultTithe, setSetAsDefaultTithe] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) ?? null,
    [accounts, selectedAccountId]
  );

  const totalReal = sumExact(accounts.map((a) => a.real_balance));
  const totalTithe = sumExact(accounts.map((a) => a.tithe_reserved));
  const totalSavings = sumExact(accounts.map((a) => a.savings_reserved));
  const totalOther = sumExact(accounts.map((a) => a.other_reserved));
  const totalAvailable = sumExact(accounts.map((a) => a.available_balance));
  const reserveWallets = useMemo(() => accounts.filter((a) => a.is_reserve_wallet), [accounts]);

  const grouped = useMemo(() => {
    const groups: Array<{ key: string; title: string; items: AccountBalance[] }> = [
      { key: 'reserves', title: 'Carteiras de reservas', items: [] },
      { key: 'cash', title: 'Dinheiro físico', items: [] },
      { key: 'mobile_wallet', title: 'Carteiras móveis', items: [] },
      { key: 'bank', title: 'Contas bancárias', items: [] },
      { key: 'other', title: 'Outras contas', items: [] },
    ];
    for (const acc of accounts) {
      if (acc.is_reserve_wallet) {
        groups[0].items.push(acc);
      } else {
        const g = groups.find((x) => x.key === acc.account_type) ?? groups[4];
        g.items.push(acc);
      }
    }
    return groups.filter((g) => g.items.length > 0);
  }, [accounts]);

  const catMap = useMemo(() => new Map(allCategories.map((c) => [c.id, c.name])), [allCategories]);
  const accMap = useMemo(
    () =>
      new Map(
        allAccounts.map((a) => [a.id, a.deleted_at ? `${a.name} (Eliminada)` : a.name])
      ),
    [allAccounts]
  );
  const goalMap = useMemo(() => new Map(savingsGoals.map((g) => [g.id, g.name])), [savingsGoals]);

  // Alocações detalhadas por objectivo e outra reserva na conta seleccionada
  const selectedGoalAllocations = useMemo(() => {
    if (!selectedAccount) return [];
    return savingsGoalAccounts
      .filter((sa) => sa.account_id === selectedAccount.id && sa.reserved_amount > 0)
      .map((sa) => ({
        goalId: sa.goal_id,
        goalName: goalMap.get(sa.goal_id) ?? 'Objectivo de poupança',
        amount: sa.reserved_amount,
      }));
  }, [selectedAccount, savingsGoalAccounts, goalMap]);

  const selectedOtherReserves = useMemo(() => {
    if (!selectedAccount) return [];
    return otherReserveBalances.filter((o) => o.account_id === selectedAccount.id && o.reserved_amount > 0);
  }, [selectedAccount, otherReserveBalances]);

  // Histórico combinado da conta seleccionada
  const selectedHistory = useMemo(() => {
    if (!selectedAccount) return [];
    const items: Array<{
      id: string;
      date: string;
      kind:
        | 'income'
        | 'expense'
        | 'tithe_payment'
        | 'loan_disbursement'
        | 'loan_repayment'
        | 'transfer_in'
        | 'transfer_out';
      isTransfer: boolean;
      isFee: boolean;
      title: string;
      subtitle: string;
      signedAmount: number;
    }> = [];

    for (const tx of transactions) {
      if (tx.account_id !== selectedAccount.id) continue;
      const isPositive = tx.type === 'income' || tx.type === 'loan_repayment';
      items.push({
        id: `tx-${tx.id}`,
        date: tx.transaction_date,
        kind: tx.type,
        isTransfer: false,
        isFee: tx.is_transfer_fee,
        title:
          tx.description ||
          (tx.type === 'income'
            ? 'Entrada'
            : tx.type === 'loan_disbursement'
            ? 'Empréstimo concedido'
            : tx.type === 'loan_repayment'
            ? 'Devolução de empréstimo'
            : 'Despesa'),
        subtitle:
          tx.type === 'tithe_payment'
            ? 'Pagamento de Dízimo'
            : tx.type === 'loan_disbursement'
            ? 'Empréstimo concedido'
            : tx.type === 'loan_repayment'
            ? 'Devolução de empréstimo'
            : tx.is_transfer_fee
            ? 'Taxa financeira'
            : (tx.category_id && catMap.get(tx.category_id)) || 'Geral',
        signedAmount: isPositive ? tx.amount : -tx.amount,
      });
    }

    for (const tr of transfers) {
      const purposeTag =
        tr.transfer_purpose === 'savings'
          ? ` • Poupança: ${goalMap.get(tr.savings_goal_id ?? '') ?? 'Objectivo'}`
          : tr.transfer_purpose === 'tithe'
          ? ' • Reserva de Dízimo'
          : tr.transfer_purpose === 'other_reserve'
          ? ` • ${tr.other_reserve_name || 'Outra reserva'}`
          : '';
      if (tr.from_account_id === selectedAccount.id) {
        items.push({
          id: `tr-out-${tr.id}`,
          date: tr.transfer_date,
          kind: 'transfer_out',
          isTransfer: true,
          isFee: false,
          title: `Transferência para ${accMap.get(tr.to_account_id) ?? 'Outra conta'}`,
          subtitle: `${tr.description || 'Transferência enviada'}${purposeTag}${
            tr.fee_amount > 0 ? ` • Taxa: ${formatMT(tr.fee_amount)}` : ''
          }`,
          signedAmount: -tr.net_received,
        });
      }
      if (tr.to_account_id === selectedAccount.id) {
        items.push({
          id: `tr-in-${tr.id}`,
          date: tr.transfer_date,
          kind: 'transfer_in',
          isTransfer: true,
          isFee: false,
          title: `Transferência de ${accMap.get(tr.from_account_id) ?? 'Outra conta'}`,
          subtitle: `${tr.description || 'Transferência recebida'}${purposeTag}`,
          signedAmount: tr.net_received,
        });
      }
    }

    return items
      .filter((i) => {
        if (detailHistoryTab === 'transfers') return i.isTransfer;
        if (detailHistoryTab === 'fees') return i.isFee;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [selectedAccount, transactions, transfers, catMap, accMap, goalMap, detailHistoryTab]);

  const openCreateModal = (reserveDefault = false) => {
    setEditingAccount(null);
    setName(reserveDefault ? 'Reserva Financeira' : '');
    setAccountType(reserveDefault ? 'other' : 'bank');
    setInitialBalanceRaw('0');
    setColor(reserveDefault ? '#0f766e' : '#1d4ed8');
    setIsReserveWallet(reserveDefault);
    setReservePurpose(reserveDefault ? 'general' : 'none');
    setSetAsDefaultReserve(reserveDefault);
    setSetAsDefaultTithe(false);
    setFormError(null);
    setShowModal(true);
  };

  const openEditModal = (acc: AccountBalance) => {
    setEditingAccount(acc);
    setName(acc.name);
    setAccountType(acc.account_type);
    setInitialBalanceRaw(String(acc.initial_balance));
    setColor(acc.color);
    setIsReserveWallet(acc.is_reserve_wallet);
    setReservePurpose(acc.reserve_purpose || 'none');
    setSetAsDefaultReserve(settings?.default_savings_reserve_account_id === acc.id);
    setSetAsDefaultTithe(settings?.default_tithe_reserve_account_id === acc.id);
    setFormError(null);
    setShowModal(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Indique o nome da conta ou carteira.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const initialBalance = parseAmountInput(initialBalanceRaw);
      const effectivePurpose: ReservePurpose = isReserveWallet
        ? reservePurpose === 'none'
          ? 'general'
          : reservePurpose
        : 'none';

      let targetAccId = editingAccount?.id;
      if (editingAccount) {
        await updateAccount(editingAccount.id, {
          name: name.trim(),
          account_type: accountType,
          initial_balance: initialBalance,
          color,
          is_reserve_wallet: isReserveWallet,
          reserve_purpose: effectivePurpose,
        });
        onToast(`Conta "${name.trim()}" actualizada com sucesso.`);
      } else {
        targetAccId = await createAccount({
          name: name.trim(),
          account_type: accountType,
          initial_balance: initialBalance,
          color,
          is_reserve_wallet: isReserveWallet,
          reserve_purpose: effectivePurpose,
        });
        onToast(`Conta "${name.trim()}" criada com sucesso.`);
      }

      if (targetAccId) {
        const settingsPatch: Record<string, string | null> = {};
        if (setAsDefaultReserve) {
          settingsPatch.default_savings_reserve_account_id = targetAccId;
        } else if (editingAccount && settings?.default_savings_reserve_account_id === targetAccId) {
          settingsPatch.default_savings_reserve_account_id = null;
        }
        if (setAsDefaultTithe) {
          settingsPatch.default_tithe_reserve_account_id = targetAccId;
        } else if (editingAccount && settings?.default_tithe_reserve_account_id === targetAccId) {
          settingsPatch.default_tithe_reserve_account_id = null;
        }
        if (Object.keys(settingsPatch).length > 0) {
          await updateSettings(settingsPatch);
        }
      }

      setShowModal(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao guardar conta.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Resumo consolidado */}
      <div className="bg-[#0f2544] text-white rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wide text-slate-300 font-semibold">
              Património em contas e carteiras (MT)
            </p>
            <p className="text-3xl font-bold tabular-nums mt-1">{formatMT(totalReal)}</p>
            <p className="text-xs text-slate-300 mt-1">
              {reserveWallets.length > 0
                ? `${reserveWallets.length} carteira(s) dedicada(s) a reservas configurada(s)`
                : 'Pode designar ou criar carteiras específicas para reservas, poupanças e dízimo'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onOpenInitialBalances}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Saldos iniciais
            </button>
            <button
              id="btn-add-reserve-wallet"
              type="button"
              onClick={() => openCreateModal(true)}
              className="px-3.5 py-2 rounded-xl bg-teal-500/90 hover:bg-teal-500 text-slate-950 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              Nova carteira de reserva
            </button>
            <button
              id="btn-add-wallet"
              type="button"
              onClick={() => openCreateModal(false)}
              className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nova carteira
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5 pt-4 border-t border-white/15">
          <div>
            <span className="text-[11px] text-slate-300 block">Dízimo reservado</span>
            <span className="text-sm sm:text-base font-bold tabular-nums text-amber-300">
              {formatMT(totalTithe)}
            </span>
          </div>
          <div>
            <span className="text-[11px] text-slate-300 block">Poupanças reservadas</span>
            <span className="text-sm sm:text-base font-bold tabular-nums text-sky-300">
              {formatMT(totalSavings)}
            </span>
          </div>
          <div>
            <span className="text-[11px] text-slate-300 block">Outras reservas</span>
            <span className="text-sm sm:text-base font-bold tabular-nums text-teal-300">
              {formatMT(totalOther)}
            </span>
          </div>
          <div>
            <span className="text-[11px] text-slate-300 block">Saldo disponível livre</span>
            <span
              className={`text-sm sm:text-base font-bold tabular-nums ${
                totalAvailable < 0 ? 'text-red-300' : 'text-emerald-300'
              }`}
            >
              {formatMT(totalAvailable)}
            </span>
          </div>
        </div>
      </div>

      {/* Lista de carteiras agrupadas */}
      {grouped.map((group) => (
        <section key={group.key} className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {group.title}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {group.items.map((acc) => {
              const isDefaultReserve = settings?.default_savings_reserve_account_id === acc.id;
              const isDefaultTithe = settings?.default_tithe_reserve_account_id === acc.id;

              return (
                <div
                  key={acc.id}
                  onClick={() => setSelectedAccountId(acc.id)}
                  className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 transition cursor-pointer ${
                    selectedAccountId === acc.id
                      ? 'border-[#0f2544] ring-2 ring-[#0f2544]/20'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0"
                        style={{ backgroundColor: acc.color }}
                      >
                        {acc.is_reserve_wallet ? (
                          <ShieldCheck className="w-5 h-5" />
                        ) : (
                          <AccountTypeIcon type={acc.account_type} className="w-5 h-5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-base text-slate-900 dark:text-white leading-tight truncate">
                          {acc.name}
                        </h3>
                        <span className="text-xs text-slate-500 block truncate">
                          {acc.is_reserve_wallet
                            ? RESERVE_PURPOSE_LABELS[acc.reserve_purpose]
                            : ACCOUNT_TYPE_LABELS[acc.account_type]}
                        </span>
                      </div>
                    </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditModal(acc);
                      }}
                      title="Editar conta"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteError(null);
                        setDeleteTarget(acc);
                      }}
                      title="Eliminar carteira"
                      aria-label={`Eliminar ${acc.name}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  </div>

                  {(isDefaultReserve || isDefaultTithe || acc.is_reserve_wallet) && (
                    <div className="flex flex-wrap gap-1.5 mb-3">
                      {acc.is_reserve_wallet && (
                        <span className="px-2 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 text-[10px] font-semibold">
                          Carteira de reserva
                        </span>
                      )}
                      {isDefaultReserve && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                          Destino padrão de reservas
                        </span>
                      )}
                      {isDefaultTithe && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                          Carteira padrão de dízimo
                        </span>
                      )}
                    </div>
                  )}

                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between items-baseline">
                      <span className="text-slate-500">
                        {acc.is_reserve_wallet ? 'Não alocado (livre)' : 'Saldo disponível'}
                      </span>
                      <span
                        className={`text-lg font-bold tabular-nums ${
                          acc.available_balance < 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {formatMT(acc.available_balance)}
                      </span>
                    </div>
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2">
                      <div>
                        <span className="text-[11px] text-slate-400 block">Saldo real</span>
                        <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                          {formatMT(acc.real_balance)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">Dízimo</span>
                        <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                          {formatMT(acc.tithe_reserved)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">Poupança / Outras</span>
                        <span className="font-semibold tabular-nums text-sky-700 dark:text-sky-400">
                          {formatMT(sumExact([acc.savings_reserved, acc.other_reserved]))}
                        </span>
                      </div>
                    </div>
                    {acc.tithe_reserved > 0 && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                          Dízimo pendente: {formatMT(acc.tithe_reserved)}
                        </span>
                        <button
                          type="button"
                          data-testid={`pay-tithe-card-${acc.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setTitheModalAccount(acc);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0 transition"
                        >
                          <HandCoins className="w-3.5 h-3.5" />
                          Pagar dízimo
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {/* Painel de detalhes da conta seleccionada (Secção 6.2) */}
      {selectedAccount && (
        <section
          id="wallet-details-panel"
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h3 className="font-bold text-lg text-slate-900 dark:text-white">
                Detalhes e extracto — {selectedAccount.name}
              </h3>
              <p className="text-xs text-slate-500">
                Saldo disponível = Saldo real − Dízimo − Poupanças − Outras reservas (sem dupla dedução)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedAccount.tithe_reserved > 0 && (
                <button
                  id="wallet-details-pay-tithe"
                  type="button"
                  onClick={() => setTitheModalAccount(selectedAccount)}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <HandCoins className="w-3.5 h-3.5" />
                  Pagar dízimo ({formatMT(selectedAccount.tithe_reserved)})
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  onOpenQuickAction('transfer', {
                    toAccountId: selectedAccount.id,
                    transferPurpose:
                      selectedAccount.reserve_purpose === 'tithe'
                        ? 'tithe'
                        : selectedAccount.is_reserve_wallet
                        ? 'savings'
                        : 'normal',
                  })
                }
                className="px-3 py-1.5 rounded-lg bg-[#0f2544] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <PiggyBank className="w-3.5 h-3.5" />
                Transferir / Reservar para aqui
              </button>
              <button
                type="button"
                onClick={() => onOpenQuickAction('income', selectedAccount.id)}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
              >
                + Entrada
              </button>
              <button
                type="button"
                onClick={() => onOpenQuickAction('expense', selectedAccount.id)}
                className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
              >
                + Despesa
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteTarget(selectedAccount);
                }}
                className="px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Eliminar
              </button>
              <button
                type="button"
                onClick={() => setSelectedAccountId(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Decomposição de Reservas na Carteira (Secção 6.2) */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60">
              <span className="text-slate-500 block">Saldo real</span>
              <span className="font-bold tabular-nums text-sm">{formatMT(selectedAccount.real_balance)}</span>
            </div>
            <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30">
              <span className="text-slate-500 block">Alocado a poupanças</span>
              <span className="font-bold tabular-nums text-sm text-sky-700 dark:text-sky-400">
                {formatMT(selectedAccount.savings_reserved)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30">
              <span className="text-slate-500 block">Alocado a dízimo</span>
              <span className="font-bold tabular-nums text-sm text-amber-700 dark:text-amber-400">
                {formatMT(selectedAccount.tithe_reserved)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-teal-50/70 dark:bg-teal-950/30">
              <span className="text-slate-500 block">Outras reservas</span>
              <span className="font-bold tabular-nums text-sm text-teal-700 dark:text-teal-400">
                {formatMT(selectedAccount.other_reserved)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30">
              <span className="text-slate-500 block">Valor não alocado</span>
              <span className="font-bold tabular-nums text-sm text-emerald-700 dark:text-emerald-400">
                {formatMT(selectedAccount.available_balance)}
              </span>
            </div>
          </div>

          {/* Distribuição detalhada se guardar vários objectivos ou outras reservas */}
          {(selectedGoalAllocations.length > 0 || selectedOtherReserves.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {selectedGoalAllocations.length > 0 && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 space-y-2">
                  <h4 className="font-bold text-xs uppercase tracking-wide text-slate-500">
                    Objectivos de poupança guardados nesta carteira
                  </h4>
                  <div className="space-y-1.5 text-xs">
                    {selectedGoalAllocations.map((g) => (
                      <div key={g.goalId} className="flex justify-between">
                        <span className="font-medium text-slate-800 dark:text-slate-200">{g.goalName}</span>
                        <span className="font-bold tabular-nums text-sky-700 dark:text-sky-400">
                          {formatMT(g.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedOtherReserves.length > 0 && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 space-y-2">
                  <h4 className="font-bold text-xs uppercase tracking-wide text-slate-500">
                    Outras reservas nesta carteira
                  </h4>
                  <div className="space-y-1.5 text-xs">
                    {selectedOtherReserves.map((o) => (
                      <div key={o.reserve_name} className="flex justify-between">
                        <span className="font-medium text-slate-800 dark:text-slate-200">{o.reserve_name}</span>
                        <span className="font-bold tabular-nums text-teal-700 dark:text-teal-400">
                          {formatMT(o.reserved_amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Resumo contabilístico dos fluxos */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60">
              <span className="text-slate-500 block">Saldo inicial</span>
              <span className="font-bold tabular-nums text-sm">{formatMT(selectedAccount.initial_balance)}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60">
              <span className="text-slate-500 block">Entradas</span>
              <span className="font-bold tabular-nums text-sm text-emerald-700 dark:text-emerald-400">
                +{formatMT(selectedAccount.total_income)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60">
              <span className="text-slate-500 block">Transf. recebidas</span>
              <span className="font-bold tabular-nums text-sm text-emerald-700 dark:text-emerald-400">
                +{formatMT(selectedAccount.total_transfers_in)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60">
              <span className="text-slate-500 block">Despesas (Taxas: {formatMT(selectedAccount.total_transfer_fees)})</span>
              <span className="font-bold tabular-nums text-sm text-red-600 dark:text-red-400">
                -{formatMT(selectedAccount.total_expenses)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60">
              <span className="text-slate-500 block">Transf. enviadas</span>
              <span className="font-bold tabular-nums text-sm text-red-600 dark:text-red-400">
                -{formatMT(selectedAccount.total_transfers_out)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60">
              <span className="text-slate-500 block">Dízimos pagos</span>
              <span className="font-bold tabular-nums text-sm text-amber-700 dark:text-amber-400">
                -{formatMT(selectedAccount.total_tithe_paid_out)}
              </span>
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h4 className="font-semibold text-sm text-slate-800 dark:text-slate-200">
                Histórico desta carteira ({selectedHistory.length})
              </h4>
              <div className="flex gap-1.5 text-xs">
                {(
                  [
                    { id: 'all', label: 'Tudo' },
                    { id: 'transfers', label: 'Transferências' },
                    { id: 'fees', label: 'Taxas' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDetailHistoryTab(t.id)}
                    className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                      detailHistoryTab === t.id
                        ? 'bg-[#0f2544] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            {selectedHistory.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Ainda não existem movimentações nesta selecção.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                {selectedHistory.map((item) => (
                  <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                        {item.kind === 'income' && <ArrowDownLeft className="w-4 h-4 text-emerald-600" />}
                        {item.kind === 'expense' && <ArrowUpRight className="w-4 h-4 text-red-600" />}
                        {item.kind === 'tithe_payment' && (
                          <HeartHandshake className="w-4 h-4 text-amber-600" />
                        )}
                        {item.kind === 'loan_disbursement' && (
                          <HandCoins className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        )}
                        {item.kind === 'loan_repayment' && (
                          <HandCoins className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                        )}
                        {(item.kind === 'transfer_in' || item.kind === 'transfer_out') && (
                          <ArrowLeftRight className="w-4 h-4 text-[#0f2544] dark:text-sky-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{item.title}</p>
                        <p className="text-xs text-slate-500 truncate">
                          {item.subtitle} • {formatDateMZ(item.date)}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-sm font-bold tabular-nums shrink-0 ${
                        item.signedAmount >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatMT(item.signedAmount, { showSign: true })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Modal Criar / Editar Conta ou Carteira de Reserva */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md max-h-[92dvh] flex flex-col shadow-xl">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-bold text-base">
                {editingAccount ? 'Editar conta ou carteira' : 'Nova carteira ou conta'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAccount} className="p-5 space-y-4 overflow-y-auto">
              {formError && (
                <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Nome da conta / carteira *
                </label>
                <input
                  id="wallet-name-input"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Reserva Financeira, Dízimo, Standard Bank..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Tipo de conta
                  </label>
                  <select
                    value={accountType}
                    onChange={(e) => setAccountType(e.target.value as AccountType)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="cash">Dinheiro físico</option>
                    <option value="mobile_wallet">Carteira móvel</option>
                    <option value="bank">Conta bancária</option>
                    <option value="other">Outra conta</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Saldo inicial (MT)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={initialBalanceRaw}
                    onChange={(e) => setInitialBalanceRaw(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
                  />
                </div>
              </div>

              {/* Configuração como Carteira de Reservas (Parte 1) */}
              <div className="p-3.5 rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/60 dark:bg-teal-950/30 space-y-2.5">
                <label className="flex items-center justify-between gap-2 cursor-pointer text-xs">
                  <div>
                    <span className="font-bold text-slate-900 dark:text-white block">
                      Carteira específica para reservas
                    </span>
                    <span className="text-slate-500">
                      Separar dinheiro reservado (poupanças, dízimo, fundo de emergência)
                    </span>
                  </div>
                  <input
                    id="wallet-is-reserve-toggle"
                    type="checkbox"
                    checked={isReserveWallet}
                    onChange={(e) => {
                      setIsReserveWallet(e.target.checked);
                      if (e.target.checked && reservePurpose === 'none') {
                        setReservePurpose('general');
                      }
                    }}
                    className="w-4.5 h-4.5 accent-teal-700 cursor-pointer"
                  />
                </label>

                {isReserveWallet && (
                  <div className="space-y-2 pt-1">
                    <select
                      value={reservePurpose === 'none' ? 'general' : reservePurpose}
                      onChange={(e) => setReservePurpose(e.target.value as ReservePurpose)}
                      className="w-full px-3 py-2 rounded-lg border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 text-xs"
                    >
                      <option value="general">Reserva financeira geral</option>
                      <option value="savings">Poupanças e objectivos</option>
                      <option value="tithe">Carteira de dízimo</option>
                      <option value="emergency">Fundo de emergência</option>
                    </select>

                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={setAsDefaultReserve}
                        onChange={(e) => setSetAsDefaultReserve(e.target.checked)}
                      />
                      Definir como carteira de destino padrão das reservas
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={setAsDefaultTithe}
                        onChange={(e) => setSetAsDefaultTithe(e.target.checked)}
                      />
                      Definir como carteira padrão de dízimo
                    </label>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                  Cor identificadora
                </label>
                <div className="flex gap-2 flex-wrap">
                  {ACCOUNT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      className={`w-7 h-7 rounded-full cursor-pointer transition ${
                        color === c ? 'ring-2 ring-offset-2 ring-[#0f2544]' : ''
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-xl text-sm text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  id="wallet-save-submit"
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-[#0f2544] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'A guardar...' : editingAccount ? 'Guardar alterações' : 'Criar carteira'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Eliminação Lógica de Carteira (Protecção de Saldo, Dízimo e Poupanças) */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            {(() => {
              const hasPositiveBalance = deleteTarget.real_balance > 0;
              const hasNegativeBalance = deleteTarget.real_balance < 0;
              const hasTithe = deleteTarget.tithe_reserved > 0;
              const hasSavings = deleteTarget.savings_reserved > 0;
              const hasOther = deleteTarget.other_reserved > 0;
              const hasAnyReserves = hasTithe || hasSavings || hasOther;
              const canDelete = !hasPositiveBalance && !hasNegativeBalance && !hasAnyReserves;

              return (
                <>
                  <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                          canDelete
                            ? 'bg-red-50 text-red-600 dark:bg-red-950/40'
                            : 'bg-amber-50 text-amber-600 dark:bg-amber-950/40'
                        }`}
                      >
                        {canDelete ? (
                          <Trash2 className="w-4 h-4" />
                        ) : (
                          <AlertTriangle className="w-4 h-4" />
                        )}
                      </div>
                      <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                        Eliminar carteira — {deleteTarget.name}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteTarget(null);
                        setDeleteError(null);
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-5 space-y-4 text-sm">
                    {hasPositiveBalance ? (
                      <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 space-y-2">
                        <p className="font-semibold">
                          Não é possível eliminar esta carteira porque ainda possui dinheiro. Transfira ou utilize o saldo antes de eliminar.
                        </p>
                        <p className="text-xs">
                          Saldo actual em <span className="font-bold">{deleteTarget.name}</span>:{' '}
                          <span className="font-bold tabular-nums">{formatMT(deleteTarget.real_balance)}</span>.
                        </p>
                      </div>
                    ) : hasNegativeBalance ? (
                      <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-900 dark:text-red-200 space-y-1.5">
                        <p className="font-semibold">
                          Não é possível eliminar esta carteira porque possui saldo negativo ({formatMT(deleteTarget.real_balance)}).
                        </p>
                        <p className="text-xs">
                          Transfira fundos para reconciliar o saldo de {deleteTarget.name} para 0,00 MT antes de eliminar.
                        </p>
                      </div>
                    ) : hasAnyReserves ? (
                      <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 space-y-2">
                        <p className="font-semibold">
                          Embora o saldo aparente seja 0,00 MT, esta carteira ainda possui reservas ou obrigações financeiras pendentes:
                        </p>
                        <ul className="text-xs space-y-1 list-disc list-inside">
                          {hasTithe && (
                            <li>Dízimo não entregue associado: {formatMT(deleteTarget.tithe_reserved)}</li>
                          )}
                          {hasSavings && (
                            <li>Poupanças reservadas: {formatMT(deleteTarget.savings_reserved)}</li>
                          )}
                          {hasOther && (
                            <li>Outras reservas financeiras: {formatMT(deleteTarget.other_reserved)}</li>
                          )}
                        </ul>
                        <p className="text-xs">
                          Transfira ou reatribua essas reservas antes de eliminar a carteira.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <p className="text-slate-700 dark:text-slate-300">
                          Tem a certeza de que pretende eliminar a carteira{' '}
                          <span className="font-bold text-slate-900 dark:text-white">
                            {deleteTarget.name}
                          </span>
                          ?
                        </p>
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 space-y-1">
                          <p>• Saldo actual confirmado: <strong className="text-slate-900 dark:text-white">{formatMT(0)}</strong></p>
                          <p>• Reservas e obrigações pendentes: <strong className="text-slate-900 dark:text-white">{formatMT(0)}</strong></p>
                          <p>• Todo o histórico de movimentações, transferências e relatórios antigos será preservado integralmente.</p>
                          <p>• A carteira deixará de aparecer para novas movimentações.</p>
                        </div>
                      </div>
                    )}

                    {deleteError && (
                      <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs">
                        {deleteError}
                      </div>
                    )}

                    <div className="flex flex-wrap justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteTarget(null);
                          setDeleteError(null);
                        }}
                        className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {canDelete ? 'Cancelar' : 'Fechar'}
                      </button>

                      {!canDelete && hasPositiveBalance && (
                        <button
                          type="button"
                          onClick={() => {
                            const accId = deleteTarget.id;
                            const amt = deleteTarget.real_balance;
                            setDeleteTarget(null);
                            onOpenQuickAction('transfer', {
                              accountId: accId,
                              amount: amt,
                            });
                          }}
                          className="px-4 py-2 rounded-xl bg-[#0f2544] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                          Transferir saldo
                        </button>
                      )}

                      {canDelete && (
                        <button
                          id="wallet-delete-confirm"
                          type="button"
                          disabled={deleting}
                          onClick={async () => {
                            setDeleting(true);
                            setDeleteError(null);
                            try {
                              const removedName = deleteTarget.name;
                              const removedId = deleteTarget.id;
                              await deleteAccount(removedId);
                              if (selectedAccountId === removedId) {
                                setSelectedAccountId(null);
                              }
                              setDeleteTarget(null);
                              onToast(`Carteira "${removedName}" eliminada. O histórico financeiro foi preservado.`);
                            } catch (err) {
                              setDeleteError(
                                err instanceof Error ? err.message : 'Não foi possível eliminar a carteira.'
                              );
                            } finally {
                              setDeleting(false);
                            }
                          }}
                          className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {deleting ? 'A eliminar...' : `Confirmar eliminação`}
                        </button>
                      )}
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      <TithePaymentModal
        open={Boolean(titheModalAccount)}
        targetAccount={titheModalAccount}
        onClose={() => setTitheModalAccount(null)}
        onSuccess={(msg) => onToast(msg)}
      />
    </div>
  );
};
