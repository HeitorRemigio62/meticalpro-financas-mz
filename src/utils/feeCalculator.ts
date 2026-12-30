import type { AccountBalance, TransferFeeRule } from '../types/finance';
import { fromCents, toCents } from '../lib/money';

export interface FeeMatchResult {
  rule: TransferFeeRule | null;
  calculatedFee: number;
  feeMode: 'additional' | 'deducted';
}

/**
 * Procura a regra de taxa mais específica aplicável à transferência:
 * prioridade: (from_account_id + to_account_id) > (from_account_id + to_account_type) > tipos > geral
 */
export function matchTransferFeeRule(
  rules: TransferFeeRule[],
  fromAccount: AccountBalance | undefined,
  toAccount: AccountBalance | undefined,
  amount: number
): FeeMatchResult {
  if (!fromAccount || !toAccount || amount <= 0) {
    return { rule: null, calculatedFee: 0, feeMode: 'additional' };
  }

  const eligible = rules
    .filter((r) => {
      if (!r.is_active) return false;
      if (amount < Number(r.min_amount)) return false;
      if (r.max_amount !== null && amount > Number(r.max_amount)) return false;

      if (r.from_account_id && r.from_account_id !== fromAccount.id) return false;
      if (r.to_account_id && r.to_account_id !== toAccount.id) return false;
      if (r.from_account_type && r.from_account_type !== fromAccount.account_type) return false;
      if (r.to_account_type && r.to_account_type !== toAccount.account_type) return false;
      return true;
    })
    .sort((a, b) => {
      const score = (r: TransferFeeRule) =>
        (r.from_account_id ? 8 : 0) +
        (r.to_account_id ? 8 : 0) +
        (r.from_account_type ? 2 : 0) +
        (r.to_account_type ? 2 : 0);
      return score(b) - score(a);
    });

  const best = eligible[0] ?? null;
  if (!best) {
    return { rule: null, calculatedFee: 0, feeMode: 'additional' };
  }

  const amountCents = toCents(amount);
  const fixedCents = toCents(best.fixed_fee);
  const pctRate = Number(best.percentage_fee) / 100;
  const pctCents = Math.round(amountCents * pctRate);

  let feeCents = 0;
  if (best.fee_type === 'fixed') feeCents = fixedCents;
  else if (best.fee_type === 'percentage') feeCents = pctCents;
  else feeCents = fixedCents + pctCents;

  return {
    rule: best,
    calculatedFee: fromCents(feeCents),
    feeMode: best.default_fee_mode,
  };
}

/**
 * Procura a regra de taxa aplicável a pagamentos feitos a partir de uma carteira específica.
 */
export function matchOutboundFeeRule(
  rules: TransferFeeRule[],
  fromAccount: AccountBalance | undefined,
  amount: number
): FeeMatchResult {
  if (!fromAccount || amount <= 0) {
    return { rule: null, calculatedFee: 0, feeMode: 'additional' };
  }

  const eligible = rules
    .filter((r) => {
      if (!r.is_active) return false;
      if (amount < Number(r.min_amount)) return false;
      if (r.max_amount !== null && amount > Number(r.max_amount)) return false;
      if (r.from_account_id && r.from_account_id !== fromAccount.id) return false;
      if (r.from_account_type && r.from_account_type !== fromAccount.account_type) return false;
      return Boolean(r.from_account_id || r.from_account_type || (!r.to_account_id && !r.to_account_type));
    })
    .sort((a, b) => {
      const score = (r: TransferFeeRule) =>
        (r.from_account_id ? 8 : 0) +
        (r.from_account_type ? 2 : 0) +
        (!r.to_account_id && !r.to_account_type ? 4 : 0);
      return score(b) - score(a);
    });

  const best = eligible[0] ?? null;
  if (!best) {
    return { rule: null, calculatedFee: 0, feeMode: 'additional' };
  }

  const amountCents = toCents(amount);
  const fixedCents = toCents(best.fixed_fee);
  const pctRate = Number(best.percentage_fee) / 100;
  const pctCents = Math.round(amountCents * pctRate);

  let feeCents = 0;
  if (best.fee_type === 'fixed') feeCents = fixedCents;
  else if (best.fee_type === 'percentage') feeCents = pctCents;
  else feeCents = fixedCents + pctCents;

  return {
    rule: best,
    calculatedFee: fromCents(feeCents),
    feeMode: best.default_fee_mode,
  };
}

