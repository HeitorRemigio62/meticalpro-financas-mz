/**
 * Utilitários para validação e normalização exclusiva de números de telemóvel
 * moçambicanos (+258). Nunca aceita outros indicativos internacionais.
 */

export const MZ_COUNTRY_CODE = '+258';

// Operadoras móveis em Moçambique: 82/83 (Tmcel), 84/85 (Vodacom), 86/87 (Movitel)
const MZ_NATIONAL_REGEX = /^8[2-7]\d{7}$/;
const MZ_E164_REGEX = /^\+2588[2-7]\d{7}$/;

/**
 * Extrai apenas os dígitos nacionais (9 dígitos) de uma entrada do utilizador.
 * Se o utilizador colar "+258841234567" ou "258841234567", remove o prefixo 258
 * se e só se tiver 12 dígitos começados por 258.
 */
export function extractMzNationalDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('258') && digits.length === 12) {
    return digits.slice(3);
  }
  return digits.slice(0, 9);
}

/**
 * Formata os dígitos nacionais para apresentação visual limpa: "84 123 4567"
 */
export function formatMzNationalDisplay(raw: string): string {
  const d = extractMzNationalDigits(raw);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)} ${d.slice(2)}`;
  return `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 9)}`;
}

/**
 * Normaliza para formato internacional E.164 moçambicano: "+258841234567".
 * Rejeita números com outros indicativos estrangeiros (ex.: +27, +351).
 */
export function normalizeMzPhone(raw: string): {
  e164: string;
  national: string;
  valid: boolean;
  error: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      e164: '',
      national: '',
      valid: false,
      error: 'Introduza o número de telemóvel moçambicano (+258).',
    };
  }

  // Rejeitar explicitamente indicativos de outros países
  if (trimmed.startsWith('+') && !trimmed.startsWith('+258')) {
    return {
      e164: '',
      national: '',
      valid: false,
      error: 'Apenas números de Moçambique (+258) são suportados.',
    };
  }
  if (trimmed.startsWith('00') && !trimmed.startsWith('00258')) {
    return {
      e164: '',
      national: '',
      valid: false,
      error: 'Apenas números de Moçambique (+258) são suportados.',
    };
  }

  let digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('00258')) {
    digits = digits.slice(5);
  } else if (digits.startsWith('258') && digits.length >= 12) {
    digits = digits.slice(3);
  }

  if (digits.length < 9) {
    return {
      e164: '',
      national: digits,
      valid: false,
      error: 'Número incompleto. Introduza os 9 dígitos do telemóvel (ex.: 84 123 4567).',
    };
  }

  if (digits.length > 9 || !MZ_NATIONAL_REGEX.test(digits)) {
    return {
      e164: '',
      national: digits,
      valid: false,
      error: 'Número moçambicano inválido. Use 9 dígitos iniciados por 82, 83, 84, 85, 86 ou 87.',
    };
  }

  const e164 = `${MZ_COUNTRY_CODE}${digits}`;
  return {
    e164,
    national: digits,
    valid: MZ_E164_REGEX.test(e164),
    error: null,
  };
}

export function formatMzPhoneFull(e164OrRaw: string | null | undefined): string {
  if (!e164OrRaw) return 'Não associado';
  const norm = normalizeMzPhone(e164OrRaw);
  if (!norm.valid) return e164OrRaw;
  return `+258 ${formatMzNationalDisplay(norm.national)}`;
}
