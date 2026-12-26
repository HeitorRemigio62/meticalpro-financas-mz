import type { FinancialCommitment, PlannedMonthlyExpense } from '../types/finance';

export interface ProjectedCommitmentOccurrence {
  commitment: FinancialCommitment;
  occurrenceDate: string; // YYYY-MM-DD
  year: number;
  month: number;
  effectiveStatus: 'pending' | 'paid' | 'overdue' | 'cancelled';
  linkedPlannedExpense: PlannedMonthlyExpense | null;
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toISO(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * Projecta todas as ocorrências válidas de um compromisso num mês (year, month 1..12)
 * sem duplicar despesas planeadas já enviadas para Despesas do mês.
 */
export function getCommitmentsForMonth(
  commitments: FinancialCommitment[],
  plannedExpenses: PlannedMonthlyExpense[],
  year: number,
  month: number,
  today: string
): ProjectedCommitmentOccurrence[] {
  const monthStart = `${year}-${pad2(month)}-01`;
  const lastDay = daysInMonth(year, month);
  const monthEnd = `${year}-${pad2(month)}-${pad2(lastDay)}`;

  const plannedByCommitment = new Map<string, PlannedMonthlyExpense>();
  for (const pe of plannedExpenses) {
    if (pe.year === year && pe.month === month && pe.commitment_id) {
      plannedByCommitment.set(pe.commitment_id, pe);
    }
  }

  const out: ProjectedCommitmentOccurrence[] = [];

  for (const c of commitments) {
    if (!c.is_active) continue;
    const baseYear = Number(c.due_date.slice(0, 4));
    const baseMonth = Number(c.due_date.slice(5, 7));
    const baseDay = Number(c.due_date.slice(8, 10));

    const occurrences: string[] = [];

    if (c.frequency === 'once') {
      if (baseYear === year && baseMonth === month) {
        occurrences.push(c.due_date);
      }
    } else if (c.frequency === 'monthly') {
      if (c.due_date <= monthEnd) {
        const clamped = Math.min(baseDay, lastDay);
        occurrences.push(`${year}-${pad2(month)}-${pad2(clamped)}`);
      }
    } else if (c.frequency === 'annual') {
      if (baseMonth === month && c.due_date <= monthEnd) {
        const clamped = Math.min(baseDay, lastDay);
        occurrences.push(`${year}-${pad2(month)}-${pad2(clamped)}`);
      }
    } else if (c.frequency === 'weekly' || c.frequency === 'custom') {
      const stepDays = c.frequency === 'weekly' ? 7 : Math.max(1, c.custom_interval_days || 30);
      const cursor = new Date(`${c.due_date}T00:00:00`);
      const endObj = new Date(`${monthEnd}T00:00:00`);
      let safety = 0;
      while (cursor <= endObj && safety < 500) {
        const iso = toISO(cursor);
        if (iso >= monthStart && iso <= monthEnd) {
          occurrences.push(iso);
        }
        cursor.setDate(cursor.getDate() + stepDays);
        safety++;
      }
    }

    for (const occDate of occurrences) {
      const linked = plannedByCommitment.get(c.id) ?? null;
      let effectiveStatus: ProjectedCommitmentOccurrence['effectiveStatus'] = c.status;

      if (c.status === 'cancelled' || linked?.status === 'cancelled') {
        effectiveStatus = 'cancelled';
      } else if (linked?.status === 'paid' || (c.status === 'paid' && occDate === c.due_date)) {
        effectiveStatus = 'paid';
      } else if (occDate < today) {
        effectiveStatus = 'overdue';
      } else {
        effectiveStatus = 'pending';
      }

      out.push({
        commitment: c,
        occurrenceDate: occDate,
        year,
        month,
        effectiveStatus,
        linkedPlannedExpense: linked,
      });
    }
  }

  return out.sort((a, b) => a.occurrenceDate.localeCompare(b.occurrenceDate));
}

export function getUpcomingCommitments(
  commitments: FinancialCommitment[],
  plannedExpenses: PlannedMonthlyExpense[],
  today: string,
  withinDays: number
): ProjectedCommitmentOccurrence[] {
  const startYear = Number(today.slice(0, 4));
  const startMonth = Number(today.slice(5, 7));
  const endObj = new Date(`${today}T00:00:00`);
  endObj.setDate(endObj.getDate() + Math.max(0, withinDays));
  const horizonIso = toISO(endObj);
  const endYear = endObj.getFullYear();
  const endMonth = endObj.getMonth() + 1;

  const list1 = getCommitmentsForMonth(commitments, plannedExpenses, startYear, startMonth, today);
  const list2 =
    endYear !== startYear || endMonth !== startMonth
      ? getCommitmentsForMonth(commitments, plannedExpenses, endYear, endMonth, today)
      : [];

  return [...list1, ...list2].filter(
    (item) =>
      (item.effectiveStatus === 'pending' || item.effectiveStatus === 'overdue') &&
      item.occurrenceDate <= horizonIso
  );
}
