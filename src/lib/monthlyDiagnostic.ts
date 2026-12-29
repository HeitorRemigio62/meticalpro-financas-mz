import { formatMT, MONTHS_PT, subtractExact, sumExact } from './money';
import type {
  AccountBalance,
  BudgetCategory,
  FinancialCommitment,
  FinancialPlan,
  IncomeDistribution,
  MonthlyBudget,
  PlannedMonthlyExpense,
  SavingsAllocation,
  SavingsGoalSummary,
  TithePayment,
  TransactionCategory,
  TransactionRecord,
} from '../types/finance';

export interface DiagnosticReport {
  year: number;
  month: number;
  monthLabel: string;
  summary: {
    totalIncome: number;
    totalExpenses: number;
    totalSaved: number;
    totalTitheReserved: number;
    totalTithePaid: number;
    totalTransferFees: number;
    endOfMonthAvailable: number;
  };
  expensesAnalysis: {
    topCategories: Array<{ name: string; current: number; previous: number; diffPct: number | null }>;
    mostFrequent: Array<{ label: string; count: number; total: number }>;
    largestExpenses: Array<{ description: string; category: string; amount: number; date: string }>;
    plannedExpensesTotal: number;
    realExpensesTotal: number;
    commitmentsPaidCount: number;
    commitmentsPendingCount: number;
    prevMonthExpensesTotal: number;
    expensesChangePct: number | null;
  };
  savingsAnalysis: {
    totalSavedMonth: number;
    goalsWithContributions: Array<{ name: string; amount: number; plannedMonthly: number; progress: number }>;
    goalsWithoutContributions: Array<{ name: string; plannedMonthly: number; progress: number }>;
    plannedMonthlyTotal: number;
    realMonthlyTotal: number;
  };
  insights: Array<{ severity: 'positive' | 'warning' | 'info'; text: string }>;
}

function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function previousMonth(year: number, month: number): { year: number; month: number } {
  if (month === 1) return { year: year - 1, month: 12 };
  return { year, month: month - 1 };
}

export function generateMonthlyDiagnostic(params: {
  year: number;
  month: number;
  accounts: AccountBalance[];
  categories: TransactionCategory[];
  transactions: TransactionRecord[];
  tithePayments: TithePayment[];
  savingsGoals: SavingsGoalSummary[];
  savingsAllocations: SavingsAllocation[];
  monthlyBudgets: MonthlyBudget[];
  budgetCategories: BudgetCategory[];
  financialPlans: FinancialPlan[];
  incomeDistributions: IncomeDistribution[];
  plannedExpenses: PlannedMonthlyExpense[];
  commitments: FinancialCommitment[];
}): DiagnosticReport {
  const {
    year,
    month,
    accounts,
    categories,
    transactions,
    tithePayments,
    savingsGoals,
    savingsAllocations,
    monthlyBudgets,
    budgetCategories,
    financialPlans,
    incomeDistributions,
    plannedExpenses,
    commitments,
  } = params;

  const key = monthKey(year, month);
  const prev = previousMonth(year, month);
  const prevKey = monthKey(prev.year, prev.month);
  const monthEndDate = `${key}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;
  const catMap = new Map(categories.map((c) => [c.id, c.name]));

  const monthTx = transactions.filter((t) => t.transaction_date.startsWith(key));
  const prevTx = transactions.filter((t) => t.transaction_date.startsWith(prevKey));

  // 4.1 Resumo financeiro
  const totalIncome = sumExact(monthTx.filter((t) => t.type === 'income').map((t) => t.amount));
  const totalExpenses = sumExact(monthTx.filter((t) => t.type === 'expense').map((t) => t.amount));
  const totalTransferFees = sumExact(
    monthTx.filter((t) => t.type === 'expense' && t.is_transfer_fee).map((t) => t.amount)
  );
  const totalTithePaid = sumExact(
    tithePayments.filter((p) => p.payment_date.startsWith(key)).map((p) => p.amount)
  );
  const totalTitheReserved = sumExact(
    monthTx
      .filter((t) => t.type === 'income' && t.apply_tithe)
      .map((t) => Math.round(t.amount * 10) / 100)
  );
  const totalSaved = sumExact(
    savingsAllocations
      .filter((a) => a.allocation_date.startsWith(key) && a.allocation_type === 'deposit')
      .map((a) => a.amount)
  );

  // Saldo disponível no final do mês seleccionado
  const initialSum = sumExact(accounts.map((a) => a.initial_balance));
  const upToInc = sumExact(
    transactions
      .filter((t) => t.type === 'income' && t.transaction_date <= monthEndDate)
      .map((t) => t.amount)
  );
  const upToExp = sumExact(
    transactions
      .filter((t) => t.type === 'expense' && t.transaction_date <= monthEndDate)
      .map((t) => t.amount)
  );
  const upToTitheOut = sumExact(
    transactions
      .filter((t) => t.type === 'tithe_payment' && t.transaction_date <= monthEndDate)
      .map((t) => t.amount)
  );
  const upToSavNet = Math.max(
    0,
    sumExact(
      savingsAllocations
        .filter(
          (a) =>
            a.allocation_date <= monthEndDate &&
            (a.allocation_type === 'deposit' || a.allocation_type === 'withdrawal')
        )
        .map((a) => (a.allocation_type === 'deposit' ? a.amount : -a.amount))
    )
  );
  const upToLoanOut = sumExact(
    transactions
      .filter((t) => t.type === 'loan_disbursement' && t.transaction_date <= monthEndDate)
      .map((t) => t.amount)
  );
  const upToLoanIn = sumExact(
    transactions
      .filter((t) => t.type === 'loan_repayment' && t.transaction_date <= monthEndDate)
      .map((t) => t.amount)
  );
  const upToTitheRes = sumExact(
    transactions
      .filter((t) => t.type === 'income' && t.apply_tithe && t.transaction_date <= monthEndDate)
      .map((t) => Math.round(t.amount * 10) / 100)
  );
  const upToTithePending = Math.max(0, subtractExact(upToTitheRes, upToTitheOut));
  const endOfMonthReal = subtractExact(
    sumExact([initialSum, upToInc, upToLoanIn]),
    sumExact([upToExp, upToTitheOut, upToLoanOut])
  );
  const endOfMonthAvailable = subtractExact(
    endOfMonthReal,
    sumExact([upToSavNet, upToTithePending])
  );

  // 4.2 Análise de despesas
  const catCurr = new Map<string, number>();
  const catPrev = new Map<string, number>();
  const freqMap = new Map<string, { count: number; total: number }>();

  for (const t of monthTx) {
    if (t.type !== 'expense') continue;
    const catName = t.is_transfer_fee
      ? 'Taxas financeiras'
      : (t.category_id && catMap.get(t.category_id)) || 'Outros';
    catCurr.set(catName, sumExact([catCurr.get(catName) ?? 0, t.amount]));

    const descKey = t.description.trim() || catName;
    const f = freqMap.get(descKey) ?? { count: 0, total: 0 };
    f.count += 1;
    f.total = sumExact([f.total, t.amount]);
    freqMap.set(descKey, f);
  }

  for (const t of prevTx) {
    if (t.type !== 'expense') continue;
    const catName = t.is_transfer_fee
      ? 'Taxas financeiras'
      : (t.category_id && catMap.get(t.category_id)) || 'Outros';
    catPrev.set(catName, sumExact([catPrev.get(catName) ?? 0, t.amount]));
  }

  const allCatNames = new Set([...catCurr.keys(), ...catPrev.keys()]);
  const topCategories = Array.from(allCatNames)
    .map((name) => {
      const current = catCurr.get(name) ?? 0;
      const previous = catPrev.get(name) ?? 0;
      const diffPct =
        previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : null;
      return { name, current, previous, diffPct };
    })
    .filter((x) => x.current > 0)
    .sort((a, b) => b.current - a.current)
    .slice(0, 6);

  const mostFrequent = Array.from(freqMap.entries())
    .map(([label, val]) => ({ label, count: val.count, total: val.total }))
    .sort((a, b) => b.count - a.count || b.total - a.total)
    .slice(0, 5);

  const largestExpenses = monthTx
    .filter((t) => t.type === 'expense')
    .slice()
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5)
    .map((t) => ({
      description: t.description || 'Despesa',
      category: (t.category_id && catMap.get(t.category_id)) || 'Outros',
      amount: t.amount,
      date: t.transaction_date,
    }));

  const monthPlan = financialPlans.find((p) => p.year === year && p.month === month);
  const monthDistExpenses = sumExact(
    incomeDistributions
      .filter((d) => d.year === year && d.month === month)
      .map((d) => d.expenses_planned)
  );
  const monthPlannedRows = plannedExpenses.filter(
    (pe) => pe.year === year && pe.month === month && pe.status !== 'cancelled'
  );
  const plannedExpensesTotal =
    monthPlannedRows.length > 0
      ? sumExact(monthPlannedRows.map((pe) => pe.expected_amount))
      : monthDistExpenses > 0
      ? monthDistExpenses
      : monthPlan?.planned_expenses ?? 0;

  const monthCommitments = commitments.filter(
    (c) => c.is_active && c.due_date.startsWith(key) && c.status !== 'cancelled'
  );
  const commitmentsPaidCount =
    monthPlannedRows.filter((pe) => pe.status === 'paid').length +
    monthCommitments.filter(
      (c) => c.status === 'paid' && !monthPlannedRows.some((pe) => pe.commitment_id === c.id)
    ).length;
  const commitmentsPendingCount =
    monthPlannedRows.filter((pe) => pe.status === 'pending' || pe.status === 'partial').length +
    monthCommitments.filter(
      (c) =>
        (c.status === 'pending' || c.status === 'overdue') &&
        !monthPlannedRows.some((pe) => pe.commitment_id === c.id)
    ).length;

  const prevMonthExpensesTotal = sumExact(
    prevTx.filter((t) => t.type === 'expense').map((t) => t.amount)
  );
  const expensesChangePct =
    prevMonthExpensesTotal > 0
      ? Math.round(((totalExpenses - prevMonthExpensesTotal) / prevMonthExpensesTotal) * 1000) / 10
      : null;

  // 4.3 Análise de poupanças
  const monthDepositsByGoal = new Map<string, number>();
  for (const a of savingsAllocations) {
    if (a.allocation_date.startsWith(key) && a.allocation_type === 'deposit') {
      monthDepositsByGoal.set(a.goal_id, sumExact([monthDepositsByGoal.get(a.goal_id) ?? 0, a.amount]));
    }
  }

  const goalsWithContributions: DiagnosticReport['savingsAnalysis']['goalsWithContributions'] = [];
  const goalsWithoutContributions: DiagnosticReport['savingsAnalysis']['goalsWithoutContributions'] = [];

  for (const g of savingsGoals.filter((x) => x.status !== 'paused')) {
    const amt = monthDepositsByGoal.get(g.id) ?? 0;
    if (amt > 0) {
      goalsWithContributions.push({
        name: g.name,
        amount: amt,
        plannedMonthly: g.planned_monthly_contribution,
        progress: g.progress_percent,
      });
    } else {
      goalsWithoutContributions.push({
        name: g.name,
        plannedMonthly: g.planned_monthly_contribution,
        progress: g.progress_percent,
      });
    }
  }

  const plannedMonthlyTotal = sumExact(
    savingsGoals
      .filter((g) => g.status !== 'paused')
      .map((g) => g.planned_monthly_contribution)
  );

  // 4.4 Interpretação automática baseada estritamente em dados reais
  const insights: DiagnosticReport['insights'] = [];

  for (const cat of topCategories) {
    if (cat.diffPct !== null && Math.abs(cat.diffPct) >= 10) {
      if (cat.diffPct > 0) {
        insights.push({
          severity: 'warning',
          text: `As despesas com ${cat.name} aumentaram ${cat.diffPct}% em relação ao mês anterior (${formatMT(cat.current)} vs ${formatMT(cat.previous)}).`,
        });
      } else {
        insights.push({
          severity: 'positive',
          text: `Reduziu ${Math.abs(cat.diffPct)}% nas despesas com ${cat.name} face ao mês anterior (${formatMT(cat.current)} vs ${formatMT(cat.previous)}).`,
        });
      }
    }
  }

  if (plannedExpensesTotal > 0) {
    if (totalExpenses > plannedExpensesTotal) {
      insights.push({
        severity: 'warning',
        text: `Gastou ${formatMT(subtractExact(totalExpenses, plannedExpensesTotal))} acima das despesas planeadas para este mês (${formatMT(totalExpenses)} vs ${formatMT(plannedExpensesTotal)}).`,
      });
    } else if (totalExpenses > 0) {
      insights.push({
        severity: 'positive',
        text: `As despesas totais (${formatMT(totalExpenses)}) ficaram abaixo do valor planeado (${formatMT(plannedExpensesTotal)}).`,
      });
    }
  }

  const activeBudget = monthlyBudgets.find((b) => b.year === year && b.month === month);
  if (activeBudget) {
    for (const bc of budgetCategories.filter((x) => x.monthly_budget_id === activeBudget.id)) {
      const cname = catMap.get(bc.category_id) ?? 'Categoria';
      const spent = catCurr.get(cname) ?? 0;
      if (bc.limit_amount > 0 && spent > bc.limit_amount) {
        insights.push({
          severity: 'warning',
          text: `Gastou mais em ${cname} (${formatMT(spent)}) do que tinha definido no orçamento mensal (${formatMT(bc.limit_amount)}).`,
        });
      }
    }
  }

  for (const g of goalsWithContributions) {
    if (g.plannedMonthly > 0 && g.amount < g.plannedMonthly) {
      const pct = Math.round((g.amount / g.plannedMonthly) * 100);
      insights.push({
        severity: 'info',
        text: `O objectivo "${g.name}" recebeu ${pct}% da contribuição mensal prevista (${formatMT(g.amount)} de ${formatMT(g.plannedMonthly)}).`,
      });
    } else if (g.plannedMonthly > 0 && g.amount >= g.plannedMonthly) {
      insights.push({
        severity: 'positive',
        text: `Cumpriu a contribuição mensal planeada para "${g.name}" (${formatMT(g.amount)}).`,
      });
    }
  }

  if (goalsWithoutContributions.length > 0 && goalsWithoutContributions.some((x) => x.plannedMonthly > 0)) {
    const names = goalsWithoutContributions
      .filter((x) => x.plannedMonthly > 0)
      .map((x) => `"${x.name}"`)
      .join(', ');
    insights.push({
      severity: 'info',
      text: `Os seguintes objectivos com meta mensal ainda não receberam contribuições neste mês: ${names}.`,
    });
  }

  if (commitmentsPendingCount > 0) {
    insights.push({
      severity: 'warning',
      text: `Existem ${commitmentsPendingCount} despesa(s)/compromisso(s) pendentes neste mês que precisam de acompanhamento.`,
    });
  }

  if (insights.length === 0) {
    insights.push({
      severity: 'info',
      text: `Em ${MONTHS_PT[month - 1]} ${year}: entradas de ${formatMT(totalIncome)}, despesas de ${formatMT(totalExpenses)} e ${formatMT(totalSaved)} poupados.`,
    });
  }

  return {
    year,
    month,
    monthLabel: `${MONTHS_PT[month - 1]} ${year}`,
    summary: {
      totalIncome,
      totalExpenses,
      totalSaved,
      totalTitheReserved,
      totalTithePaid,
      totalTransferFees,
      endOfMonthAvailable,
    },
    expensesAnalysis: {
      topCategories,
      mostFrequent,
      largestExpenses,
      plannedExpensesTotal,
      realExpensesTotal: totalExpenses,
      commitmentsPaidCount,
      commitmentsPendingCount,
      prevMonthExpensesTotal,
      expensesChangePct,
    },
    savingsAnalysis: {
      totalSavedMonth: totalSaved,
      goalsWithContributions,
      goalsWithoutContributions,
      plannedMonthlyTotal,
      realMonthlyTotal: totalSaved,
    },
    insights,
  };
}
