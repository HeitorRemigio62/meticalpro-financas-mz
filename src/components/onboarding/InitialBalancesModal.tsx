import React, { useState } from 'react';
import { Wallet, CheckCircle2, X } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { useAuth } from '../../context/AuthContext';
import { ACCOUNT_TYPE_LABELS } from '../../types/finance';
import { formatMT, parseAmountInput, sumExact } from '../../lib/money';

interface InitialBalancesModalProps {
  onClose: () => void;
  isFirstOnboarding?: boolean;
}

export const InitialBalancesModal: React.FC<InitialBalancesModalProps> = ({
  onClose,
  isFirstOnboarding = false,
}) => {
  const { accounts, updateInitialBalancesBatch } = useFinance();
  const { updateProfile } = useAuth();

  const [values, setValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const acc of accounts) {
      init[acc.id] = acc.initial_balance ? String(acc.initial_balance) : '';
    }
    return init;
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalPreview = sumExact(
    accounts.map((a) => parseAmountInput(values[a.id] ?? '0'))
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await updateInitialBalancesBatch(
        accounts.map((a) => ({
          id: a.id,
          initial_balance: parseAmountInput(values[a.id] ?? '0'),
        }))
      );
      if (isFirstOnboarding) {
        await updateProfile({ onboarding_completed: true });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao guardar saldos iniciais.');
    } finally {
      setSaving(false);
    }
  };

  const handleSkip = async () => {
    if (isFirstOnboarding) {
      await updateProfile({ onboarding_completed: true });
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-xl max-h-[92dvh] flex flex-col shadow-xl">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0f2544] text-white flex items-center justify-center">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-slate-900 dark:text-white text-base">
                Configurar saldos iniciais das carteiras
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Introduza o valor actual em Meticais (MT) de cada conta ou carteira.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSkip}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
            {error && (
              <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            {accounts.map((acc) => (
              <div
                key={acc.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50"
              >
                <div>
                  <p className="font-semibold text-sm text-slate-900 dark:text-white">{acc.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {ACCOUNT_TYPE_LABELS[acc.account_type]}
                  </p>
                </div>
                <div className="relative w-full sm:w-44">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={values[acc.id] ?? ''}
                    onChange={(e) => setValues((prev) => ({ ...prev, [acc.id]: e.target.value }))}
                    placeholder="0,00"
                    className="w-full pr-11 pl-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-right text-sm font-medium tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0f2544]"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                    MT
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="p-4 sm:p-5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-b-2xl space-y-3 shrink-0">
            <div className="p-3.5 rounded-xl bg-[#0f2544]/5 dark:bg-[#0f2544]/30 border border-[#0f2544]/15 flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Total inicial configurado
              </span>
              <span className="text-lg font-bold tabular-nums text-[#0f2544] dark:text-white">
                {formatMT(totalPreview)}
              </span>
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={handleSkip}
                className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Configurar depois
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-[#0f2544] hover:bg-[#16335c] text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                {saving ? 'A guardar...' : 'Guardar saldos iniciais'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
