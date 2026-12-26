import React, { useState } from 'react';
import { LogOut } from 'lucide-react';
import { Modal } from '../ui/Modal';

interface SignOutConfirmModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export const SignOutConfirmModal: React.FC<SignOutConfirmModalProps> = ({
  open,
  onClose,
  onConfirm,
}) => {
  const [signingOut, setSigningOut] = useState(false);

  const handleConfirm = async () => {
    setSigningOut(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !signingOut && onClose()}
      title="Terminar sessão"
      subtitle="Os seus dados financeiros permanecerão guardados em segurança na sua conta."
    >
      <div className="space-y-4">
        <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
          Tem a certeza de que pretende terminar a sessão?
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Ao sair, a sessão actual será encerrada e os dados temporários deste dispositivo serão
          limpos, permitindo entrar novamente com esta conta ou com outra conta diferente.
        </p>

        <div className="flex justify-end gap-2 pt-2">
          <button
            id="btn-cancel-signout"
            type="button"
            disabled={signingOut}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            id="btn-confirm-signout"
            type="button"
            disabled={signingOut}
            onClick={handleConfirm}
            className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            {signingOut ? 'A terminar...' : 'Terminar sessão'}
          </button>
        </div>
      </div>
    </Modal>
  );
};
