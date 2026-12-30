import React, { createContext, useContext, useState, useCallback, useEffect, useMemo } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';
import { useTheme } from './ThemeContext';
import type {
  AccountBalance,
  AccountType,
  AuditLog,
  BackupRecord,
  BudgetCategory,
  CommitmentFrequency,
  CommitmentStatus,
  DistributionMode,
  FeeMode,
  FeeReserveSource,
  FeeRuleType,
  FinancialCommitment,
  FinancialPlan,
  IncomeDistribution,
  IncomeDistributionTemplate,
  LoanRepayment,
  LoanSummary,
  MonthlyBudget,
  NotificationItem,
  OtherReserveAllocation,
  OtherReserveBalance,
  PlannedExpensePayment,
  PlannedMonthlyExpense,
  PlannedRecurrenceFreq,
  RecurringTransaction,
  ReservePurpose,
  SavingsAllocation,
  SavingsCategory,
  SavingsGoalAccountAllocation,
  SavingsGoalStatus,
  SavingsGoalSummary,
  TithePayment,
  TitheReservation,
  TitheSummary,
  TransactionCategory,
  TransactionRecord,
  TransferFeeRule,
  TransferPurpose,
  TransferRecord,
  UserSettings,
} from '../types/finance';

interface FinanceContextValue {
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  accounts: AccountBalance[];
  allAccounts: AccountBalance[];
  categories: TransactionCategory[];
  allCategories: TransactionCategory[];
  savingsCategories: SavingsCategory[];
  transactions: TransactionRecord[];
  transfers: TransferRecord[];
  feeRules: TransferFeeRule[];
  titheSummary: TitheSummary;
  titheReservations: TitheReservation[];
  tithePayments: TithePayment[];
  savingsGoals: SavingsGoalSummary[];
  savingsGoalAccounts: SavingsGoalAccountAllocation[];
  savingsAllocations: SavingsAllocation[];
  otherReserveBalances: OtherReserveBalance[];
  otherReserveAllocations: OtherReserveAllocation[];
  loans: LoanSummary[];
  loanRepayments: LoanRepayment[];
  distributionTemplates: IncomeDistributionTemplate[];
  incomeDistributions: IncomeDistribution[];
  commitments: FinancialCommitment[];
  plannedExpenses: PlannedMonthlyExpense[];
  plannedExpensePayments: PlannedExpensePayment[];
  monthlyBudgets: MonthlyBudget[];
  budgetCategories: BudgetCategory[];
  financialPlans: FinancialPlan[];
  recurringTransactions: RecurringTransaction[];
  notifications: NotificationItem[];
  auditLogs: AuditLog[];
  backups: BackupRecord[];
  settings: UserSettings | null;
  refreshAll: () => Promise<void>;

  // Contas
  createAccount: (payload: {
    name: string;
    account_type: AccountType;
    initial_balance: number;
    color?: string;
    is_reserve_wallet?: boolean;
    reserve_purpose?: ReservePurpose;
  }) => Promise<string | undefined>;
  updateAccount: (
    id: string,
    payload: Partial<{
      name: string;
      account_type: AccountType;
      initial_balance: number;
      color: string;
      is_active: boolean;
      is_reserve_wallet: boolean;
      reserve_purpose: ReservePurpose;
    }>
  ) => Promise<void>;
  deleteAccount: (accountId: string) => Promise<void>;
  updateInitialBalancesBatch: (updates: Array<{ id: string; initial_balance: number }>) => Promise<void>;

  // Categorias
  createCategory: (payload: { name: string; type: 'income' | 'expense'; color?: string }) => Promise<TransactionCategory>;
  updateCategory: (id: string, payload: { name: string; color?: string }) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  createSavingsCategory: (payload: { name: string; color?: string }) => Promise<SavingsCategory>;
  deleteSavingsCategory: (id: string) => Promise<void>;

  // Movimentações
  createIncome: (payload: {
    account_id: string;
    category_id: string | null;
    amount: number;
    description: string;
    transaction_date: string;
    notes?: string;
    apply_tithe: boolean;
  }) => Promise<{ transaction_id: string; tithe_reserved: number; available_added: number }>;
  updateIncome: (payload: {
    transaction_id: string;
    account_id: string;
    category_id: string | null;
    amount: number;
    description: string;
    transaction_date: string;
    notes?: string;
    apply_tithe: boolean;
  }) => Promise<{ tithe_reconciliation_warning: boolean; tithe_credit: number }>;
  createExpense: (payload: {
    account_id: string;
    category_id: string | null;
    amount: number;
    description: string;
    transaction_date: string;
    notes?: string;
  }) => Promise<void>;
  updateExpense: (payload: {
    transaction_id: string;
    account_id: string;
    category_id: string | null;
    amount: number;
    description: string;
    transaction_date: string;
    notes?: string;
  }) => Promise<void>;
  deleteTransaction: (
    transactionId: string,
    reconcileTithe?: boolean
  ) => Promise<{ ok: boolean; reconciliation_required?: boolean; overpaid_amount?: number; message?: string }>;

  // Transferências & Regras de Taxas
  createTransfer: (payload: {
    from_account_id: string;
    to_account_id: string;
    amount: number;
    fee_amount: number;
    fee_mode: FeeMode;
    fee_rule_id?: string | null;
    tithe_reserve_transferred?: number;
    savings_moves?: Array<{ goal_id: string; amount: number }>;
    fee_reserve_source?: FeeReserveSource;
    fee_savings_goal_id?: string | null;
    transfer_purpose?: TransferPurpose;
    savings_goal_id?: string | null;
    other_reserve_name?: string;
    other_reserve_moves?: Array<{ reserve_name: string; amount: number }>;
    idempotency_key?: string;
    transfer_date: string;
    description?: string;
    notes?: string;
  }) => Promise<void>;
  deleteTransfer: (transferId: string) => Promise<void>;
  saveFeeRule: (payload: {
    id?: string;
    name: string;
    from_account_id: string | null;
    to_account_id: string | null;
    from_account_type: AccountType | null;
    to_account_type: AccountType | null;
    min_amount: number;
    max_amount: number | null;
    fee_type: FeeRuleType;
    fixed_fee: number;
    percentage_fee: number;
    default_fee_mode: FeeMode;
    is_active: boolean;
  }) => Promise<void>;
  deleteFeeRule: (id: string) => Promise<void>;

  // Dízimo
  createTithePayment: (payload: {
    account_id: string;
    reserve_account_id?: string | null;
    amount: number;
    fee_amount?: number;
    fee_mode?: FeeMode;
    payment_date: string;
    notes?: string;
  }) => Promise<void>;
  deleteTithePayment: (paymentId: string) => Promise<void>;

  // Poupanças e Outras Reservas
  createSavingsGoal: (payload: {
    name: string;
    category?: string;
    start_date?: string;
    status?: SavingsGoalStatus;
    target_amount: number;
    target_date?: string | null;
    default_account_id?: string | null;
    planned_monthly_contribution?: number;
    description?: string;
    color?: string;
  }) => Promise<string | undefined>;
  updateSavingsGoal: (
    id: string,
    payload: Partial<{
      name: string;
      category: string;
      start_date: string;
      status: SavingsGoalStatus;
      target_amount: number;
      target_date: string | null;
      default_account_id: string | null;
      planned_monthly_contribution: number;
      description: string;
      color: string;
    }>
  ) => Promise<void>;
  deleteSavingsGoal: (id: string) => Promise<void>;
  recordSavingsAllocation: (payload: {
    goal_id: string;
    account_id: string;
    allocation_type: 'deposit' | 'withdrawal';
    amount: number;
    allocation_date: string;
    notes?: string;
    idempotency_key?: string;
  }) => Promise<void>;
  withdrawSavingsWithTransfer: (payload: {
    goal_id: string;
    from_account_id: string;
    to_account_id: string;
    amount: number;
    fee_amount?: number;
    fee_mode?: FeeMode;
    fee_rule_id?: string | null;
    fee_reserve_source?: 'available' | 'savings';
    withdrawal_date: string;
    notes?: string;
    idempotency_key?: string;
  }) => Promise<void>;
  updateSavingsAllocation: (payload: {
    allocation_id: string;
    account_id: string;
    amount: number;
    allocation_date: string;
    notes?: string;
  }) => Promise<void>;
  deleteSavingsAllocation: (allocationId: string) => Promise<void>;
  recordOtherReserveAllocation: (payload: {
    account_id: string;
    reserve_name: string;
    allocation_type: 'deposit' | 'withdrawal';
    amount: number;
    allocation_date: string;
    notes?: string;
    idempotency_key?: string;
  }) => Promise<void>;

  // Distribuições de Entradas & Modelos
  saveDistributionTemplate: (payload: {
    id?: string;
    name: string;
    mode: DistributionMode;
    tithe_value: number;
    expenses_value: number;
    savings_value: number;
    investments_value: number;
    free_value: number;
    is_default?: boolean;
  }) => Promise<void>;
  deleteDistributionTemplate: (id: string) => Promise<void>;
  saveIncomeDistribution: (payload: {
    transaction_id: string;
    template_id?: string | null;
    tithe_planned: number;
    expenses_planned: number;
    savings_planned: number;
    investments_planned: number;
    free_planned: number;
    notes?: string;
  }) => Promise<void>;

  // Compromissos Financeiros
  createCommitment: (payload: {
    name: string;
    expected_amount: number;
    category_id: string | null;
    due_date: string;
    frequency: CommitmentFrequency;
    custom_interval_days?: number | null;
    account_id?: string | null;
    notes?: string;
  }) => Promise<string | undefined>;
  updateCommitment: (
    id: string,
    payload: Partial<{
      name: string;
      expected_amount: number;
      category_id: string | null;
      due_date: string;
      frequency: CommitmentFrequency;
      custom_interval_days: number | null;
      account_id: string | null;
      status: CommitmentStatus;
      notes: string;
      is_active: boolean;
    }>
  ) => Promise<void>;
  deleteCommitment: (id: string) => Promise<void>;
  sendCommitmentToPlannedExpenses: (payload: {
    commitment: FinancialCommitment;
    year: number;
    month: number;
    due_date: string;
  }) => Promise<void>;

  // Despesas do Mês
  createPlannedExpense: (payload: {
    year: number;
    month: number;
    name: string;
    expected_amount: number;
    category_id: string | null;
    due_date: string;
    planned_account_id?: string | null;
    is_recurring?: boolean;
    recurrence_frequency?: PlannedRecurrenceFreq;
    notes?: string;
  }) => Promise<string | undefined>;
  updatePlannedExpense: (
    id: string,
    payload: Partial<{
      name: string;
      expected_amount: number;
      category_id: string | null;
      due_date: string;
      planned_account_id: string | null;
      is_recurring: boolean;
      recurrence_frequency: PlannedRecurrenceFreq;
      notes: string;
    }>
  ) => Promise<void>;
  cancelPlannedExpense: (id: string) => Promise<void>;
  deletePlannedExpense: (id: string) => Promise<void>;
  payPlannedExpense: (payload: {
    planned_expense_id: string;
    account_id: string;
    category_id: string | null;
    amount: number;
    description: string;
    payment_date: string;
    notes?: string;
    confirm_overpay?: boolean;
    idempotency_key?: string;
  }) => Promise<void>;
  copyPlannedExpensesToMonth: (payload: {
    from_year: number;
    from_month: number;
    to_year: number;
    to_month: number;
    only_recurring?: boolean;
  }) => Promise<number>;

  // Orçamentos & Planeamento
  saveBudgetCategoryLimit: (payload: {
    year: number;
    month: number;
    category_id: string;
    limit_amount: number;
  }) => Promise<void>;
  deleteBudgetCategory: (id: string) => Promise<void>;
  saveFinancialPlan: (payload: {
    year: number;
    month: number;
    expected_income: number;
    planned_tithe: number;
    planned_savings: number;
    planned_investments?: number;
    planned_expenses: number;
    planned_free?: number;
    notes?: string;
  }) => Promise<void>;

  // Recorrentes
  createRecurring: (payload: {
    type: 'income' | 'expense';
    account_id: string;
    category_id: string | null;
    amount: number;
    description: string;
    notes?: string;
    apply_tithe: boolean;
    frequency: 'weekly' | 'monthly';
    next_due_date: string;
  }) => Promise<void>;
  toggleRecurringActive: (id: string, is_active: boolean) => Promise<void>;
  deleteRecurring: (id: string) => Promise<void>;
  confirmRecurring: (recurringId: string, executionDate?: string, categoryId?: string | null) => Promise<void>;

  // Empréstimos (Valores a receber)
  createLoan: (payload: {
    account_id: string;
    borrower_name: string;
    borrower_contact?: string;
    principal_amount: number;
    loan_date: string;
    expected_return_date: string;
    description?: string;
    notes?: string;
    reminder_enabled?: boolean;
    reminder_days_before?: number;
    reminder_on_due_date?: boolean;
    reminder_when_overdue?: boolean;
    idempotency_key?: string;
  }) => Promise<void>;
  updateLoanDetails: (
    loanId: string,
    payload: {
      borrower_name: string;
      borrower_contact?: string;
      expected_return_date: string;
      description?: string;
      notes?: string;
      reminder_enabled: boolean;
      reminder_days_before: number;
      reminder_on_due_date: boolean;
      reminder_when_overdue: boolean;
      is_closed?: boolean;
    }
  ) => Promise<void>;
  recordLoanRepayment: (payload: {
    loan_id: string;
    account_id: string;
    amount: number;
    repayment_date: string;
    notes?: string;
    confirm_overpay?: boolean;
    idempotency_key?: string;
  }) => Promise<void>;
  syncLoanNotifications: () => Promise<void>;

  // Notificações, Definições & Backups
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  createBackup: (backupType?: 'manual' | 'auto', notes?: string) => Promise<BackupRecord>;
  restoreBackup: (backupId: string, confirmOverwrite: boolean) => Promise<void>;
}

const FinanceContext = createContext<FinanceContextValue | undefined>(undefined);

const EMPTY_TITHE: TitheSummary = {
  user_id: '',
  total_reserved: 0,
  total_paid: 0,
  total_pending: 0,
  tithe_credit: 0,
};

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export const FinanceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { setTheme } = useTheme();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [allAccounts, setAllAccounts] = useState<AccountBalance[]>([]);
  const [allCategories, setAllCategories] = useState<TransactionCategory[]>([]);

  const accounts = useMemo(
    () => allAccounts.filter((a) => !a.is_deleted && !a.deleted_at && a.is_active),
    [allAccounts]
  );
  const categories = useMemo(
    () => allCategories.filter((c) => c.is_active),
    [allCategories]
  );
  const [savingsCategories, setSavingsCategories] = useState<SavingsCategory[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [feeRules, setFeeRules] = useState<TransferFeeRule[]>([]);
  const [titheSummary, setTitheSummary] = useState<TitheSummary>(EMPTY_TITHE);
  const [titheReservations, setTitheReservations] = useState<TitheReservation[]>([]);
  const [tithePayments, setTithePayments] = useState<TithePayment[]>([]);
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoalSummary[]>([]);
  const [savingsGoalAccounts, setSavingsGoalAccounts] = useState<SavingsGoalAccountAllocation[]>([]);
  const [savingsAllocations, setSavingsAllocations] = useState<SavingsAllocation[]>([]);
  const [otherReserveBalances, setOtherReserveBalances] = useState<OtherReserveBalance[]>([]);
  const [otherReserveAllocations, setOtherReserveAllocations] = useState<OtherReserveAllocation[]>([]);
  const [loans, setLoans] = useState<LoanSummary[]>([]);
  const [loanRepayments, setLoanRepayments] = useState<LoanRepayment[]>([]);
  const [distributionTemplates, setDistributionTemplates] = useState<IncomeDistributionTemplate[]>([]);
  const [incomeDistributions, setIncomeDistributions] = useState<IncomeDistribution[]>([]);
  const [commitments, setCommitments] = useState<FinancialCommitment[]>([]);
  const [plannedExpenses, setPlannedExpenses] = useState<PlannedMonthlyExpense[]>([]);
  const [plannedExpensePayments, setPlannedExpensePayments] = useState<PlannedExpensePayment[]>([]);
  const [monthlyBudgets, setMonthlyBudgets] = useState<MonthlyBudget[]>([]);
  const [budgetCategories, setBudgetCategories] = useState<BudgetCategory[]>([]);
  const [financialPlans, setFinancialPlans] = useState<FinancialPlan[]>([]);
  const [recurringTransactions, setRecurringTransactions] = useState<RecurringTransaction[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);

  const fetchAllData = useCallback(
    async (isInitial = false) => {
      if (!user) {
        setLoading(false);
        return;
      }
      if (isInitial) setLoading(true);
      else setRefreshing(true);
      setError(null);

      try {
        try {
          await supabase.rpc('sync_loan_notifications');
        } catch {
          // Sincronização silenciosa de lembretes
        }

        const [
          accRes,
          catRes,
          savCatRes,
          txRes,
          trRes,
          rulesRes,
          titheSumRes,
          titheResvRes,
          tithePayRes,
          goalsRes,
          goalAccRes,
          allocRes,
          otherBalRes,
          otherAllocRes,
          loansRes,
          loanRepRes,
          distTplRes,
          incDistRes,
          commitmentsRes,
          plannedExpRes,
          plannedPayRes,
          budgetsRes,
          budgetCatsRes,
          plansRes,
          recRes,
          notifRes,
          auditRes,
          backupsRes,
          settingsRes,
        ] = await Promise.all([
          supabase.from('v_account_balances').select('*').order('sort_order').order('name'),
          supabase.from('transaction_categories').select('*').order('type').order('name'),
          supabase.from('savings_categories').select('*').order('name'),
          supabase.from('transactions').select('*').order('transaction_date', { ascending: false }).order('created_at', { ascending: false }),
          supabase.from('transfers').select('*').order('transfer_date', { ascending: false }).order('created_at', { ascending: false }),
          supabase.from('transfer_fee_rules').select('*').order('name'),
          supabase.from('v_tithe_summary').select('*').maybeSingle(),
          supabase.from('tithe_reservations').select('*').order('created_at', { ascending: false }),
          supabase.from('tithe_payments').select('*').order('payment_date', { ascending: false }).order('created_at', { ascending: false }),
          supabase.from('v_savings_goals_summary').select('*').order('created_at'),
          supabase.from('v_savings_goal_accounts').select('*'),
          supabase.from('savings_allocations').select('*').order('allocation_date', { ascending: false }).order('created_at', { ascending: false }),
          supabase.from('v_other_reserve_balances').select('*'),
          supabase.from('other_reserve_allocations').select('*').order('allocation_date', { ascending: false }).order('created_at', { ascending: false }),
          supabase.from('v_loans_summary').select('*').order('expected_return_date', { ascending: true }).order('created_at', { ascending: false }),
          supabase.from('loan_repayments').select('*').order('repayment_date', { ascending: false }).order('created_at', { ascending: false }),
          supabase.from('income_distribution_templates').select('*').order('name'),
          supabase.from('income_distributions').select('*').order('created_at', { ascending: false }),
          supabase.from('financial_commitments').select('*').order('due_date'),
          supabase.from('v_planned_monthly_expenses').select('*').order('due_date'),
          supabase.from('planned_expense_payments').select('*').order('payment_date', { ascending: false }),
          supabase.from('monthly_budgets').select('*').order('year', { ascending: false }).order('month', { ascending: false }),
          supabase.from('budget_categories').select('*'),
          supabase.from('financial_plans').select('*').order('year', { ascending: false }).order('month', { ascending: false }),
          supabase.from('recurring_transactions').select('*').order('next_due_date'),
          supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100),
          supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(150),
          supabase.from('backup_records').select('*').order('created_at', { ascending: false }).limit(30),
          supabase.from('user_settings').select('*').maybeSingle(),
        ]);

        if (accRes.error) throw accRes.error;

        setAllAccounts(
          (accRes.data ?? []).map((r) => ({
            ...r,
            is_reserve_wallet: Boolean(r.is_reserve_wallet),
            reserve_purpose: r.reserve_purpose || 'none',
            deleted_at: r.deleted_at ?? null,
            is_deleted: Boolean(r.is_deleted || r.deleted_at),
            initial_balance: num(r.initial_balance),
            total_income: num(r.total_income),
            total_expenses: num(r.total_expenses),
            total_transfer_fees: num(r.total_transfer_fees),
            total_tithe_paid_out: num(r.total_tithe_paid_out),
            total_transfers_in: num(r.total_transfers_in),
            total_transfers_out: num(r.total_transfers_out),
            total_loan_disbursements: num(r.total_loan_disbursements),
            total_loan_repayments: num(r.total_loan_repayments),
            real_balance: num(r.real_balance),
            tithe_reserved: num(r.tithe_reserved),
            savings_reserved: num(r.savings_reserved),
            other_reserved: num(r.other_reserved),
            available_balance: num(r.available_balance),
          }))
        );

        setLoans(
          (loansRes.data ?? []).map((r) => ({
            ...r,
            principal_amount: num(r.principal_amount),
            returned_amount: num(r.returned_amount),
            remaining_amount: num(r.remaining_amount),
            progress_percent: num(r.progress_percent),
            repayment_count: Number(r.repayment_count ?? 0),
            reminder_days_before: Number(r.reminder_days_before ?? 3),
          })) as LoanSummary[]
        );
        setLoanRepayments(
          (loanRepRes.data ?? []).map((r) => ({
            ...r,
            amount: num(r.amount),
          })) as LoanRepayment[]
        );

        setAllCategories((catRes.data ?? []) as TransactionCategory[]);
        setSavingsCategories((savCatRes.data ?? []) as SavingsCategory[]);
        setTransactions(
          (txRes.data ?? []).map((r) => ({ ...r, amount: num(r.amount) })) as TransactionRecord[]
        );
        setTransfers(
          (trRes.data ?? []).map((r) => ({
            ...r,
            amount: num(r.amount),
            fee_amount: num(r.fee_amount),
            total_debited: num(r.total_debited),
            net_received: num(r.net_received),
            tithe_reserve_transferred: num(r.tithe_reserve_transferred),
            savings_reserve_transferred: num(r.savings_reserve_transferred),
            other_reserve_transferred: num(r.other_reserve_transferred),
            fee_reserve_source: r.fee_reserve_source || 'available',
            fee_savings_goal_id: r.fee_savings_goal_id || null,
            transfer_purpose: r.transfer_purpose || 'normal',
            savings_goal_id: r.savings_goal_id || null,
            other_reserve_name: r.other_reserve_name || '',
          })) as TransferRecord[]
        );
        setFeeRules(
          (rulesRes.data ?? []).map((r) => ({
            ...r,
            min_amount: num(r.min_amount),
            max_amount: r.max_amount !== null ? num(r.max_amount) : null,
            fixed_fee: num(r.fixed_fee),
            percentage_fee: num(r.percentage_fee),
          })) as TransferFeeRule[]
        );

        if (titheSumRes.data) {
          setTitheSummary({
            user_id: titheSumRes.data.user_id,
            total_reserved: num(titheSumRes.data.total_reserved),
            total_paid: num(titheSumRes.data.total_paid),
            total_pending: num(titheSumRes.data.total_pending),
            tithe_credit: num(titheSumRes.data.tithe_credit),
          });
        } else {
          setTitheSummary(EMPTY_TITHE);
        }

        setTitheReservations(
          (titheResvRes.data ?? []).map((r) => ({
            ...r,
            base_amount: num(r.base_amount),
            tithe_rate: num(r.tithe_rate),
            reserved_amount: num(r.reserved_amount),
          })) as TitheReservation[]
        );
        setTithePayments(
          (tithePayRes.data ?? []).map((r) => ({
            ...r,
            amount: num(r.amount),
            fee_amount: num(r.fee_amount),
            fee_mode: (r.fee_mode ?? 'additional') as FeeMode,
            fee_transaction_id: r.fee_transaction_id ?? null,
          })) as TithePayment[]
        );
        setSavingsGoals(
          (goalsRes.data ?? []).map((r) => ({
            ...r,
            target_amount: num(r.target_amount),
            accumulated_amount: num(r.accumulated_amount),
            remaining_amount: num(r.remaining_amount ?? Math.max(0, num(r.target_amount) - num(r.accumulated_amount))),
            progress_percent: num(r.progress_percent),
            category: r.category || 'Objectivos pessoais',
            start_date: r.start_date || r.created_at?.slice(0, 10) || '',
            status: r.status || 'active',
            default_account_id: r.default_account_id || null,
            planned_monthly_contribution: num(r.planned_monthly_contribution),
            current_month_contributed: num(r.current_month_contributed),
          })) as SavingsGoalSummary[]
        );
        setSavingsGoalAccounts(
          (goalAccRes.data ?? []).map((r) => ({
            ...r,
            reserved_amount: num(r.reserved_amount),
          })) as SavingsGoalAccountAllocation[]
        );
        setSavingsAllocations(
          (allocRes.data ?? []).map((r) => ({ ...r, amount: num(r.amount) })) as SavingsAllocation[]
        );
        setOtherReserveBalances(
          (otherBalRes.data ?? []).map((r) => ({
            ...r,
            reserved_amount: num(r.reserved_amount),
          })) as OtherReserveBalance[]
        );
        setOtherReserveAllocations(
          (otherAllocRes.data ?? []).map((r) => ({ ...r, amount: num(r.amount) })) as OtherReserveAllocation[]
        );
        setDistributionTemplates(
          (distTplRes.data ?? []).map((r) => ({
            ...r,
            tithe_value: num(r.tithe_value),
            expenses_value: num(r.expenses_value),
            savings_value: num(r.savings_value),
            investments_value: num(r.investments_value),
            free_value: num(r.free_value),
          })) as IncomeDistributionTemplate[]
        );
        setIncomeDistributions(
          (incDistRes.data ?? []).map((r) => ({
            ...r,
            income_amount: num(r.income_amount),
            tithe_planned: num(r.tithe_planned),
            expenses_planned: num(r.expenses_planned),
            savings_planned: num(r.savings_planned),
            investments_planned: num(r.investments_planned),
            free_planned: num(r.free_planned),
          })) as IncomeDistribution[]
        );
        setCommitments(
          (commitmentsRes.data ?? []).map((r) => ({
            ...r,
            expected_amount: num(r.expected_amount),
          })) as FinancialCommitment[]
        );
        setPlannedExpenses(
          (plannedExpRes.data ?? []).map((r) => ({
            ...r,
            expected_amount: num(r.expected_amount),
            paid_amount: num(r.paid_amount),
            remaining_amount: num(r.remaining_amount),
            payment_count: Number(r.payment_count ?? 0),
          })) as PlannedMonthlyExpense[]
        );
        setPlannedExpensePayments(
          (plannedPayRes.data ?? []).map((r) => ({
            ...r,
            amount: num(r.amount),
          })) as PlannedExpensePayment[]
        );
        setMonthlyBudgets(
          (budgetsRes.data ?? []).map((r) => ({
            ...r,
            total_limit: num(r.total_limit),
          })) as MonthlyBudget[]
        );
        setBudgetCategories(
          (budgetCatsRes.data ?? []).map((r) => ({
            ...r,
            limit_amount: num(r.limit_amount),
          })) as BudgetCategory[]
        );
        setFinancialPlans(
          (plansRes.data ?? []).map((r) => ({
            ...r,
            expected_income: num(r.expected_income),
            planned_tithe: num(r.planned_tithe),
            planned_savings: num(r.planned_savings),
            planned_investments: num(r.planned_investments),
            planned_expenses: num(r.planned_expenses),
            planned_free: num(r.planned_free),
          })) as FinancialPlan[]
        );
        setRecurringTransactions(
          (recRes.data ?? []).map((r) => ({ ...r, amount: num(r.amount) })) as RecurringTransaction[]
        );
        setNotifications((notifRes.data ?? []) as NotificationItem[]);
        setAuditLogs((auditRes.data ?? []) as AuditLog[]);
        setBackups((backupsRes.data ?? []) as BackupRecord[]);

        if (settingsRes.data) {
          const parsedSettings: UserSettings = {
            ...settingsRes.data,
            default_tithe_rate: num(settingsRes.data.default_tithe_rate),
            default_savings_reserve_account_id: settingsRes.data.default_savings_reserve_account_id || null,
            default_tithe_reserve_account_id: settingsRes.data.default_tithe_reserve_account_id || null,
            next_expected_income_date: settingsRes.data.next_expected_income_date || null,
            next_expected_income_amount: num(settingsRes.data.next_expected_income_amount),
            commitment_reminder_days: Number(settingsRes.data.commitment_reminder_days ?? 3),
            low_balance_threshold: num(settingsRes.data.low_balance_threshold),
            unusual_expense_multiplier: num(settingsRes.data.unusual_expense_multiplier),
          };
          setSettings(parsedSettings);
          if (isInitial && parsedSettings.theme) {
            setTheme(parsedSettings.theme);
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao carregar dados financeiros.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user, setTheme]
  );

  const clearAllState = useCallback(() => {
    setAllAccounts([]);
    setAllCategories([]);
    setSavingsCategories([]);
    setTransactions([]);
    setTransfers([]);
    setFeeRules([]);
    setTitheSummary(EMPTY_TITHE);
    setTitheReservations([]);
    setTithePayments([]);
    setSavingsGoals([]);
    setSavingsGoalAccounts([]);
    setSavingsAllocations([]);
    setOtherReserveBalances([]);
    setOtherReserveAllocations([]);
    setLoans([]);
    setLoanRepayments([]);
    setDistributionTemplates([]);
    setIncomeDistributions([]);
    setCommitments([]);
    setPlannedExpenses([]);
    setPlannedExpensePayments([]);
    setMonthlyBudgets([]);
    setBudgetCategories([]);
    setFinancialPlans([]);
    setRecurringTransactions([]);
    setNotifications([]);
    setAuditLogs([]);
    setBackups([]);
    setSettings(null);
    setError(null);
  }, []);

  useEffect(() => {
    clearAllState();
    if (user) {
      fetchAllData(true);
    } else {
      setLoading(false);
    }
  }, [user?.id, clearAllState, fetchAllData]);

  const refreshAll = useCallback(async () => {
    await fetchAllData(false);
  }, [fetchAllData]);

  // --- CONTAS ---
  const createAccount = async (payload: {
    name: string;
    account_type: AccountType;
    initial_balance: number;
    color?: string;
    is_reserve_wallet?: boolean;
    reserve_purpose?: ReservePurpose;
  }) => {
    if (!user) throw new Error('Sessão inválida.');
    const { data, error: err } = await supabase
      .from('financial_accounts')
      .insert({
        user_id: user.id,
        name: payload.name.trim(),
        account_type: payload.account_type,
        initial_balance: payload.initial_balance,
        color: payload.color || '#1e3a5f',
        icon:
          payload.account_type === 'cash'
            ? 'banknote'
            : payload.account_type === 'mobile_wallet'
            ? 'smartphone'
            : 'landmark',
        is_reserve_wallet: payload.is_reserve_wallet ?? false,
        reserve_purpose: payload.reserve_purpose ?? 'none',
        sort_order: accounts.length + 1,
      })
      .select('id')
      .single();
    if (err) throw new Error(err.message);
    await refreshAll();
    return (data?.id as string) ?? undefined;
  };

  const updateAccount = async (
    id: string,
    payload: Partial<{
      name: string;
      account_type: AccountType;
      initial_balance: number;
      color: string;
      is_active: boolean;
      is_reserve_wallet: boolean;
      reserve_purpose: ReservePurpose;
    }>
  ) => {
    const { error: err } = await supabase.from('financial_accounts').update(payload).eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const deleteAccount = async (accountId: string) => {
    const { error: err } = await supabase.rpc('delete_financial_account', {
      p_account_id: accountId,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const updateInitialBalancesBatch = async (updates: Array<{ id: string; initial_balance: number }>) => {
    await Promise.all(
      updates.map(async (u) => {
        const { error: err } = await supabase
          .from('financial_accounts')
          .update({ initial_balance: u.initial_balance })
          .eq('id', u.id);
        if (err) throw new Error(err.message);
      })
    );
    await refreshAll();
  };

  // --- CATEGORIAS ---
  const createCategory = async (payload: { name: string; type: 'income' | 'expense'; color?: string }) => {
    if (!user) throw new Error('Sessão inválida.');
    const { data, error: err } = await supabase
      .from('transaction_categories')
      .insert({
        user_id: user.id,
        name: payload.name.trim(),
        type: payload.type,
        color: payload.color || (payload.type === 'income' ? '#15803d' : '#1e4478'),
      })
      .select()
      .single();
    if (err) throw new Error(err.message);
    await refreshAll();
    return data as TransactionCategory;
  };

  const updateCategory = async (id: string, payload: { name: string; color?: string }) => {
    const { error: err } = await supabase
      .from('transaction_categories')
      .update({ name: payload.name.trim(), color: payload.color })
      .eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const deleteCategory = async (id: string) => {
    const { error: err } = await supabase.from('transaction_categories').delete().eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const createSavingsCategory = async (payload: { name: string; color?: string }) => {
    if (!user) throw new Error('Sessão inválida.');
    const { data, error: err } = await supabase
      .from('savings_categories')
      .insert({
        user_id: user.id,
        name: payload.name.trim(),
        color: payload.color || '#0f766e',
      })
      .select()
      .single();
    if (err) throw new Error(err.message);
    await refreshAll();
    return data as SavingsCategory;
  };

  const deleteSavingsCategory = async (id: string) => {
    const { error: err } = await supabase.from('savings_categories').delete().eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  // --- MOVIMENTAÇÕES ---
  const createIncome = async (payload: {
    account_id: string;
    category_id: string | null;
    amount: number;
    description: string;
    transaction_date: string;
    notes?: string;
    apply_tithe: boolean;
  }) => {
    const { data, error: err } = await supabase.rpc('create_income_transaction', {
      p_account_id: payload.account_id,
      p_category_id: payload.category_id,
      p_amount: payload.amount,
      p_description: payload.description,
      p_transaction_date: payload.transaction_date,
      p_notes: payload.notes ?? '',
      p_apply_tithe: payload.apply_tithe,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
    return {
      transaction_id: (data?.transaction?.id as string) ?? '',
      tithe_reserved: num(data?.tithe_reserved),
      available_added: num(data?.available_added),
    };
  };

  const updateIncome = async (payload: {
    transaction_id: string;
    account_id: string;
    category_id: string | null;
    amount: number;
    description: string;
    transaction_date: string;
    notes?: string;
    apply_tithe: boolean;
  }) => {
    const { data, error: err } = await supabase.rpc('update_income_transaction', {
      p_transaction_id: payload.transaction_id,
      p_account_id: payload.account_id,
      p_category_id: payload.category_id,
      p_amount: payload.amount,
      p_description: payload.description,
      p_transaction_date: payload.transaction_date,
      p_notes: payload.notes ?? '',
      p_apply_tithe: payload.apply_tithe,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
    return {
      tithe_reconciliation_warning: Boolean(data?.tithe_reconciliation_warning),
      tithe_credit: num(data?.tithe_credit),
    };
  };

  const createExpense = async (payload: {
    account_id: string;
    category_id: string | null;
    amount: number;
    description: string;
    transaction_date: string;
    notes?: string;
  }) => {
    if (!payload.category_id) {
      throw new Error('Seleccione uma categoria para continuar.');
    }
    const { error: err } = await supabase.rpc('create_expense_transaction', {
      p_account_id: payload.account_id,
      p_category_id: payload.category_id,
      p_amount: payload.amount,
      p_description: payload.description,
      p_transaction_date: payload.transaction_date,
      p_notes: payload.notes ?? '',
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const updateExpense = async (payload: {
    transaction_id: string;
    account_id: string;
    category_id: string | null;
    amount: number;
    description: string;
    transaction_date: string;
    notes?: string;
  }) => {
    if (!payload.category_id) {
      throw new Error('Seleccione uma categoria para continuar.');
    }
    const { error: err } = await supabase.rpc('update_expense_transaction', {
      p_transaction_id: payload.transaction_id,
      p_account_id: payload.account_id,
      p_category_id: payload.category_id,
      p_amount: payload.amount,
      p_description: payload.description,
      p_transaction_date: payload.transaction_date,
      p_notes: payload.notes ?? '',
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const deleteTransaction = async (transactionId: string, reconcileTithe = false) => {
    const { data, error: err } = await supabase.rpc('delete_transaction_safe', {
      p_transaction_id: transactionId,
      p_reconcile_tithe: reconcileTithe,
    });
    if (err) throw new Error(err.message);
    if (data?.ok) {
      await refreshAll();
    }
    return data as {
      ok: boolean;
      reconciliation_required?: boolean;
      overpaid_amount?: number;
      message?: string;
    };
  };

  // --- TRANSFERÊNCIAS & TAXAS ---
  const createTransfer = async (payload: {
    from_account_id: string;
    to_account_id: string;
    amount: number;
    fee_amount: number;
    fee_mode: FeeMode;
    fee_rule_id?: string | null;
    tithe_reserve_transferred?: number;
    savings_moves?: Array<{ goal_id: string; amount: number }>;
    fee_reserve_source?: FeeReserveSource;
    fee_savings_goal_id?: string | null;
    transfer_purpose?: TransferPurpose;
    savings_goal_id?: string | null;
    other_reserve_name?: string;
    other_reserve_moves?: Array<{ reserve_name: string; amount: number }>;
    idempotency_key?: string;
    transfer_date: string;
    description?: string;
    notes?: string;
  }) => {
    const { error: err } = await supabase.rpc('create_transfer', {
      p_from_account_id: payload.from_account_id,
      p_to_account_id: payload.to_account_id,
      p_amount: payload.amount,
      p_fee_amount: payload.fee_amount,
      p_fee_mode: payload.fee_mode,
      p_fee_rule_id: payload.fee_rule_id ?? null,
      p_tithe_reserve_transferred: payload.tithe_reserve_transferred ?? 0,
      p_transfer_date: payload.transfer_date,
      p_description: payload.description ?? '',
      p_notes: payload.notes ?? '',
      p_savings_moves: payload.savings_moves ?? [],
      p_fee_reserve_source: payload.fee_reserve_source ?? 'available',
      p_fee_savings_goal_id: payload.fee_savings_goal_id ?? null,
      p_transfer_purpose: payload.transfer_purpose ?? 'normal',
      p_savings_goal_id: payload.savings_goal_id ?? null,
      p_other_reserve_name: payload.other_reserve_name ?? '',
      p_other_reserve_moves: payload.other_reserve_moves ?? [],
      p_idempotency_key: payload.idempotency_key ?? null,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const deleteTransfer = async (transferId: string) => {
    const { error: err } = await supabase.rpc('delete_transfer', {
      p_transfer_id: transferId,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const saveFeeRule = async (payload: {
    id?: string;
    name: string;
    from_account_id: string | null;
    to_account_id: string | null;
    from_account_type: AccountType | null;
    to_account_type: AccountType | null;
    min_amount: number;
    max_amount: number | null;
    fee_type: FeeRuleType;
    fixed_fee: number;
    percentage_fee: number;
    default_fee_mode: FeeMode;
    is_active: boolean;
  }) => {
    if (!user) throw new Error('Sessão inválida.');
    const row = {
      user_id: user.id,
      name: payload.name.trim(),
      from_account_id: payload.from_account_id || null,
      to_account_id: payload.to_account_id || null,
      from_account_type: payload.from_account_type || null,
      to_account_type: payload.to_account_type || null,
      min_amount: payload.min_amount,
      max_amount: payload.max_amount,
      fee_type: payload.fee_type,
      fixed_fee: payload.fixed_fee,
      percentage_fee: payload.percentage_fee,
      default_fee_mode: payload.default_fee_mode,
      is_active: payload.is_active,
    };
    const { error: err } = payload.id
      ? await supabase.from('transfer_fee_rules').update(row).eq('id', payload.id)
      : await supabase.from('transfer_fee_rules').insert(row);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const deleteFeeRule = async (id: string) => {
    const { error: err } = await supabase.from('transfer_fee_rules').delete().eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  // --- DÍZIMO ---
  const createTithePayment = async (payload: {
    account_id: string;
    reserve_account_id?: string | null;
    amount: number;
    fee_amount?: number;
    fee_mode?: FeeMode;
    payment_date: string;
    notes?: string;
  }) => {
    const { error: err } = await supabase.rpc('create_tithe_payment', {
      p_account_id: payload.account_id,
      p_amount: payload.amount,
      p_payment_date: payload.payment_date,
      p_notes: payload.notes ?? '',
      p_reserve_account_id: payload.reserve_account_id ?? null,
      p_fee_amount: payload.fee_amount ?? 0,
      p_fee_mode: payload.fee_mode ?? 'additional',
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const deleteTithePayment = async (paymentId: string) => {
    const { error: err } = await supabase.rpc('delete_tithe_payment', {
      p_payment_id: paymentId,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  // --- POUPANÇAS E OUTRAS RESERVAS ---
  const createSavingsGoal = async (payload: {
    name: string;
    category?: string;
    start_date?: string;
    status?: SavingsGoalStatus;
    target_amount: number;
    target_date?: string | null;
    default_account_id?: string | null;
    planned_monthly_contribution?: number;
    description?: string;
    color?: string;
  }) => {
    if (!user) throw new Error('Sessão inválida.');
    const { data, error: err } = await supabase
      .from('savings_goals')
      .insert({
        user_id: user.id,
        name: payload.name.trim(),
        category: payload.category || 'Objectivos pessoais',
        start_date: payload.start_date || new Date().toISOString().slice(0, 10),
        status: payload.status || 'active',
        target_amount: payload.target_amount,
        target_date: payload.target_date || null,
        default_account_id: payload.default_account_id || null,
        planned_monthly_contribution: payload.planned_monthly_contribution ?? 0,
        description: payload.description ?? '',
        color: payload.color || '#0f766e',
      })
      .select()
      .single();
    if (err) throw new Error(err.message);
    await refreshAll();
    return (data?.id as string) ?? undefined;
  };

  const updateSavingsGoal = async (
    id: string,
    payload: Partial<{
      name: string;
      category: string;
      start_date: string;
      status: SavingsGoalStatus;
      target_amount: number;
      target_date: string | null;
      default_account_id: string | null;
      planned_monthly_contribution: number;
      description: string;
      color: string;
    }>
  ) => {
    const { error: err } = await supabase.from('savings_goals').update(payload).eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const deleteSavingsGoal = async (id: string) => {
    const { error: err } = await supabase.from('savings_goals').delete().eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const recordSavingsAllocation = async (payload: {
    goal_id: string;
    account_id: string;
    allocation_type: 'deposit' | 'withdrawal';
    amount: number;
    allocation_date: string;
    notes?: string;
    idempotency_key?: string;
  }) => {
    const { error: err } = await supabase.rpc('record_savings_allocation', {
      p_goal_id: payload.goal_id,
      p_account_id: payload.account_id,
      p_allocation_type: payload.allocation_type,
      p_amount: payload.amount,
      p_allocation_date: payload.allocation_date,
      p_notes: payload.notes ?? '',
      p_idempotency_key: payload.idempotency_key ?? null,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const withdrawSavingsWithTransfer = async (payload: {
    goal_id: string;
    from_account_id: string;
    to_account_id: string;
    amount: number;
    fee_amount?: number;
    fee_mode?: FeeMode;
    fee_rule_id?: string | null;
    fee_reserve_source?: 'available' | 'savings';
    withdrawal_date: string;
    notes?: string;
    idempotency_key?: string;
  }) => {
    const { error: err } = await supabase.rpc('withdraw_savings_with_transfer', {
      p_goal_id: payload.goal_id,
      p_from_account_id: payload.from_account_id,
      p_to_account_id: payload.to_account_id,
      p_amount: payload.amount,
      p_fee_amount: payload.fee_amount ?? 0,
      p_fee_mode: payload.fee_mode ?? 'additional',
      p_fee_rule_id: payload.fee_rule_id ?? null,
      p_fee_reserve_source: payload.fee_reserve_source ?? 'available',
      p_withdrawal_date: payload.withdrawal_date,
      p_notes: payload.notes ?? '',
      p_idempotency_key: payload.idempotency_key ?? null,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const updateSavingsAllocation = async (payload: {
    allocation_id: string;
    account_id: string;
    amount: number;
    allocation_date: string;
    notes?: string;
  }) => {
    const { error: err } = await supabase.rpc('update_savings_allocation', {
      p_allocation_id: payload.allocation_id,
      p_account_id: payload.account_id,
      p_amount: payload.amount,
      p_allocation_date: payload.allocation_date,
      p_notes: payload.notes ?? '',
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const deleteSavingsAllocation = async (allocationId: string) => {
    const { error: err } = await supabase.rpc('delete_savings_allocation', {
      p_allocation_id: allocationId,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const recordOtherReserveAllocation = async (payload: {
    account_id: string;
    reserve_name: string;
    allocation_type: 'deposit' | 'withdrawal';
    amount: number;
    allocation_date: string;
    notes?: string;
    idempotency_key?: string;
  }) => {
    const { error: err } = await supabase.rpc('record_other_reserve_allocation', {
      p_account_id: payload.account_id,
      p_reserve_name: payload.reserve_name,
      p_allocation_type: payload.allocation_type,
      p_amount: payload.amount,
      p_allocation_date: payload.allocation_date,
      p_notes: payload.notes ?? '',
      p_idempotency_key: payload.idempotency_key ?? null,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  // --- ORÇAMENTOS ---
  const saveBudgetCategoryLimit = async (payload: {
    year: number;
    month: number;
    category_id: string;
    limit_amount: number;
  }) => {
    if (!user) throw new Error('Sessão inválida.');
    // Garantir registo monthly_budgets para o mês
    let budget = monthlyBudgets.find((b) => b.year === payload.year && b.month === payload.month);
    let budgetId = budget?.id;

    if (!budgetId) {
      const { data: created, error: bErr } = await supabase
        .from('monthly_budgets')
        .upsert(
          { user_id: user.id, year: payload.year, month: payload.month, total_limit: 0 },
          { onConflict: 'user_id,year,month' }
        )
        .select()
        .single();
      if (bErr) throw new Error(bErr.message);
      budgetId = created.id;
    }

    const { error: bcErr } = await supabase.from('budget_categories').upsert(
      {
        user_id: user.id,
        monthly_budget_id: budgetId,
        category_id: payload.category_id,
        limit_amount: payload.limit_amount,
        alert_80_sent: false,
        alert_100_sent: false,
        alert_exceeded_sent: false,
      },
      { onConflict: 'monthly_budget_id,category_id' }
    );
    if (bcErr) throw new Error(bcErr.message);
    await refreshAll();
  };

  const deleteBudgetCategory = async (id: string) => {
    const { error: err } = await supabase.from('budget_categories').delete().eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  // --- PLANEAMENTO ---
  const saveFinancialPlan = async (payload: {
    year: number;
    month: number;
    expected_income: number;
    planned_tithe: number;
    planned_savings: number;
    planned_investments?: number;
    planned_expenses: number;
    planned_free?: number;
    notes?: string;
  }) => {
    if (!user) throw new Error('Sessão inválida.');
    const { error: err } = await supabase.from('financial_plans').upsert(
      {
        user_id: user.id,
        year: payload.year,
        month: payload.month,
        expected_income: payload.expected_income,
        planned_tithe: payload.planned_tithe,
        planned_savings: payload.planned_savings,
        planned_investments: payload.planned_investments ?? 0,
        planned_expenses: payload.planned_expenses,
        planned_free: payload.planned_free ?? 0,
        notes: payload.notes ?? '',
      },
      { onConflict: 'user_id,year,month' }
    );
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  // --- MODELOS E DISTRIBUIÇÕES DE ENTRADAS ---
  const saveDistributionTemplate = async (payload: {
    id?: string;
    name: string;
    mode: DistributionMode;
    tithe_value: number;
    expenses_value: number;
    savings_value: number;
    investments_value: number;
    free_value: number;
    is_default?: boolean;
  }) => {
    if (!user) throw new Error('Sessão inválida.');
    const row = {
      user_id: user.id,
      name: payload.name.trim(),
      mode: payload.mode,
      tithe_value: payload.tithe_value,
      expenses_value: payload.expenses_value,
      savings_value: payload.savings_value,
      investments_value: payload.investments_value,
      free_value: payload.free_value,
      is_default: Boolean(payload.is_default),
    };
    if (payload.is_default) {
      await supabase
        .from('income_distribution_templates')
        .update({ is_default: false })
        .eq('user_id', user.id);
    }
    const { error: err } = payload.id
      ? await supabase.from('income_distribution_templates').update(row).eq('id', payload.id)
      : await supabase.from('income_distribution_templates').insert(row);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const deleteDistributionTemplate = async (id: string) => {
    const { error: err } = await supabase
      .from('income_distribution_templates')
      .delete()
      .eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const saveIncomeDistribution = async (payload: {
    transaction_id: string;
    template_id?: string | null;
    tithe_planned: number;
    expenses_planned: number;
    savings_planned: number;
    investments_planned: number;
    free_planned: number;
    notes?: string;
  }) => {
    const { error: err } = await supabase.rpc('save_income_distribution', {
      p_transaction_id: payload.transaction_id,
      p_template_id: payload.template_id ?? null,
      p_tithe_planned: payload.tithe_planned,
      p_expenses_planned: payload.expenses_planned,
      p_savings_planned: payload.savings_planned,
      p_investments_planned: payload.investments_planned,
      p_free_planned: payload.free_planned,
      p_notes: payload.notes ?? '',
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  // --- COMPROMISSOS FINANCEIROS ---
  const createCommitment = async (payload: {
    name: string;
    expected_amount: number;
    category_id: string | null;
    due_date: string;
    frequency: CommitmentFrequency;
    custom_interval_days?: number | null;
    account_id?: string | null;
    notes?: string;
  }) => {
    if (!user) throw new Error('Sessão inválida.');
    const { data, error: err } = await supabase
      .from('financial_commitments')
      .insert({
        user_id: user.id,
        name: payload.name.trim(),
        expected_amount: payload.expected_amount,
        category_id: payload.category_id,
        due_date: payload.due_date,
        frequency: payload.frequency,
        custom_interval_days: payload.frequency === 'custom' ? payload.custom_interval_days ?? 30 : null,
        account_id: payload.account_id || null,
        status: 'pending',
        notes: payload.notes ?? '',
      })
      .select('id')
      .single();
    if (err) throw new Error(err.message);
    await refreshAll();
    return (data?.id as string) ?? undefined;
  };

  const updateCommitment = async (
    id: string,
    payload: Partial<{
      name: string;
      expected_amount: number;
      category_id: string | null;
      due_date: string;
      frequency: CommitmentFrequency;
      custom_interval_days: number | null;
      account_id: string | null;
      status: CommitmentStatus;
      notes: string;
      is_active: boolean;
    }>
  ) => {
    const { error: err } = await supabase.from('financial_commitments').update(payload).eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const deleteCommitment = async (id: string) => {
    const { error: err } = await supabase.from('financial_commitments').delete().eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const sendCommitmentToPlannedExpenses = async (payload: {
    commitment: FinancialCommitment;
    year: number;
    month: number;
    due_date: string;
  }) => {
    if (!user) throw new Error('Sessão inválida.');
    const exists = plannedExpenses.find(
      (p) =>
        p.year === payload.year &&
        p.month === payload.month &&
        p.commitment_id === payload.commitment.id
    );
    if (exists) {
      throw new Error('Este compromisso já foi enviado para as Despesas deste mês.');
    }
    const { error: err } = await supabase.from('planned_monthly_expenses').insert({
      user_id: user.id,
      year: payload.year,
      month: payload.month,
      commitment_id: payload.commitment.id,
      name: payload.commitment.name,
      expected_amount: payload.commitment.expected_amount,
      category_id: payload.commitment.category_id,
      due_date: payload.due_date,
      planned_account_id: payload.commitment.account_id,
      is_recurring: payload.commitment.frequency !== 'once',
      recurrence_frequency:
        payload.commitment.frequency === 'weekly'
          ? 'weekly'
          : payload.commitment.frequency === 'annual'
          ? 'annual'
          : payload.commitment.frequency === 'once'
          ? 'once'
          : 'monthly',
      status: 'pending',
      notes: payload.commitment.notes,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  // --- DESPESAS DO MÊS ---
  const createPlannedExpense = async (payload: {
    year: number;
    month: number;
    name: string;
    expected_amount: number;
    category_id: string | null;
    due_date: string;
    planned_account_id?: string | null;
    is_recurring?: boolean;
    recurrence_frequency?: PlannedRecurrenceFreq;
    notes?: string;
  }) => {
    if (!user) throw new Error('Sessão inválida.');
    const { data, error: err } = await supabase
      .from('planned_monthly_expenses')
      .insert({
        user_id: user.id,
        year: payload.year,
        month: payload.month,
        name: payload.name.trim(),
        expected_amount: payload.expected_amount,
        category_id: payload.category_id,
        due_date: payload.due_date,
        planned_account_id: payload.planned_account_id || null,
        is_recurring: Boolean(payload.is_recurring),
        recurrence_frequency: payload.recurrence_frequency ?? 'monthly',
        status: 'pending',
        notes: payload.notes ?? '',
      })
      .select('id')
      .single();
    if (err) throw new Error(err.message);
    await refreshAll();
    return (data?.id as string) ?? undefined;
  };

  const updatePlannedExpense = async (
    id: string,
    payload: Partial<{
      name: string;
      expected_amount: number;
      category_id: string | null;
      due_date: string;
      planned_account_id: string | null;
      is_recurring: boolean;
      recurrence_frequency: PlannedRecurrenceFreq;
      notes: string;
    }>
  ) => {
    const { error: err } = await supabase.from('planned_monthly_expenses').update(payload).eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const cancelPlannedExpense = async (id: string) => {
    const target = plannedExpenses.find((p) => p.id === id);
    if (target && target.payment_count > 0) {
      throw new Error(
        'Esta despesa já tem pagamentos associados. Elimine ou corrija os pagamentos em Movimentações primeiro.'
      );
    }
    const { error: err } = await supabase
      .from('planned_monthly_expenses')
      .update({ status: 'cancelled' })
      .eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const deletePlannedExpense = async (id: string) => {
    const target = plannedExpenses.find((p) => p.id === id);
    if (target && target.payment_count > 0) {
      throw new Error(
        'Não é possível eliminar uma despesa que já tem pagamentos reais registados.'
      );
    }
    const { error: err } = await supabase.from('planned_monthly_expenses').delete().eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const payPlannedExpense = async (payload: {
    planned_expense_id: string;
    account_id: string;
    category_id: string | null;
    amount: number;
    description: string;
    payment_date: string;
    notes?: string;
    confirm_overpay?: boolean;
    idempotency_key?: string;
  }) => {
    if (!payload.category_id) {
      throw new Error('Seleccione uma categoria para continuar.');
    }
    const { error: err } = await supabase.rpc('pay_planned_expense', {
      p_planned_expense_id: payload.planned_expense_id,
      p_account_id: payload.account_id,
      p_category_id: payload.category_id,
      p_amount: payload.amount,
      p_description: payload.description,
      p_payment_date: payload.payment_date,
      p_notes: payload.notes ?? '',
      p_confirm_overpay: payload.confirm_overpay ?? false,
      p_idempotency_key: payload.idempotency_key ?? null,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const copyPlannedExpensesToMonth = async (payload: {
    from_year: number;
    from_month: number;
    to_year: number;
    to_month: number;
    only_recurring?: boolean;
  }) => {
    const { data, error: err } = await supabase.rpc('copy_planned_expenses_to_month', {
      p_from_year: payload.from_year,
      p_from_month: payload.from_month,
      p_to_year: payload.to_year,
      p_to_month: payload.to_month,
      p_only_recurring: payload.only_recurring ?? false,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
    return Number(data?.copied_count ?? 0);
  };

  // --- RECORRENTES ---
  const createRecurring = async (payload: {
    type: 'income' | 'expense';
    account_id: string;
    category_id: string | null;
    amount: number;
    description: string;
    notes?: string;
    apply_tithe: boolean;
    frequency: 'weekly' | 'monthly';
    next_due_date: string;
  }) => {
    if (!user) throw new Error('Sessão inválida.');
    const { error: err } = await supabase.from('recurring_transactions').insert({
      user_id: user.id,
      type: payload.type,
      account_id: payload.account_id,
      category_id: payload.category_id,
      amount: payload.amount,
      description: payload.description.trim(),
      notes: payload.notes ?? '',
      apply_tithe: payload.apply_tithe,
      frequency: payload.frequency,
      next_due_date: payload.next_due_date,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const toggleRecurringActive = async (id: string, is_active: boolean) => {
    const { error: err } = await supabase
      .from('recurring_transactions')
      .update({ is_active })
      .eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const deleteRecurring = async (id: string) => {
    const { error: err } = await supabase.from('recurring_transactions').delete().eq('id', id);
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const confirmRecurring = async (recurringId: string, executionDate?: string, categoryId?: string | null) => {
    const { error: err } = await supabase.rpc('confirm_recurring_transaction', {
      p_recurring_id: recurringId,
      p_execution_date: executionDate ?? new Date().toISOString().slice(0, 10),
      p_category_id: categoryId ?? null,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  // --- EMPRÉSTIMOS (VALORES A RECEBER) ---
  const createLoan = async (payload: {
    account_id: string;
    borrower_name: string;
    borrower_contact?: string;
    principal_amount: number;
    loan_date: string;
    expected_return_date: string;
    description?: string;
    notes?: string;
    reminder_enabled?: boolean;
    reminder_days_before?: number;
    reminder_on_due_date?: boolean;
    reminder_when_overdue?: boolean;
    idempotency_key?: string;
  }) => {
    const { error: err } = await supabase.rpc('create_loan', {
      p_account_id: payload.account_id,
      p_borrower_name: payload.borrower_name,
      p_borrower_contact: payload.borrower_contact ?? '',
      p_principal_amount: payload.principal_amount,
      p_loan_date: payload.loan_date,
      p_expected_return_date: payload.expected_return_date,
      p_description: payload.description ?? '',
      p_notes: payload.notes ?? '',
      p_reminder_enabled: payload.reminder_enabled ?? true,
      p_reminder_days_before: payload.reminder_days_before ?? 3,
      p_reminder_on_due_date: payload.reminder_on_due_date ?? true,
      p_reminder_when_overdue: payload.reminder_when_overdue ?? true,
      p_idempotency_key: payload.idempotency_key ?? null,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const updateLoanDetails = async (
    loanId: string,
    payload: {
      borrower_name: string;
      borrower_contact?: string;
      expected_return_date: string;
      description?: string;
      notes?: string;
      reminder_enabled: boolean;
      reminder_days_before: number;
      reminder_on_due_date: boolean;
      reminder_when_overdue: boolean;
      is_closed?: boolean;
    }
  ) => {
    const { error: err } = await supabase.rpc('update_loan_details', {
      p_loan_id: loanId,
      p_borrower_name: payload.borrower_name,
      p_borrower_contact: payload.borrower_contact ?? '',
      p_expected_return_date: payload.expected_return_date,
      p_description: payload.description ?? '',
      p_notes: payload.notes ?? '',
      p_reminder_enabled: payload.reminder_enabled,
      p_reminder_days_before: payload.reminder_days_before,
      p_reminder_on_due_date: payload.reminder_on_due_date,
      p_reminder_when_overdue: payload.reminder_when_overdue,
      p_is_closed: payload.is_closed ?? false,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const recordLoanRepayment = async (payload: {
    loan_id: string;
    account_id: string;
    amount: number;
    repayment_date: string;
    notes?: string;
    confirm_overpay?: boolean;
    idempotency_key?: string;
  }) => {
    const { error: err } = await supabase.rpc('record_loan_repayment', {
      p_loan_id: payload.loan_id,
      p_account_id: payload.account_id,
      p_amount: payload.amount,
      p_repayment_date: payload.repayment_date,
      p_notes: payload.notes ?? '',
      p_confirm_overpay: payload.confirm_overpay ?? false,
      p_idempotency_key: payload.idempotency_key ?? null,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  const syncLoanNotifications = async () => {
    const { error: err } = await supabase.rpc('sync_loan_notifications');
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  // --- NOTIFICAÇÕES, DEFINIÇÕES & BACKUPS ---
  const markNotificationRead = async (id: string) => {
    await supabase.from('notifications').update({ is_read: true }).eq('id', id);
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
  };

  const markAllNotificationsRead = async () => {
    if (!user) return;
    await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', user.id)
      .eq('is_read', false);
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  const updateSettings = async (patch: Partial<UserSettings>) => {
    if (!user) throw new Error('Sessão inválida.');
    const { error: err } = await supabase
      .from('user_settings')
      .update(patch)
      .eq('user_id', user.id);
    if (err) throw new Error(err.message);
    if (patch.theme) setTheme(patch.theme);
    await refreshAll();
  };

  const createBackup = async (backupType: 'manual' | 'auto' = 'manual', notes = '') => {
    const { data, error: err } = await supabase.rpc('create_user_backup', {
      p_backup_type: backupType,
      p_notes: notes,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
    return data.backup as BackupRecord;
  };

  const restoreBackup = async (backupId: string, confirmOverwrite: boolean) => {
    const { error: err } = await supabase.rpc('restore_user_backup', {
      p_backup_id: backupId,
      p_confirm_overwrite: confirmOverwrite,
    });
    if (err) throw new Error(err.message);
    await refreshAll();
  };

  return (
    <FinanceContext.Provider
      value={{
        loading,
        refreshing,
        error,
        accounts,
        allAccounts,
        categories,
        allCategories,
        savingsCategories,
        transactions,
        transfers,
        feeRules,
        titheSummary,
        titheReservations,
        tithePayments,
        savingsGoals,
        savingsGoalAccounts,
        savingsAllocations,
        otherReserveBalances,
        otherReserveAllocations,
        loans,
        loanRepayments,
        distributionTemplates,
        incomeDistributions,
        commitments,
        plannedExpenses,
        plannedExpensePayments,
        monthlyBudgets,
        budgetCategories,
        financialPlans,
        recurringTransactions,
        notifications,
        auditLogs,
        backups,
        settings,
        refreshAll,
        createAccount,
        updateAccount,
        deleteAccount,
        updateInitialBalancesBatch,
        createCategory,
        updateCategory,
        deleteCategory,
        createSavingsCategory,
        deleteSavingsCategory,
        createIncome,
        updateIncome,
        createExpense,
        updateExpense,
        deleteTransaction,
        createTransfer,
        deleteTransfer,
        saveFeeRule,
        deleteFeeRule,
        createTithePayment,
        deleteTithePayment,
        createSavingsGoal,
        updateSavingsGoal,
        deleteSavingsGoal,
        recordSavingsAllocation,
        withdrawSavingsWithTransfer,
        updateSavingsAllocation,
        deleteSavingsAllocation,
        recordOtherReserveAllocation,
        saveDistributionTemplate,
        deleteDistributionTemplate,
        saveIncomeDistribution,
        createCommitment,
        updateCommitment,
        deleteCommitment,
        sendCommitmentToPlannedExpenses,
        createPlannedExpense,
        updatePlannedExpense,
        cancelPlannedExpense,
        deletePlannedExpense,
        payPlannedExpense,
        copyPlannedExpensesToMonth,
        saveBudgetCategoryLimit,
        deleteBudgetCategory,
        saveFinancialPlan,
        createRecurring,
        toggleRecurringActive,
        deleteRecurring,
        confirmRecurring,
        createLoan,
        updateLoanDetails,
        recordLoanRepayment,
        syncLoanNotifications,
        markNotificationRead,
        markAllNotificationsRead,
        updateSettings,
        createBackup,
        restoreBackup,
      }}
    >
      {children}
    </FinanceContext.Provider>
  );
};

export function useFinance() {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error('useFinance deve ser usado dentro de FinanceProvider');
  return ctx;
}
