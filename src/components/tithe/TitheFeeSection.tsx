import React from 'react';
import { Info, Receipt } from 'lucide-react';
import {
  formatMT,
  fromCents,
  parseAmountInput,
  subtractExact,
  toCents,
} from '../../lib/money';
import { matchOutboundFeeRule } from '../../utils/feeCalculator';
import type { AccountBalance, FeeMode, TransferFeeRule } from '../../types/finance';

export type TitheFeeInputMode = 'manual' | 'percent' | 'auto';

export function computeTitheFeeBreakdown(params: {
  feeRules: TransferFeeRule[];
  payAccount: AccountBalance | undefined;
  parsedAmount: number;
  feeEnabled: boolean;
  feeInputMode: TitheFeeInputMode;
  manualFeeRaw: string;
  percentFeeRaw: string;
  autoAdjustedFeeRaw: string | null;
  feeMode: FeeMode;
}) {
  const {
    feeRules,
    payAccount,
    parsedAmount,
    feeEnabled,
    feeInputMode,
    manualFeeRaw,
    percentFeeRaw,
    autoAdjustedFeeRaw,
    feeMode,
  } = params;

  const validAmount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;
  const matched = matchOutboundFeeRule(feeRules, payAccount, validAmount);

  let effectiveFee = 0;
  if (feeEnabled && validAmount > 0) {
    if (feeInputMode === 'manual') {
      const m = parseAmountInput(manualFeeRaw);
      effectiveFee = Number.isFinite(m) && m > 0 ? fromCents(toCents(m)) : 0;
    } else if (feeInputMode === 'percent') {
      const pct = parseAmountInput(percentFeeRaw);
      effectiveFee =
        Number.isFinite(pct) && pct > 0
          ? fromCents(Math.round(toCents(validAmount) * (pct / 100)))
          : 0;
    } else if (autoAdjustedFeeRaw !== null) {
      const adj = parseAmountInput(autoAdjustedFeeRaw);
      effectiveFee = Number.isFinite(adj) && adj > 0 ? fromCents(toCents(adj)) : 0;
    } else {
      effectiveFee = matched.calculatedFee;
    }
  }

  const feeError =
    feeEnabled &&
    effectiveFee > 0 &&
    feeMode === 'deducted' &&
    toCents(effectiveFee) >= toCents(validAmount)
      ? 'Quando a taxa é descontada do valor, deve ser inferior ao montante indicado.'
      : null;

  const titheSettled =
    feeEnabled && effectiveFee > 0 && feeMode === 'deducted'
      ? Math.max(0, subtractExact(validAmount, effectiveFee))
      : validAmount;

  const totalDebited =
    feeEnabled && effectiveFee > 0 && feeMode === 'additional'
      ? fromCents(toCents(validAmount) + toCents(effectiveFee))
      : validAmount;

  return {
    matchedRule: matched.rule,
    matchedRuleFee: matched.calculatedFee,
    effectiveFee,
    titheSettled,
    totalDebited,
    feeError,
  };
}

interface TitheFeeSectionProps {
  idPrefix: string;
  payAccount: AccountBalance | undefined;
  parsedAmount: number;
  feeEnabled: boolean;
  onFeeEnabledChange: (enabled: boolean) => void;
  feeInputMode: TitheFeeInputMode;
  onFeeInputModeChange: (mode: TitheFeeInputMode) => void;
  manualFeeRaw: string;
  onManualFeeRawChange: (val: string) => void;
  percentFeeRaw: string;
  onPercentFeeRawChange: (val: string) => void;
  autoAdjustedFeeRaw: string | null;
  onAutoAdjustedFeeRawChange: (val: string | null) => void;
  feeMode: FeeMode;
  onFeeModeChange: (mode: FeeMode) => void;
  matchedRuleName: string | null;
  matchedRuleFee: number;
  effectiveFee: number;
  titheSettled: number;
  totalDebited: number;
}

export const TitheFeeSection: React.FC<TitheFeeSectionProps> = ({
  idPrefix,
  payAccount,
  parsedAmount,
  feeEnabled,
  onFeeEnabledChange,
  feeInputMode,
  onFeeInputModeChange,
  manualFeeRaw,
  onManualFeeRawChange,
  percentFeeRaw,
  onPercentFeeRawChange,
  autoAdjustedFeeRaw,
  onAutoAdjustedFeeRawChange,
  feeMode,
  onFeeModeChange,
  matchedRuleName,
  matchedRuleFee,
  effectiveFee,
  titheSettled,
  totalDebited,
}) => {
  const validAmount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-3">
      <label className="flex items-center justify-between gap-2 cursor-pointer">
        <span className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
          <Receipt className="w-4 h-4 text-amber-600 shrink-0" />
          Aplicar taxa de pagamento / envio
        </span>
        <input
          id={`${idPrefix}-fee-toggle`}
          type="checkbox"
          checked={feeEnabled}
          onChange={(e) => onFeeEnabledChange(e.target.checked)}
          className="w-4 h-4 accent-amber-600 rounded cursor-pointer"
        />
      </label>

      {feeEnabled && (
        <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          {/* Método de cálculo da taxa */}
          <div>
            <span className="block text-[11px] font-semibold text-slate-500 mb-1.5">
              Cálculo da taxa
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'manual', label: 'Manual (MT)' },
                  { id: 'percent', label: 'Percentagem (%)' },
                  { id: 'auto', label: 'Regra auto' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  id={`${idPrefix}-fee-calc-${m.id}`}
                  type="button"
                  onClick={() => onFeeInputModeChange(m.id)}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition ${
                    feeInputMode === m.id
                      ? 'bg-[#0f2544] border-[#0f2544] text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {feeInputMode === 'manual' && (
            <div>
              <label
                htmlFor={`${idPrefix}-fee-amount`}
                className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
              >
                Valor da taxa (MT)
              </label>
              <input
                id={`${idPrefix}-fee-amount`}
                type="text"
                inputMode="decimal"
                value={manualFeeRaw}
                onChange={(e) => onManualFeeRawChange(e.target.value)}
                placeholder="Ex.: 20,00"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold tabular-nums"
              />
            </div>
          )}

          {feeInputMode === 'percent' && (
            <div className="grid grid-cols-2 gap-2.5 items-end">
              <div>
                <label
                  htmlFor={`${idPrefix}-fee-percent`}
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                >
                  Percentagem (%)
                </label>
                <input
                  id={`${idPrefix}-fee-percent`}
                  type="text"
                  inputMode="decimal"
                  value={percentFeeRaw}
                  onChange={(e) => onPercentFeeRawChange(e.target.value)}
                  placeholder="Ex.: 2"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold tabular-nums"
                />
              </div>
              <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
                <span className="text-[10px] text-slate-400 block">Taxa calculada</span>
                <span className="font-bold tabular-nums text-amber-700 dark:text-amber-400">
                  {formatMT(effectiveFee)}
                </span>
              </div>
            </div>
          )}

          {feeInputMode === 'auto' && (
            <div className="space-y-1.5">
              <div className="text-[11px] text-slate-500">
                {matchedRuleName ? (
                  <span>
                    Regra aplicada: <strong className="text-slate-700 dark:text-slate-200">{matchedRuleName}</strong> ({formatMT(matchedRuleFee)})
                  </span>
                ) : (
                  <span>
                    Nenhuma regra automática encontrada para {payAccount?.name ?? 'esta carteira'}. Pode ajustar o valor abaixo:
                  </span>
                )}
              </div>
              <input
                id={`${idPrefix}-fee-auto-override`}
                type="text"
                inputMode="decimal"
                value={autoAdjustedFeeRaw ?? String(matchedRuleFee)}
                onChange={(e) => onAutoAdjustedFeeRawChange(e.target.value)}
                placeholder="0,00"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold tabular-nums"
              />
            </div>
          )}

          {/* Forma de cobrança */}
          <div>
            <span className="block text-[11px] font-semibold text-slate-500 mb-1.5">
              Forma de cobrança da taxa
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              <button
                id={`${idPrefix}-fee-mode-additional`}
                type="button"
                onClick={() => onFeeModeChange('additional')}
                className={`px-2.5 py-2 rounded-lg text-[11px] font-semibold border text-left cursor-pointer transition ${
                  feeMode === 'additional'
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-900 dark:text-amber-200'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                Adicional ao dízimo
                <span className="block text-[10px] font-normal opacity-80">
                  Dízimo integral + taxa à parte
                </span>
              </button>
              <button
                id={`${idPrefix}-fee-mode-deducted`}
                type="button"
                onClick={() => onFeeModeChange('deducted')}
                className={`px-2.5 py-2 rounded-lg text-[11px] font-semibold border text-left cursor-pointer transition ${
                  feeMode === 'deducted'
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-900 dark:text-amber-200'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                Descontada do valor
                <span className="block text-[10px] font-normal opacity-80">
                  Taxa sai do montante indicado
                </span>
              </button>
            </div>
          </div>

          {/* Resumo financeiro */}
          {validAmount > 0 && (
            <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Dízimo entregue (abate reserva)</span>
                <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatMT(titheSettled)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Taxa (Despesa financeira)</span>
                <span className="font-bold tabular-nums text-amber-700 dark:text-amber-400">
                  {formatMT(effectiveFee)}
                </span>
              </div>
              <div className="flex justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Total debitado de {payAccount?.name ?? 'carteira'}
                </span>
                <span className="font-bold tabular-nums text-red-600 dark:text-red-400">
                  -{formatMT(totalDebited)}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 flex items-center gap-1 pt-1">
                <Info className="w-3 h-3 shrink-0" />
                Apenas o dízimo entregue reduz a reserva pendente; a taxa entra em Taxas financeiras.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
