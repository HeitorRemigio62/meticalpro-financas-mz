/**
 * Utilitários financeiros exactos em centavos inteiros para Metical Moçambicano (MT).
 * Evita erros de precisão de vírgula flutuante em somas e percentagens no cliente.
 */

export function toCents(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const normalized =
    typeof value === 'string' ? value.replace(/\s/g, '').replace(',', '.') : String(value);
  const num = Number(normalized);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

export function sumExact(values: Array<number | string | null | undefined>): number {
  const totalCents = values.reduce<number>((acc, v) => acc + toCents(v), 0);
  return fromCents(totalCents);
}

export function subtractExact(a: number | string, b: number | string): number {
  return fromCents(toCents(a) - toCents(b));
}

export function multiplyRateExact(amount: number | string, rate: number): number {
  return fromCents(Math.round(toCents(amount) * rate));
}

export function formatMT(
  value: number | string | null | undefined,
  options?: { showSign?: boolean; compact?: boolean }
): string {
  const num = fromCents(toCents(value));
  const absNum = Math.abs(num);

  if (options?.compact && absNum >= 1_000_000) {
    const formatted = (num / 1_000_000).toLocaleString('pt-MZ', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 2,
    });
    return `${options.showSign && num > 0 ? '+' : ''}${formatted} M MT`;
  }

  const formatted = absNum.toLocaleString('pt-MZ', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: 'always',
  });

  const sign = num < 0 ? '-' : options?.showSign && num > 0 ? '+' : '';
  return `${sign}${formatted} MT`;
}

export function parseAmountInput(raw: string): number {
  const cleaned = raw.replace(/[^\d.,-]/g, '').trim();
  if (!cleaned) return 0;

  // Suporta formatos "10.000,50" e "10000.50"
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let normalized = cleaned;

  if (lastComma > lastDot) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (lastDot > lastComma && lastComma !== -1) {
    normalized = cleaned.replace(/,/g, '');
  }

  return fromCents(toCents(normalized));
}

export function formatDateMZ(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const datePart = isoDate.slice(0, 10);
  const [y, m, d] = datePart.split('-');
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

export function formatDateTimeMZ(isoDateTime: string | null | undefined): string {
  if (!isoDateTime) return '—';
  try {
    const dt = new Date(isoDateTime);
    return dt.toLocaleString('pt-MZ', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoDateTime;
  }
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const MONTHS_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export type PeriodPreset =
  | 'current_month'
  | 'previous_month'
  | 'last_3_months'
  | 'last_6_months'
  | 'current_year'
  | 'custom';

export function getPeriodRange(
  preset: PeriodPreset,
  customStart?: string,
  customEnd?: string
): { startDate: string; endDate: string; label: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth(); // 0-indexed

  const toISO = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  switch (preset) {
    case 'current_month': {
      const start = new Date(year, month, 1);
      const end = new Date(year, month + 1, 0);
      return {
        startDate: toISO(start),
        endDate: toISO(end),
        label: `${MONTHS_PT[month]} ${year}`,
      };
    }
    case 'previous_month': {
      const start = new Date(year, month - 1, 1);
      const end = new Date(year, month, 0);
      return {
        startDate: toISO(start),
        endDate: toISO(end),
        label: `${MONTHS_PT[start.getMonth()]} ${start.getFullYear()}`,
      };
    }
    case 'last_3_months': {
      const start = new Date(year, month - 2, 1);
      const end = new Date(year, month + 1, 0);
      return {
        startDate: toISO(start),
        endDate: toISO(end),
        label: 'Últimos 3 meses',
      };
    }
    case 'last_6_months': {
      const start = new Date(year, month - 5, 1);
      const end = new Date(year, month + 1, 0);
      return {
        startDate: toISO(start),
        endDate: toISO(end),
        label: 'Últimos 6 meses',
      };
    }
    case 'current_year': {
      return {
        startDate: `${year}-01-01`,
        endDate: `${year}-12-31`,
        label: `Ano ${year}`,
      };
    }
    case 'custom': {
      const s = customStart || `${year}-${String(month + 1).padStart(2, '0')}-01`;
      const e = customEnd || todayISO();
      return {
        startDate: s,
        endDate: e,
        label: `${formatDateMZ(s)} — ${formatDateMZ(e)}`,
      };
    }
  }
}
