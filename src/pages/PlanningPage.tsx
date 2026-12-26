import React, { useMemo, useState } from 'react';
import {
  HeartHandshake,
  PiggyBank,
  PieChart as PieIcon,
  CalendarRange,
  Plus,
  Trash2,
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  AlertTriangle,
  Info,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import {
  formatDateMZ,
  formatMT,
  MONTHS_PT,
  multiplyRateExact,
  parseAmountInput,
  subtractExact,
  sumExact,
  todayISO,
} from '../lib/money';

interface PlanningPageProps {
  onToast: (msg: string) => void;
}

type PlanTab = 'tithe' | 'savings' | 'budgets' | 'monthly_plan';

export const PlanningPage: React.FC<PlanningPageProps> = ({ onToast }) => {
  const {
    accounts,
    categories,
    transactions,
    titheSummary,
    titheReservations,
    tithePayments,
    savingsGoals,
    savingsAllocations,
    monthlyBudgets,
    budgetCategories,
    financialPlans,
    createTithePayment,
    deleteTithePayment,
    createSavingsGoal,
    deleteSavingsGoal,
    recordSavingsAllocation,
    saveBudgetCategoryLimit,
    deleteBudgetCategory,
    saveFinancialPlan,
  } = useFinance();

  const [tab, setTab] = useState<PlanTab>('tithe');
  const now = new Date();
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth() + 1);

  const accMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  // ====== 1. DÍZIMO ======
  const [tithePayAccount, setTithePayAccount] = useState(() => accounts.find((a) => a.tithe_reserved > 0)?.id ?? accounts[0]?.id ?? '');
  const [titheReserveAccount, setTitheReserveAccount] = useState('');
  const [titheAmountRaw, setTitheAmountRaw] = useState('');
  const [tithePayDate, setTithePayDate] = useState(todayISO());
  const [titheNotes, setTitheNotes] = useState('');
  const [payingTithe, setPayingTithe] = useState(false);

  const titheEligibleIncomes = useMemo(
    () => transactions.filter((t) => t.type === 'income' && t.apply_tithe),
    [transactions]
  );

  const handlePayTithe = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseAmountInput(titheAmountRaw);
    if (amount <= 0) {
      onToast('Introduza um valor válido para o pagamento do dízimo.');
      return;
    }
    const targetAcc = tithePayAccount || accounts[0]?.id;
    if (!targetAcc) return;

    setPayingTithe(true);
    try {
      await createTithePayment({
        account_id: targetAcc,
        reserve_account_id: titheReserveAccount || null,
        amount,
        payment_date: tithePayDate,
        notes: titheNotes,
      });
      setTitheAmountRaw('');
      setTitheNotes('');
      onToast(`Pagamento de dízimo de ${formatMT(amount)} registado com sucesso.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao registar pagamento de dízimo.');
    } finally {
      setPayingTithe(false);
    }
  };

  // ====== 2. POUPANÇAS & OBJECTIVOS ======
  const [showGoalModal, setShowGoalModal] = useState(false);
  const [goalName, setGoalName] = useState('');
  const [goalTargetRaw, setGoalTargetRaw] = useState('');
  const [goalDate, setGoalDate] = useState('');
  const [goalDesc, setGoalDesc] = useState('');
  const [savingGoal, setSavingGoal] = useState(false);

  const [allocModal, setAllocModal] = useState<{
    goalId: string;
    goalName: string;
    mode: 'deposit' | 'withdrawal';
  } | null>(null);
  const [allocAccountId, setAllocAccountId] = useState(() => accounts[0]?.id ?? '');
  const [allocAmountRaw, setAllocAmountRaw] = useState('');
  const [allocDate, setAllocDate] = useState(todayISO());
  const [allocNotes, setAllocNotes] = useState('');
  const [savingAlloc, setSavingAlloc] = useState(false);

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = parseAmountInput(goalTargetRaw);
    if (!goalName.trim() || target <= 0) return;
    setSavingGoal(true);
    try {
      await createSavingsGoal({
        name: goalName.trim(),
        target_amount: target,
        target_date: goalDate || null,
        description: goalDesc,
      });
      setGoalName('');
      setGoalTargetRaw('');
      setGoalDate('');
      setGoalDesc('');
      setShowGoalModal(false);
      onToast('Objectivo de poupança criado com sucesso.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao criar objectivo.');
    } finally {
      setSavingGoal(false);
    }
  };

  const handleRecordAlloc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocModal) return;
    const amt = parseAmountInput(allocAmountRaw);
    const accId = allocAccountId || accounts[0]?.id;
    if (amt <= 0 || !accId) return;
    setSavingAlloc(true);
    try {
      await recordSavingsAllocation({
        goal_id: allocModal.goalId,
        account_id: accId,
        allocation_type: allocModal.mode,
        amount: amt,
        allocation_date: allocDate,
        notes: allocNotes,
      });
      setAllocModal(null);
      setAllocAmountRaw('');
      setAllocNotes('');
      onToast(
        allocModal.mode === 'deposit'
          ? `Reservados ${formatMT(amt)} para "${allocModal.goalName}".`
          : `Retirados ${formatMT(amt)} da reserva "${allocModal.goalName}".`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro na operação de poupança.');
    } finally {
      setSavingAlloc(false);
    }
  };

  // ====== 3. ORÇAMENTOS MENSAIS ======
  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense' && !c.is_system),
    [categories]
  );
  const [budgetCatId, setBudgetCatId] = useState(() => expenseCategories[0]?.id ?? '');
  const [budgetLimitRaw, setBudgetLimitRaw] = useState('');
  const [savingBudget, setSavingBudget] = useState(false);

  const activeBudget = useMemo(
    () => monthlyBudgets.find((b) => b.year === selectedYear && b.month === selectedMonth) ?? null,
    [monthlyBudgets, selectedYear, selectedMonth]
  );

  const activeBudgetRows = useMemo(() => {
    if (!activeBudget) return [];
    const monthPrefix = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
    const monthExpenses = transactions.filter(
      (t) => t.type === 'expense' && t.transaction_date.startsWith(monthPrefix)
    );

    return budgetCategories
      .filter((bc) => bc.monthly_budget_id === activeBudget.id)
      .map((bc) => {
        const spent = sumExact(
          monthExpenses.filter((t) => t.category_id === bc.category_id).map((t) => t.amount)
        );
        const remaining = subtractExact(bc.limit_amount, spent);
        const pct = bc.limit_amount > 0 ? Math.round((spent / bc.limit_amount) * 1000) / 10 : 0;
        return {
          ...bc,
          categoryName: catMap.get(bc.category_id)?.name ?? 'Categoria',
          spent,
          remaining,
          pct,
        };
      });
  }, [activeBudget, budgetCategories, transactions, selectedYear, selectedMonth, catMap]);

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const limit = parseAmountInput(budgetLimitRaw);
    const cid = budgetCatId || expenseCategories[0]?.id;
    if (!cid || limit <= 0) return;
    setSavingBudget(true);
    try {
      await saveBudgetCategoryLimit({
        year: selectedYear,
        month: selectedMonth,
        category_id: cid,
        limit_amount: limit,
      });
      setBudgetLimitRaw('');
      onToast('Limite mensal de orçamento guardado.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao guardar orçamento.');
    } finally {
      setSavingBudget(false);
    }
  };

  // ====== 4. PLANEAMENTO FINANCEIRO MENSAL ======
  const currentPlan = useMemo(
    () => financialPlans.find((p) => p.year === selectedYear && p.month === selectedMonth) ?? null,
    [financialPlans, selectedYear, selectedMonth]
  );

  const [planIncomeRaw, setPlanIncomeRaw] = useState('');
  const [planTitheRaw, setPlanTitheRaw] = useState('');
  const [planSavingsRaw, setPlanSavingsRaw] = useState('');
  const [planExpensesRaw, setPlanExpensesRaw] = useState('');
  const [planNotes, setPlanNotes] = useState('');
  const [planInitializedKey, setPlanInitializedKey] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  const periodKey = `${selectedYear}-${selectedMonth}-${currentPlan?.updated_at ?? 'none'}`;
  if (planInitializedKey !== periodKey) {
    setPlanInitializedKey(periodKey);
    setPlanIncomeRaw(currentPlan ? String(currentPlan.expected_income) : '');
    setPlanTitheRaw(currentPlan ? String(currentPlan.planned_tithe) : '');
    setPlanSavingsRaw(currentPlan ? String(currentPlan.planned_savings) : '');
    setPlanExpensesRaw(currentPlan ? String(currentPlan.planned_expenses) : '');
    setPlanNotes(currentPlan?.notes ?? '');
  }

  const pIncome = parseAmountInput(planIncomeRaw);
  const pTithe = parseAmountInput(planTitheRaw);
  const pSavings = parseAmountInput(planSavingsRaw);
  const pExpenses = parseAmountInput(planExpensesRaw);
  const pRemaining = subtractExact(pIncome, sumExact([pTithe, pSavings, pExpenses]));

  // Valores REAIS do mês seleccionado para comparação Previsto vs Real
  const monthPrefix = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
  const realMonthIncome = useMemo(
    () =>
      sumExact(
        transactions
          .filter((t) => t.type === 'income' && t.transaction_date.startsWith(monthPrefix))
          .map((t) => t.amount)
      ),
    [transactions, monthPrefix]
  );
  const realMonthExpenses = useMemo(
    () =>
      sumExact(
        transactions
          .filter((t) => t.type === 'expense' && t.transaction_date.startsWith(monthPrefix))
          .map((t) => t.amount)
      ),
    [transactions, monthPrefix]
  );
  const realMonthSavings = useMemo(
    () =>
      sumExact(
        savingsAllocations
          .filter((a) => a.allocation_date.startsWith(monthPrefix))
          .map((a) => (a.allocation_type === 'deposit' ? a.amount : -a.amount))
      ),
    [savingsAllocations, monthPrefix]
  );
  const realMonthTithePaid = useMemo(
    () =>
      sumExact(
        tithePayments
          .filter((p) => p.payment_date.startsWith(monthPrefix))
          .map((p) => p.amount)
      ),
    [tithePayments, monthPrefix]
  );

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPlan(true);
    try {
      await saveFinancialPlan({
        year: selectedYear,
        month: selectedMonth,
        expected_income: pIncome,
        planned_tithe: pTithe,
        planned_savings: pSavings,
        planned_expenses: pExpenses,
        notes: planNotes,
      });
      onToast(`Planeamento de ${MONTHS_PT[selectedMonth - 1]} ${selectedYear} guardado.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao guardar planeamento.');
    } finally {
      setSavingPlan(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Navegação dos 4 módulos de Planeamento */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
          {(
            [
              { id: 'tithe', label: 'Dízimo', icon: HeartHandshake },
              { id: 'savings', label: 'Poupanças & Objectivos', icon: PiggyBank },
              { id: 'budgets', label: 'Orçamentos Mensais', icon: PieIcon },
              { id: 'monthly_plan', label: 'Planeamento Mensal', icon: CalendarRange },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                id={`tab-plan-${t.id}`}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                  tab === t.id
                    ? 'bg-[#0f2544] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        {(tab === 'budgets' || tab === 'monthly_plan') && (
          <div className="flex items-center gap-2">
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(Number(e.target.value))}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
            >
              {MONTHS_PT.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
            >
              {[2025, 2026, 2027, 2028].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* ================================================================
          MÓDULO 1: GESTÃO DO DÍZIMO (MÓDULO PRIORITÁRIO)
         ================================================================ */}
      {tab === 'tithe' && (
        <div className="space-y-6">
          {/* KPIs do Dízimo */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
              <span className="text-xs font-semibold text-slate-500">Total reservado (acumulado)</span>
              <p id="tithe-total-reserved" className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
                {formatMT(titheSummary.total_reserved)}
              </p>
              <span className="text-xs text-slate-400">10% sobre entradas com dízimo activo</span>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
              <span className="text-xs font-semibold text-slate-500">Total entregue</span>
              <p id="tithe-total-paid" className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                {formatMT(titheSummary.total_paid)}
              </p>
              <span className="text-xs text-slate-400">{tithePayments.length} pagamentos registados</span>
            </div>
            <div className="bg-amber-50 dark:bg-amber-950/30 rounded-2xl border border-amber-200 dark:border-amber-800 p-5">
              <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                Total pendente
              </span>
              <p id="tithe-total-pending" className="text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-300 mt-1">
                {formatMT(titheSummary.total_pending)}
              </p>
              <span className="text-xs text-amber-700/80 dark:text-amber-300/80">
                Reservado nas contas sem alterar o saldo real
              </span>
            </div>
          </div>

          {titheSummary.tithe_credit > 0 && (
            <div className="p-4 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 flex items-start gap-2.5 text-xs text-sky-900 dark:text-sky-200">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-600" />
              <span>
                <strong>Crédito de reconciliação de dízimo: {formatMT(titheSummary.tithe_credit)}</strong>. Os pagamentos de dízimo já efectuados superam as reservas activas actuais (ex.: após edição/eliminação de uma entrada) e foram integralmente preservados.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Acção específica para registar pagamento de dízimo */}
            <form
              onSubmit={handlePayTithe}
              className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 h-fit"
            >
              <div>
                <h2 className="font-bold text-base text-slate-900 dark:text-white">
                  Registar pagamento de dízimo
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pagamento parcial ou total. Saída real da conta seleccionada sem duplicar despesas nem gerar nova reserva.
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Valor a entregar (MT) *
                  </label>
                  {titheSummary.total_pending > 0 && (
                    <button
                      type="button"
                      onClick={() => setTitheAmountRaw(String(titheSummary.total_pending))}
                      className="text-xs font-semibold text-[#0f2544] dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      Pagar total ({formatMT(titheSummary.total_pending)})
                    </button>
                  )}
                </div>
                <input
                  id="tithe-pay-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  value={titheAmountRaw}
                  onChange={(e) => setTitheAmountRaw(e.target.value)}
                  placeholder="Ex.: 400,00"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-bold tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Conta usada para o pagamento *
                </label>
                <select
                  id="tithe-pay-account"
                  value={tithePayAccount}
                  onChange={(e) => setTithePayAccount(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} (Real: {formatMT(a.real_balance)} | Díz. res.: {formatMT(a.tithe_reserved)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Abater reserva de (opcional — por predefinição a mesma conta)
                </label>
                <select
                  value={titheReserveAccount}
                  onChange={(e) => setTitheReserveAccount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="">Automático (conta de pagamento / maior reserva)</option>
                  {accounts
                    .filter((a) => a.tithe_reserved > 0)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} — {formatMT(a.tithe_reserved)} reservados
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Data
                  </label>
                  <input
                    type="date"
                    required
                    value={tithePayDate}
                    onChange={(e) => setTithePayDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Observações
                  </label>
                  <input
                    type="text"
                    value={titheNotes}
                    onChange={(e) => setTitheNotes(e.target.value)}
                    placeholder="Ex.: Entrega mensal"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
              </div>

              <button
                id="tithe-pay-submit"
                type="submit"
                disabled={payingTithe}
                className="w-full py-2.5 rounded-xl bg-[#0f2544] hover:bg-[#16335c] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" />
                {payingTithe ? 'A registar...' : 'Confirmar pagamento de dízimo'}
              </button>
            </form>

            {/* Reservas por Conta + Histórico de Pagamentos */}
            <div className="lg:col-span-7 space-y-5">
              {/* Reservas por conta */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
                <h3 className="font-bold text-sm mb-3">Reserva de dízimo por carteira</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {accounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 text-xs"
                    >
                      <span className="font-semibold">{acc.name}</span>
                      <span
                        className={`font-bold tabular-nums ${
                          acc.tithe_reserved > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'
                        }`}
                      >
                        {formatMT(acc.tithe_reserved)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Histórico de pagamentos */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
                <h3 className="font-bold text-sm mb-3">
                  Histórico de pagamentos ({tithePayments.length})
                </h3>
                {tithePayments.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    Ainda não foram registados pagamentos de dízimo.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {tithePayments.map((p) => (
                      <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="text-xs">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            Pago via {accMap.get(p.account_id)?.name ?? 'Conta'}
                          </p>
                          <p className="text-slate-500">
                            {formatDateMZ(p.payment_date)}
                            {p.notes ? ` • ${p.notes}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatMT(p.amount)}
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteTithePayment(p.id);
                              onToast('Pagamento de dízimo revertido.');
                            }}
                            title="Eliminar pagamento"
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Entradas sujeitas a dízimo e histórico de reservas */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
                <h3 className="font-bold text-sm mb-3">
                  Entradas sujeitas a dízimo & Reservas ({titheReservations.length})
                </h3>
                {titheEligibleIncomes.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    Nenhuma entrada com dízimo activado registada.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
                    {titheReservations.map((r) => {
                      const tx = transactions.find((t) => t.id === r.transaction_id);
                      return (
                        <div key={r.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                          <div>
                            <p className="font-semibold text-slate-800 dark:text-slate-200">
                              {tx?.description || r.notes || 'Reserva de entrada'}
                            </p>
                            <p className="text-slate-500">
                              {accMap.get(r.account_id)?.name ?? 'Conta'} • Base: {formatMT(r.base_amount)} • Estado:{' '}
                              <span className="capitalize">{r.status === 'active' ? 'Activa' : r.status === 'reconciled' ? 'Reconciliada' : 'Cancelada'}</span>
                            </p>
                          </div>
                          <span className="font-bold tabular-nums text-amber-700 dark:text-amber-400">
                            {formatMT(r.reserved_amount)}
                          </span>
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

      {/* ================================================================
          MÓDULO 2: POUPANÇAS E OBJECTIVOS (RESERVAS VIRTUAIS EM CONTAS REAIS)
         ================================================================ */}
      {tab === 'savings' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-base">Objectivos de poupança</h2>
              <p className="text-xs text-slate-500">
                Reservas virtuais associadas às suas contas reais — não duplicam dinheiro nem alteram o saldo real da conta.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowGoalModal(true)}
              className="px-4 py-2 rounded-xl bg-[#0f2544] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Novo objectivo
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {savingsGoals.map((goal) => (
              <div
                key={goal.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-base text-slate-900 dark:text-white">{goal.name}</h3>
                    {goal.description && (
                      <p className="text-xs text-slate-500 mt-0.5">{goal.description}</p>
                    )}
                    {goal.target_date && (
                      <p className="text-[11px] text-slate-400 mt-1">
                        Meta prevista: {formatDateMZ(goal.target_date)}
                      </p>
                    )}
                  </div>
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

                <div>
                  <div className="flex items-baseline justify-between text-xs mb-1.5">
                    <span className="font-bold text-base tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatMT(goal.accumulated_amount)}
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      Meta: {formatMT(goal.target_amount)} ({goal.progress_percent.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all"
                      style={{ width: `${Math.min(100, goal.progress_percent)}%` }}
                    />
                  </div>
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      setAllocModal({ goalId: goal.id, goalName: goal.name, mode: 'deposit' })
                    }
                    className="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ArrowDownCircle className="w-3.5 h-3.5" />
                    Reservar valor
                  </button>
                  <button
                    type="button"
                    disabled={goal.accumulated_amount <= 0}
                    onClick={() =>
                      setAllocModal({ goalId: goal.id, goalName: goal.name, mode: 'withdrawal' })
                    }
                    className="flex-1 py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowUpCircle className="w-3.5 h-3.5" />
                    Retirar reserva
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Histórico de alocações */}
          {savingsAllocations.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
              <h3 className="font-bold text-sm mb-3">Histórico de reservas e retiradas</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
                {savingsAllocations.slice(0, 20).map((a) => {
                  const goal = savingsGoals.find((g) => g.id === a.goal_id);
                  return (
                    <div key={a.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-semibold">
                          {goal?.name ?? 'Objectivo'} ({accMap.get(a.account_id)?.name ?? 'Conta'})
                        </p>
                        <p className="text-slate-500">
                          {formatDateMZ(a.allocation_date)}
                          {a.notes ? ` • ${a.notes}` : ''}
                        </p>
                      </div>
                      <span
                        className={`font-bold tabular-nums ${
                          a.allocation_type === 'deposit' ? 'text-emerald-700' : 'text-amber-600'
                        }`}
                      >
                        {a.allocation_type === 'deposit' ? '+' : '-'}
                        {formatMT(a.amount)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================
          MÓDULO 3: ORÇAMENTOS MENSAIS
         ================================================================ */}
      {tab === 'budgets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveBudget}
            className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 h-fit"
          >
            <div>
              <h2 className="font-bold text-base">
                Definir limite — {MONTHS_PT[selectedMonth - 1]} {selectedYear}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Receberá alertas automáticos ao atingir 80%, 100% ou ultrapassar o limite.
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Categoria de despesa
              </label>
              <select
                value={budgetCatId || expenseCategories[0]?.id || ''}
                onChange={(e) => setBudgetCatId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {expenseCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Limite mensal (MT)
              </label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={budgetLimitRaw}
                onChange={(e) => setBudgetLimitRaw(e.target.value)}
                placeholder="Ex.: 3000"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-bold tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={savingBudget}
              className="w-full py-2.5 rounded-xl bg-[#0f2544] text-white text-sm font-semibold cursor-pointer"
            >
              {savingBudget ? 'A guardar...' : 'Guardar limite mensal'}
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <h2 className="font-bold text-base">
              Execução do orçamento — {MONTHS_PT[selectedMonth - 1]} {selectedYear}
            </h2>

            {activeBudgetRows.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                Ainda não definiu limites de orçamento para este mês. Adicione limites por categoria ao lado.
              </p>
            ) : (
              <div className="space-y-4">
                {activeBudgetRows.map((row) => {
                  const statusColor =
                    row.pct > 100
                      ? 'bg-red-600'
                      : row.pct >= 100
                      ? 'bg-red-500'
                      : row.pct >= 80
                      ? 'bg-amber-500'
                      : 'bg-emerald-600';

                  return (
                    <div
                      key={row.id}
                      className="p-4 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm">{row.categoryName}</span>
                          {row.pct > 100 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-700 flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" /> Ultrapassado
                            </span>
                          )}
                          {row.pct >= 100 && row.pct <= 100 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-700">
                              100% atingido
                            </span>
                          )}
                          {row.pct >= 80 && row.pct < 100 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                              Alerta ≥ 80%
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteBudgetCategory(row.id);
                            onToast('Limite removido.');
                          }}
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${statusColor}`}
                          style={{ width: `${Math.min(100, row.pct)}%` }}
                        />
                      </div>

                      <div className="grid grid-cols-3 text-xs">
                        <div>
                          <span className="text-slate-500 block">Gasto</span>
                          <span className="font-bold tabular-nums">{formatMT(row.spent)}</span>
                        </div>
                        <div className="text-center">
                          <span className="text-slate-500 block">Limite ({row.pct}%)</span>
                          <span className="font-semibold tabular-nums">{formatMT(row.limit_amount)}</span>
                        </div>
                        <div className="text-right">
                          <span className="text-slate-500 block">Restante</span>
                          <span
                            className={`font-bold tabular-nums ${
                              row.remaining < 0 ? 'text-red-600' : 'text-emerald-700'
                            }`}
                          >
                            {formatMT(row.remaining)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================
          MÓDULO 4: PLANEAMENTO FINANCEIRO MENSAL (PREVISTO VS REAL)
         ================================================================ */}
      {tab === 'monthly_plan' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSavePlan}
            className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 h-fit"
          >
            <div>
              <h2 className="font-bold text-base">
                Plano mensal — {MONTHS_PT[selectedMonth - 1]} {selectedYear}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Planeamento separado das movimentações reais. Rendimentos previstos não alteram os saldos das contas.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Rendimento previsto (MT)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={planIncomeRaw}
                onChange={(e) => {
                  setPlanIncomeRaw(e.target.value);
                  const val = parseAmountInput(e.target.value);
                  setPlanTitheRaw(String(multiplyRateExact(val, 0.1)));
                }}
                placeholder="Ex.: 15000"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-bold tabular-nums"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Dízimo (MT)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={planTitheRaw}
                  onChange={(e) => setPlanTitheRaw(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Poupança (MT)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={planSavingsRaw}
                  onChange={(e) => setPlanSavingsRaw(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Despesas (MT)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={planExpensesRaw}
                  onChange={(e) => setPlanExpensesRaw(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold tabular-nums"
                />
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#0f2544]/5 dark:bg-[#0f2544]/30 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Saldo planeado restante
              </span>
              <span
                className={`text-base font-bold tabular-nums ${
                  pRemaining < 0 ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {formatMT(pRemaining)}
              </span>
            </div>

            <textarea
              rows={2}
              value={planNotes}
              onChange={(e) => setPlanNotes(e.target.value)}
              placeholder="Notas do planeamento deste mês..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />

            <button
              type="submit"
              disabled={savingPlan}
              className="w-full py-2.5 rounded-xl bg-[#0f2544] text-white text-sm font-semibold cursor-pointer"
            >
              {savingPlan ? 'A guardar...' : 'Guardar planeamento mensal'}
            </button>
          </form>

          {/* Comparação Previsto vs Real */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-5">
            <div>
              <h2 className="font-bold text-base">
                Previsto vs Real — {MONTHS_PT[selectedMonth - 1]} {selectedYear}
              </h2>
              <p className="text-xs text-slate-500">
                Acompanhamento em tempo real da execução face ao seu plano mensal.
              </p>
            </div>

            {(
              [
                {
                  label: 'Rendimentos',
                  planned: pIncome,
                  real: realMonthIncome,
                  goodWhenHigher: true,
                },
                {
                  label: 'Despesas',
                  planned: pExpenses,
                  real: realMonthExpenses,
                  goodWhenHigher: false,
                },
                {
                  label: 'Poupanças reservadas',
                  planned: pSavings,
                  real: realMonthSavings,
                  goodWhenHigher: true,
                },
                {
                  label: 'Dízimo entregue',
                  planned: pTithe,
                  real: realMonthTithePaid,
                  goodWhenHigher: true,
                },
              ] as const
            ).map((item) => {
              const pct = item.planned > 0 ? Math.min(150, (item.real / item.planned) * 100) : 0;
              const diff = subtractExact(item.real, item.planned);
              const isGood = item.goodWhenHigher ? diff >= 0 : diff <= 0;

              return (
                <div key={item.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800 dark:text-slate-200">{item.label}</span>
                    <span className="tabular-nums text-slate-500">
                      Real: <strong className="text-slate-900 dark:text-white">{formatMT(item.real)}</strong> / Previsto:{' '}
                      <strong>{formatMT(item.planned)}</strong>
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        isGood ? 'bg-emerald-600' : 'bg-amber-500'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Desvio:{' '}
                    <span className={isGood ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}>
                      {formatMT(diff, { showSign: true })}
                    </span>
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal Criar Objectivo de Poupança */}
      {showGoalModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-5 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-base">Novo objectivo de poupança</h3>
              <button
                type="button"
                onClick={() => setShowGoalModal(false)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateGoal} className="space-y-3.5">
              <input
                type="text"
                required
                value={goalName}
                onChange={(e) => setGoalName(e.target.value)}
                placeholder="Nome do objectivo (Ex.: Compra de terreno)"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <input
                type="text"
                inputMode="decimal"
                required
                value={goalTargetRaw}
                onChange={(e) => setGoalTargetRaw(e.target.value)}
                placeholder="Valor pretendido (MT)"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
              />
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  Data prevista de conclusão (opcional)
                </label>
                <input
                  type="date"
                  value={goalDate}
                  onChange={(e) => setGoalDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <textarea
                rows={2}
                value={goalDesc}
                onChange={(e) => setGoalDesc(e.target.value)}
                placeholder="Descrição..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowGoalModal(false)}
                  className="px-4 py-2 rounded-xl text-sm text-slate-600 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingGoal}
                  className="px-4 py-2 rounded-xl bg-[#0f2544] text-white text-sm font-semibold cursor-pointer"
                >
                  {savingGoal ? 'A guardar...' : 'Criar objectivo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Reservar / Retirar Poupança */}
      {allocModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-5 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-base">
                {allocModal.mode === 'deposit' ? 'Reservar poupança' : 'Retirar reserva'} —{' '}
                {allocModal.goalName}
              </h3>
              <button
                type="button"
                onClick={() => setAllocModal(null)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              {allocModal.mode === 'deposit'
                ? 'O valor permanece fisicamente na conta seleccionada (saldo real inalterado), mas é descontado do saldo disponível.'
                : 'O valor reservado volta a ficar disponível na conta seleccionada.'}
            </p>
            <form onSubmit={handleRecordAlloc} className="space-y-3.5">
              <select
                value={allocAccountId || accounts[0]?.id || ''}
                onChange={(e) => setAllocAccountId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} (Disp.: {formatMT(a.available_balance)} | Poup. res.: {formatMT(a.savings_reserved)})
                  </option>
                ))}
              </select>
              <input
                type="text"
                inputMode="decimal"
                required
                value={allocAmountRaw}
                onChange={(e) => setAllocAmountRaw(e.target.value)}
                placeholder="Valor (MT)"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-bold tabular-nums"
              />
              <input
                type="date"
                required
                value={allocDate}
                onChange={(e) => setAllocDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <input
                type="text"
                value={allocNotes}
                onChange={(e) => setAllocNotes(e.target.value)}
                placeholder="Observações (opcional)"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <div className="flex justify-end gap-2">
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
                  className="px-4 py-2 rounded-xl bg-[#0f2544] text-white text-sm font-semibold cursor-pointer"
                >
                  {savingAlloc ? 'A guardar...' : 'Confirmar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
