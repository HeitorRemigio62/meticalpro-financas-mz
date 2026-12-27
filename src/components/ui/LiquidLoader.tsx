import React from 'react';

interface LiquidLoaderProps {
  message?: string;
  submessage?: string;
}

export const LiquidLoader: React.FC<LiquidLoaderProps> = ({
  message = 'A carregar a sua conta financeira...',
  submessage = 'MeticalPro • Moçambique (MT)',
}) => {
  return (
    <div
      id="liquid-loading-screen"
      role="status"
      aria-live="polite"
      className="min-h-screen w-full bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center px-6 select-none"
    >
      {/* Recipiente circular com Liquid Fill animado */}
      <div className="relative w-28 h-28 rounded-full p-1 bg-white dark:bg-slate-900 shadow-xl shadow-[#0f2544]/15 dark:shadow-black/50 ring-1 ring-slate-200 dark:ring-slate-800">
        <div className="relative w-full h-full rounded-full overflow-hidden bg-slate-100 dark:bg-slate-950 flex items-center justify-center">
          {/* Camada líquida que sobe suavemente */}
          <div className="liquid-fill-rise absolute inset-0 w-full h-full">
            {/* Onda traseira */}
            <svg
              className="liquid-wave-back absolute -top-4 left-0 w-[200%] h-7 text-emerald-500/45 dark:text-emerald-400/40"
              viewBox="0 0 240 28"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                fill="currentColor"
                d="M0 14 Q 30 0, 60 14 T 120 14 T 180 14 T 240 14 L 240 28 L 0 28 Z"
              />
            </svg>

            {/* Onda frontal */}
            <svg
              className="liquid-wave-front absolute -top-3 left-0 w-[200%] h-7 text-[#0f2544] dark:text-emerald-600"
              viewBox="0 0 240 28"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                fill="currentColor"
                d="M0 14 Q 30 26, 60 14 T 120 14 T 180 14 T 240 14 L 240 28 L 0 28 Z"
              />
            </svg>

            {/* Corpo do líquido */}
            <div className="w-full h-full mt-3 bg-gradient-to-b from-[#0f2544] to-emerald-600 dark:from-emerald-600 dark:to-[#0f2544]" />
          </div>

          {/* Monograma M sempre nítido acima do líquido */}
          <div className="relative z-10 flex flex-col items-center justify-center">
            <span className="text-3xl font-extrabold tracking-tight text-white drop-shadow-[0_2px_6px_rgba(9,23,43,0.7)]">
              M
            </span>
          </div>
        </div>
      </div>

      {/* Nome da aplicação e mensagem */}
      <div className="mt-6 text-center space-y-1.5 max-w-xs w-full">
        <p className="text-lg font-bold tracking-tight text-[#0f2544] dark:text-white">
          MeticalPro
        </p>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{message}</p>

        {/* Barra de preenchimento fluida */}
        <div className="pt-2">
          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div className="liquid-progress-bar h-full rounded-full bg-gradient-to-r from-[#0f2544] via-emerald-500 to-emerald-400" />
          </div>
        </div>

        <p className="text-[11px] text-slate-400 dark:text-slate-500 pt-1">{submessage}</p>
      </div>
    </div>
  );
};
