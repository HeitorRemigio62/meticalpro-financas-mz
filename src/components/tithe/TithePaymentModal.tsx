import React, { useEffect, useState } from 'react';
import { AlertTriangle, HandCoins } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { useFinance } from '../../context/FinanceContext';
import { formatMT, parseAmountInput, todayISO } from '../../lib/money';
import type { AccountBalance, FeeMode } from '../../types/finance';
import {
  computeTitheFeeBreakdown,
  TitheFeeSection,
  type TitheFeeInputMode,
} from './TitheFeeSection';

interface TithePaymentModalProps {
  open: boolean;
  targetAccount: AccountBalance | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export const TithePaymentModal: React.FC<TithePaymentModalProps> = ({
  open,
  targetAccount,
  onClose,
  onSuccess,
}) => {
  const { accounts, feeRules, createTithePayment } = useFinance();

  const [payAccountId, setPayAccountId] = useState('');
  const [reserveAccountId, setReserveAccountId] = useState('');
  const [amountRaw, setAmountRaw] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => todayISO());
  const [notes, setNotes] = useState('');
  const [feeEnabled, setFeeEnabled] = useState(false);
  const [feeInputMode, setFeeInputMode] = useState<TitheFeeInputMode>('manual');
  const [manualFeeRaw, setManualFeeRaw] = useState('0');
  const [percentFeeRaw, setPercentFeeRaw] = useState('0');
  const [autoAdjustedFeeRaw, setAutoAdjustedFeeRaw] = useState<string | null>(null);
  const [feeMode, setFeeMode] = useState<FeeMode>('additional');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !targetAccount) return;
    setPayAccountId(targetAccount.id);
    setReserveAccountId(targetAccount.id);
    setAmountRaw(
      targetAccount.tithe_reserved > 0 ? String(targetAccount.tithe_reserved) : ''
    );
    setPaymentDate(todayISO());
    setNotes('');
    setFeeEnabled(false);
    setFeeInputMode('manual');
    setManualFeeRaw('0');
    setPercentFeeRaw('0');
    setAutoAdjustedFeeRaw(null);
    setFeeMode('additional');
    setError(null);
  }, [open, targetAccount]);

  if (!open || !targetAccount) return null;

  const parsedAmount = parseAmountInput(amountRaw);
  const payAccount = accounts.find((a) => a.id === payAccountId) ?? targetAccount;
  const reserveAccount = accounts.find((a) => a.id === reserveAccountId) ?? targetAccount;

  const {
    matchedRule,
    matchedRuleFee,
    effectiveFee,
    titheSettled,
    totalDebited,
    feeError,
  } = computeTitheFeeBreakdown({
    feeRules,
    payAccount,
    parsedAmount,
    feeEnabled,
    feeInputMode,
    manualFeeRaw,
    percentFeeRaw,
    autoAdjustedFeeRaw,
    feeMode,
  });

  const willGoNegative =
    Number.isFinite(parsedAmount) &&
    parsedAmount > 0 &&
    payAccount.real_balance - totalDebited < 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!payAccountId) {
      setError('Seleccione a carteira usada para efectuar o pagamento.');
      return;
    }

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Introduza um valor válido superior a 0 MT.');
      return;
    }

    if (feeError) {
      setError(feeError);
      return;
    }

    setSubmitting(true);
    try {
      await createTithePayment({
        account_id: payAccountId,
        reserve_account_id: reserveAccountId || targetAccount?.id || payAccountId,
        amount: parsedAmount,
        fee_amount: effectiveFee,
        fee_mode: feeMode,
        payment_date: paymentDate,
        notes: notes.trim() || undefined,
      });
      onSuccess(
        effectiveFee > 0
          ? `Pagamento de dízimo de ${formatMT(titheSettled)} registado (Taxa: ${formatMT(effectiveFee)}).`
          : `Pagamento de dízimo de ${formatMT(titheSettled)} registado com sucesso.`
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível registar o pagamento de dízimo.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Pagar dízimo — ${targetAccount.name}`}
      subtitle="Pagamento parcial ou total, com opção de taxa de envio como despesa financeira."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300 block">
              Dízimo reservado nesta carteira
            </span>
            <p className="text-lg font-bold tabular-nums text-amber-700 dark:text-amber-200">
              {formatMT(reserveAccount.tithe_reserved)}
            </p>
          </div>
          {reserveAccount.tithe_reserved > 0 && (
            <button
              type="button"
              onClick={() => setAmountRaw(String(reserveAccount.tithe_reserved))}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer shrink-0"
            >
              Pagar total
            </button>
          )}
        </div>

        <div>
          <label
            htmlFor="wallet-tithe-pay-amount"
            className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1"
          >
            Valor a entregar (MT) *
          </label>
          <input
            id="wallet-tithe-pay-amount"
            type="text"
            inputMode="decimal"
            required
            value={amountRaw}
            onChange={(e) => setAmountRaw(e.target.value)}
            placeholder="Ex.: 400,00"
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-bold tabular-nums"
          />
        </div>

        <div>
          <label
            htmlFor="wallet-tithe-pay-account"
            className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1"
          >
            Carteira usada para o pagamento *
          </label>
          <select
            id="wallet-tithe-pay-account"
            value={payAccountId}
            onChange={(e) => {
              setPayAccountId(e.target.value);
              setAutoAdjustedFeeRaw(null);
            }}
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
          <label
            htmlFor="wallet-tithe-reserve-account"
            className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1"
          >
            Abater reserva de dízimo de
          </label>
          <select
            id="wallet-tithe-reserve-account"
            value={reserveAccountId}
            onChange={(e) => setReserveAccountId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          >
            {accounts
              .filter((a) => a.tithe_reserved > 0 || a.id === targetAccount.id)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} — {formatMT(a.tithe_reserved)} reservados
                </option>
              ))}
          </select>
        </div>

        <TitheFeeSection
          idPrefix="wallet-tithe"
          payAccount={payAccount}
          parsedAmount={parsedAmount}
          feeEnabled={feeEnabled}
          onFeeEnabledChange={setFeeEnabled}
          feeInputMode={feeInputMode}
          onFeeInputModeChange={(m) => {
            setFeeInputMode(m);
            setAutoAdjustedFeeRaw(null);
          }}
          manualFeeRaw={manualFeeRaw}
          onManualFeeRawChange={setManualFeeRaw}
          percentFeeRaw={percentFeeRaw}
          onPercentFeeRawChange={setPercentFeeRaw}
          autoAdjustedFeeRaw={autoAdjustedFeeRaw}
          onAutoAdjustedFeeRawChange={setAutoAdjustedFeeRaw}
          feeMode={feeMode}
          onFeeModeChange={setFeeMode}
          matchedRuleName={matchedRule?.name ?? null}
          matchedRuleFee={matchedRuleFee}
          effectiveFee={effectiveFee}
          titheSettled={titheSettled}
          totalDebited={totalDebited}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="wallet-tithe-pay-date"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1"
            >
              Data *
            </label>
            <input
              id="wallet-tithe-pay-date"
              type="date"
              required
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="wallet-tithe-pay-notes"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1"
            >
              Observações (opcional)
            </label>
            <input
              id="wallet-tithe-pay-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Entrega mensal"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
        </div>

        {willGoNegative && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>
              O saldo real da carteira <strong>{payAccount.name}</strong> ficará negativo (
              {formatMT(payAccount.real_balance - totalDebited)}). Pode continuar normalmente com o registo.
            </span>
          </div>
        )}

        {(feeError || error) && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
            {feeError || error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            id="wallet-tithe-pay-submit"
            type="submit"
            disabled={submitting}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <HandCoins className="w-3.5 h-3.5" />
            {submitting ? 'A registar...' : 'Confirmar pagamento'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
