import { fromCents, subtractExact, sumExact, toCents } from './money';
import type {
  AccountBalance,
  FinancialCommitment,
  PlannedExpensePayment,
  PlannedMonthlyExpense,
  RecurringTransaction,
  TransactionRecord,
  UserSettings,
} from '../types/finance';

export interface DailyLimitResult {
  totalAvailable: number;
  pendingPlannedBeforeNextIncome: number;
  pendingCommitmentsBeforeNextIncome: number;
  totalPendingObligations: number;
  spendableTotal: number;
  daysUntilNextIncome: number;
  nextIncomeDate: string;
  nextIncomeSource: 'manual' | 'recurring_income' | 'month_end_estimate';
  recommendedDailyLimit: number;
  discretionarySpentToday: number;
  totalSpentToday: number;
  remainingToday: number;
  avgLast7Days: number;
  status: 'healthy' | 'warning' | 'exceeded';
}

function diffDaysInclusive(startIso: string, endIso: string): number {
  const start = new Date(`${startIso}T00:00:00`);
  const end = new Date(`${endIso}T00:00:00`);
  const ms = end.getTime() - start.getTime();
  const days = Math.ceil(ms / (1000 * 60 * 60 * 24));
  return Math.max(1, days);
}

function addDaysIso(iso: string, deltaDays: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + deltaDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function calculateDailySpendingLimit(params: {
  accounts: AccountBalance[];
  transactions: TransactionRecord[];
  plannedExpenses: PlannedMonthlyExpense[];
  plannedExpensePayments: PlannedExpensePayment[];
  commitments: FinancialCommitment[];
  recurringTransactions: RecurringTransaction[];
  settings: UserSettings | null;
  today: string;
}): DailyLimitResult {
  const {
    accounts,
    transactions,
    plannedExpenses,
    plannedExpensePayments,
    commitments,
    recurringTransactions,
    settings,
    today,
  } = params;

  // 1. Saldo disponível total actual (já tem dízimo, poupanças e outras reservas descontadas)
  const totalAvailable = sumExact(accounts.map((a) => a.available_balance));

  // 2. Determinar data da próxima entrada prevista
  let nextIncomeDate = '';
  let nextIncomeSource: DailyLimitResult['nextIncomeSource'] = 'month_end_estimate';

  if (settings?.next_expected_income_date && settings.next_expected_income_date >= today) {
    nextIncomeDate = settings.next_expected_income_date;
    nextIncomeSource = 'manual';
  } else {
    const nextRecurring = recurringTransactions
      .filter((r) => r.is_active && r.type === 'income' && r.next_due_date >= today)
      .sort((a, b) => a.next_due_date.localeCompare(b.next_due_date))[0];

    if (nextRecurring) {
      nextIncomeDate = nextRecurring.next_due_date;
      nextIncomeSource = 'recurring_income';
    } else {
      const y = Number(today.slice(0, 4));
      const m = Number(today.slice(5, 7));
      const lastDay = new Date(y, m, 0).getDate();
      nextIncomeDate = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      nextIncomeSource = 'month_end_estimate';
    }
  }

  const daysUntilNextIncome = diffDaysInclusive(today, nextIncomeDate);

  // 3. Despesas do mês ainda por pagar até à próxima entrada (sem duplicar compromissos)
  const linkedCommitmentIds = new Set<string>();
  let pendingPlannedCents = 0;

  for (const pe of plannedExpenses) {
    if (pe.commitment_id) linkedCommitmentIds.add(pe.commitment_id);
    if (pe.status === 'cancelled' || pe.status === 'paid') continue;
    if (pe.due_date <= nextIncomeDate && pe.remaining_amount > 0) {
      pendingPlannedCents += toCents(pe.remaining_amount);
    }
  }

  // 4. Compromissos financeiros futuros/pendentes não ligados a uma despesa planeada do mês
  let pendingCommitmentsCents = 0;
  for (const c of commitments) {
    if (!c.is_active || c.status === 'paid' || c.status === 'cancelled') continue;
    if (linkedCommitmentIds.has(c.id)) continue;
    if (c.due_date <= nextIncomeDate) {
      pendingCommitmentsCents += toCents(c.expected_amount);
    }
  }

  const pendingPlannedBeforeNextIncome = fromCents(pendingPlannedCents);
  const pendingCommitmentsBeforeNextIncome = fromCents(pendingCommitmentsCents);
  const totalPendingObligations = fromCents(pendingPlannedCents + pendingCommitmentsCents);

  // 5. Montante livre descontando compromissos pendentes
  const spendableNow = subtractExact(totalAvailable, totalPendingObligations);

  // 6. Gastos de hoje (separando despesas discricionárias de pagamentos de despesas já orçamentadas!)
  const plannedTxIds = new Set(plannedExpensePayments.map((p) => p.transaction_id));
  const commitmentTxIds = new Set(
    commitments.filter((c) => c.paid_transaction_id).map((c) => c.paid_transaction_id as string)
  );

  let totalSpentTodayCents = 0;
  let discretionaryTodayCents = 0;
  for (const tx of transactions) {
    if (tx.type === 'expense' && tx.transaction_date === today) {
      const c = toCents(tx.amount);
      totalSpentTodayCents += c;
      if (!plannedTxIds.has(tx.id) && !commitmentTxIds.has(tx.id)) {
        discretionaryTodayCents += c;
      }
    }
  }

  const totalSpentToday = fromCents(totalSpentTodayCents);
  const discretionarySpentToday = fromCents(discretionaryTodayCents);

  // Limite diário base antes dos gastos discricionários de hoje
  const spendableStartOfTodayCents = Math.max(0, toCents(spendableNow) + discretionaryTodayCents);
  const recommendedDailyLimit =
    spendableStartOfTodayCents > 0
      ? fromCents(Math.round(spendableStartOfTodayCents / daysUntilNextIncome))
      : 0;

  const remainingToday = subtractExact(recommendedDailyLimit, discretionarySpentToday);

  // 7. Média dos últimos 7 dias (todas as despesas dos últimos 7 dias / 7)
  const sevenDaysAgo = addDaysIso(today, -6);
  let last7Cents = 0;
  for (const tx of transactions) {
    if (tx.type === 'expense' && tx.transaction_date >= sevenDaysAgo && tx.transaction_date <= today) {
      last7Cents += toCents(tx.amount);
    }
  }
  const avgLast7Days = fromCents(Math.round(last7Cents / 7));

  let status: DailyLimitResult['status'] = 'healthy';
  if (remainingToday < 0 || spendableNow < 0) {
    status = 'exceeded';
  } else if (recommendedDailyLimit > 0 && discretionarySpentToday >= recommendedDailyLimit * 0.8) {
    status = 'warning';
  }

  return {
    totalAvailable,
    pendingPlannedBeforeNextIncome,
    pendingCommitmentsBeforeNextIncome,
    totalPendingObligations,
    spendableTotal: spendableNow,
    daysUntilNextIncome,
    nextIncomeDate,
    nextIncomeSource,
    recommendedDailyLimit,
    discretionarySpentToday,
    totalSpentToday,
    remainingToday,
    avgLast7Days,
    status,
  };
}
