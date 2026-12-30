export type AccountType = 'cash' | 'mobile_wallet' | 'bank' | 'other';
export type ReservePurpose = 'none' | 'general' | 'savings' | 'tithe' | 'emergency';
export type TransactionType =
  | 'income'
  | 'expense'
  | 'tithe_payment'
  | 'loan_disbursement'
  | 'loan_repayment';
export type FeeMode = 'additional' | 'deducted';
export type FeeRuleType = 'fixed' | 'percentage' | 'fixed_plus_percentage';
export type FeeReserveSource = 'available' | 'savings' | 'tithe';
export type TransferPurpose = 'normal' | 'savings' | 'tithe' | 'other_reserve';
export type SavingsGoalStatus = 'active' | 'completed' | 'paused';
export type SavingsAllocationType = 'deposit' | 'withdrawal' | 'transfer_out' | 'transfer_in';
export type LoanStatus = 'pending' | 'partial' | 'repaid' | 'due_soon' | 'overdue';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  phone_verified: boolean;
  avatar_url: string;
  currency: string;
  locale: string;
  onboarding_completed: boolean;
  created_at: string;
  updated_at: string;
}

export interface AccountBalance {
  id: string;
  user_id: string;
  name: string;
  account_type: AccountType;
  initial_balance: number;
  currency: string;
  color: string;
  icon: string;
  is_active: boolean;
  is_reserve_wallet: boolean;
  reserve_purpose: ReservePurpose;
  sort_order: number;
  total_income: number;
  total_expenses: number;
  total_transfer_fees: number;
  total_tithe_paid_out: number;
  total_transfers_in: number;
  total_transfers_out: number;
  total_loan_disbursements?: number;
  total_loan_repayments?: number;
  real_balance: number;
  tithe_reserved: number;
  savings_reserved: number;
  other_reserved: number;
  available_balance: number;
  deleted_at?: string | null;
  is_deleted?: boolean;
  created_at: string;
  updated_at: string;
}

export interface TransactionCategory {
  id: string;
  user_id: string;
  name: string;
  type: 'income' | 'expense';
  icon: string;
  color: string;
  is_system: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SavingsCategory {
  id: string;
  user_id: string;
  name: string;
  icon: string;
  color: string;
  is_system: boolean;
  created_at: string;
}

export interface TransactionRecord {
  id: string;
  user_id: string;
  account_id: string;
  category_id: string | null;
  type: TransactionType;
  amount: number;
  description: string;
  notes: string;
  transaction_date: string;
  apply_tithe: boolean;
  transfer_id: string | null;
  is_transfer_fee: boolean;
  recurring_id: string | null;
  loan_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TransferRecord {
  id: string;
  user_id: string;
  from_account_id: string;
  to_account_id: string;
  amount: number;
  fee_amount: number;
  fee_mode: FeeMode;
  fee_rule_id: string | null;
  total_debited: number;
  net_received: number;
  tithe_reserve_transferred: number;
  savings_reserve_transferred: number;
  other_reserve_transferred: number;
  fee_reserve_source: FeeReserveSource;
  fee_savings_goal_id: string | null;
  transfer_purpose: TransferPurpose;
  savings_goal_id: string | null;
  other_reserve_name: string;
  transfer_date: string;
  description: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface TransferFeeRule {
  id: string;
  user_id: string;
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
  created_at: string;
  updated_at: string;
}

export interface TitheSummary {
  user_id: string;
  total_reserved: number;
  total_paid: number;
  total_pending: number;
  tithe_credit: number;
}

export interface TitheReservation {
  id: string;
  user_id: string;
  transaction_id: string | null;
  account_id: string;
  base_amount: number;
  tithe_rate: number;
  reserved_amount: number;
  status: 'active' | 'reconciled' | 'cancelled';
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface TithePayment {
  id: string;
  user_id: string;
  account_id: string;
  reserve_account_id: string;
  transaction_id: string | null;
  fee_transaction_id: string | null;
  amount: number;
  fee_amount: number;
  fee_mode: FeeMode;
  payment_date: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface SavingsGoalSummary {
  id: string;
  user_id: string;
  name: string;
  category: string;
  start_date: string;
  status: SavingsGoalStatus;
  target_amount: number;
  target_date: string | null;
  default_account_id: string | null;
  planned_monthly_contribution: number;
  current_month_contributed: number;
  description: string;
  icon: string;
  color: string;
  is_active: boolean;
  accumulated_amount: number;
  remaining_amount: number;
  progress_percent: number;
  created_at: string;
  updated_at: string;
}

export interface SavingsGoalAccountAllocation {
  user_id: string;
  goal_id: string;
  account_id: string;
  account_name: string;
  account_type: AccountType;
  account_color: string;
  reserved_amount: number;
}

export interface SavingsAllocation {
  id: string;
  user_id: string;
  goal_id: string;
  account_id: string;
  allocation_type: SavingsAllocationType;
  amount: number;
  allocation_date: string;
  notes: string;
  transfer_id: string | null;
  created_at: string;
  updated_at?: string;
}

export interface OtherReserveAllocation {
  id: string;
  user_id: string;
  account_id: string;
  reserve_name: string;
  allocation_type: SavingsAllocationType;
  amount: number;
  allocation_date: string;
  notes: string;
  transfer_id: string | null;
  created_at: string;
  updated_at?: string;
}

export interface OtherReserveBalance {
  user_id: string;
  account_id: string;
  account_name: string;
  account_color: string;
  reserve_name: string;
  reserved_amount: number;
}

export interface MonthlyBudget {
  id: string;
  user_id: string;
  year: number;
  month: number;
  total_limit: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface BudgetCategory {
  id: string;
  user_id: string;
  monthly_budget_id: string;
  category_id: string;
  limit_amount: number;
  alert_80_sent: boolean;
  alert_100_sent: boolean;
  alert_exceeded_sent: boolean;
  created_at: string;
  updated_at: string;
}

export interface FinancialPlan {
  id: string;
  user_id: string;
  year: number;
  month: number;
  expected_income: number;
  planned_tithe: number;
  planned_savings: number;
  planned_investments: number;
  planned_expenses: number;
  planned_free: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export type DistributionMode = 'percentage' | 'fixed';

export interface IncomeDistributionTemplate {
  id: string;
  user_id: string;
  name: string;
  mode: DistributionMode;
  tithe_value: number;
  expenses_value: number;
  savings_value: number;
  investments_value: number;
  free_value: number;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface IncomeDistribution {
  id: string;
  user_id: string;
  transaction_id: string;
  template_id: string | null;
  year: number;
  month: number;
  income_amount: number;
  tithe_planned: number;
  expenses_planned: number;
  savings_planned: number;
  investments_planned: number;
  free_planned: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export type CommitmentFrequency = 'once' | 'weekly' | 'monthly' | 'annual' | 'custom';
export type CommitmentStatus = 'pending' | 'paid' | 'overdue' | 'cancelled';

export interface FinancialCommitment {
  id: string;
  user_id: string;
  name: string;
  expected_amount: number;
  category_id: string | null;
  due_date: string;
  frequency: CommitmentFrequency;
  custom_interval_days: number | null;
  account_id: string | null;
  status: CommitmentStatus;
  paid_transaction_id: string | null;
  notes: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type PlannedExpenseStatus = 'pending' | 'partial' | 'paid' | 'cancelled';
export type PlannedRecurrenceFreq = 'once' | 'weekly' | 'monthly' | 'annual';

export interface PlannedMonthlyExpense {
  id: string;
  user_id: string;
  year: number;
  month: number;
  commitment_id: string | null;
  name: string;
  expected_amount: number;
  category_id: string | null;
  due_date: string;
  planned_account_id: string | null;
  is_recurring: boolean;
  recurrence_frequency: PlannedRecurrenceFreq;
  status: PlannedExpenseStatus;
  paid_amount: number;
  remaining_amount: number;
  payment_count: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface PlannedExpensePayment {
  id: string;
  user_id: string;
  planned_expense_id: string;
  transaction_id: string;
  amount: number;
  payment_date: string;
  created_at: string;
}

export interface RecurringTransaction {
  id: string;
  user_id: string;
  type: 'income' | 'expense';
  account_id: string;
  category_id: string | null;
  amount: number;
  description: string;
  notes: string;
  apply_tithe: boolean;
  frequency: 'weekly' | 'monthly';
  next_due_date: string;
  last_confirmed_date: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  type: string;
  severity: 'info' | 'warning' | 'critical' | 'success';
  title: string;
  message: string;
  is_read: boolean;
  reference_id: string | null;
  reference_type: string | null;
  created_at: string;
}

export interface AuditLog {
  id: string;
  user_id: string;
  entity_type: string;
  entity_id: string | null;
  action: 'create' | 'update' | 'delete' | 'reconcile' | 'backup' | 'restore';
  summary: string;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
  created_at: string;
}

export interface BackupRecord {
  id: string;
  user_id: string;
  backup_type: 'auto' | 'manual';
  status: 'completed' | 'restored' | 'failed';
  file_name: string;
  size_bytes: number;
  snapshot_data: Record<string, unknown>;
  notes: string;
  created_at: string;
}

export interface UserSettings {
  id: string;
  user_id: string;
  theme: 'light' | 'dark' | 'system';
  default_tithe_enabled: boolean;
  default_tithe_rate: number;
  default_savings_reserve_account_id: string | null;
  default_tithe_reserve_account_id: string | null;
  next_expected_income_date: string | null;
  next_expected_income_amount: number;
  commitment_reminder_days: number;
  low_balance_threshold: number;
  unusual_expense_multiplier: number;
  daily_reminder_enabled: boolean;
  daily_reminder_time: string;
  weekly_review_enabled: boolean;
  weekly_review_day: number;
  monthly_summary_enabled: boolean;
  tithe_reminder_enabled: boolean;
  auto_backup_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface LoanSummary {
  id: string;
  user_id: string;
  account_id: string;
  account_name: string;
  account_deleted_at?: string | null;
  disbursement_transaction_id: string | null;
  borrower_name: string;
  borrower_contact: string;
  principal_amount: number;
  returned_amount: number;
  remaining_amount: number;
  progress_percent: number;
  repayment_count: number;
  last_repayment_date: string | null;
  loan_date: string;
  expected_return_date: string;
  description: string;
  notes: string;
  reminder_enabled: boolean;
  reminder_days_before: number;
  reminder_on_due_date: boolean;
  reminder_when_overdue: boolean;
  last_reminder_stage: string | null;
  last_reminder_date: string | null;
  is_closed: boolean;
  status: LoanStatus;
  is_partial: boolean;
  created_at: string;
  updated_at: string;
}

export interface LoanRepayment {
  id: string;
  user_id: string;
  loan_id: string;
  account_id: string;
  transaction_id: string | null;
  amount: number;
  repayment_date: string;
  notes: string;
  created_at: string;
}

export type AppSection =
  | 'inicio'
  | 'movimentacoes'
  | 'despesas_mes'
  | 'carteiras'
  | 'emprestimos'
  | 'planeamento'
  | 'relatorios'
  | 'mais';

export type QuickActionType = 'income' | 'expense' | 'transfer' | 'savings';

export const LOAN_STATUS_LABELS: Record<LoanStatus, string> = {
  pending: 'Por devolver',
  partial: 'Parcialmente devolvido',
  repaid: 'Devolvido',
  due_soon: 'Próximo do vencimento',
  overdue: 'Em atraso',
};

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: 'Dinheiro físico',
  mobile_wallet: 'Carteira móvel',
  bank: 'Conta bancária',
  other: 'Outra conta',
};

export const RESERVE_PURPOSE_LABELS: Record<ReservePurpose, string> = {
  none: 'Conta operacional normal',
  general: 'Reserva financeira geral',
  savings: 'Carteira de poupanças',
  tithe: 'Carteira de dízimo',
  emergency: 'Fundo de emergência',
};

export const TRANSFER_PURPOSE_LABELS: Record<TransferPurpose, string> = {
  normal: 'Transferência normal',
  savings: 'Transferência para poupanças',
  tithe: 'Transferência para dízimo',
  other_reserve: 'Outra reserva financeira',
};

export const SAVINGS_STATUS_LABELS: Record<SavingsGoalStatus, string> = {
  active: 'Em curso',
  completed: 'Concluído',
  paused: 'Pausado',
};

export const COMMITMENT_FREQUENCY_LABELS: Record<CommitmentFrequency, string> = {
  once: 'Único',
  weekly: 'Semanal',
  monthly: 'Mensal',
  annual: 'Anual',
  custom: 'Personalizado',
};

export const COMMITMENT_STATUS_LABELS: Record<CommitmentStatus, string> = {
  pending: 'Pendente',
  paid: 'Pago',
  overdue: 'Atrasado',
  cancelled: 'Cancelado',
};

export const PLANNED_EXPENSE_STATUS_LABELS: Record<PlannedExpenseStatus, string> = {
  pending: 'Pendente',
  partial: 'Parcialmente pago',
  paid: 'Pago',
  cancelled: 'Cancelado',
};
