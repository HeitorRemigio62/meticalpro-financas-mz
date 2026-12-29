import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { formatDateMZ, formatMT } from '../lib/money';
import type {
  AccountBalance,
  TitheSummary,
  TransactionCategory,
  TransactionRecord,
  TransferRecord,
} from '../types/finance';

interface ReportExportInput {
  periodLabel: string;
  userName: string;
  accounts: AccountBalance[];
  categories: TransactionCategory[];
  transactions: TransactionRecord[];
  transfers: TransferRecord[];
  titheSummary: TitheSummary;
  totals: {
    income: number;
    expenses: number;
    tithePaid: number;
    netFlow: number;
    totalReal: number;
    totalAvailable: number;
  };
}

function txCategoryLabel(tx: TransactionRecord, catMap: Map<string, string>): string {
  if (tx.is_transfer_fee) return 'Despesas financeiras — Taxas de transferência';
  if (tx.type === 'tithe_payment') return 'Dízimo';
  if (tx.type === 'loan_disbursement' || tx.type === 'loan_repayment') return 'Empréstimos';
  return tx.category_id ? catMap.get(tx.category_id) || '—' : '—';
}

function txTypeLabel(tx: TransactionRecord): string {
  if (tx.type === 'income') return 'Entrada';
  if (tx.type === 'tithe_payment') return 'Pagamento de Dízimo';
  if (tx.type === 'loan_disbursement') return 'Empréstimo concedido';
  if (tx.type === 'loan_repayment') return 'Devolução de empréstimo';
  if (tx.is_transfer_fee) return 'Taxa de Transferência';
  return 'Despesa';
}

export function exportReportToPDF(data: ReportExportInput) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const accMap = new Map(data.accounts.map((a) => [a.id, a.name]));
  const catMap = new Map(data.categories.map((c) => [c.id, c.name]));

  // Cabeçalho bancário azul-marinho
  doc.setFillColor(15, 37, 68);
  doc.rect(0, 0, 210, 32, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text('MeticalPro — Relatório Financeiro', 14, 14);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`Titular: ${data.userName || 'Utilizador'}   |   Período: ${data.periodLabel}`, 14, 22);
  doc.text(`Gerado em: ${new Date().toLocaleString('pt-MZ')}   |   Moeda: Metical (MT)`, 14, 28);

  // Resumo executivo
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text('1. Resumo Financeiro', 14, 42);

  autoTable(doc, {
    startY: 46,
    head: [['Indicador', 'Valor (MT)']],
    body: [
      ['Saldo Total Real (todas as contas)', formatMT(data.totals.totalReal)],
      ['Saldo Total Disponível', formatMT(data.totals.totalAvailable)],
      ['Total de Entradas no Período', formatMT(data.totals.income)],
      ['Total de Despesas no Período', formatMT(data.totals.expenses)],
      ['Dízimo Pendente (Global)', formatMT(data.titheSummary.total_pending)],
      ['Dízimo Entregue (Global)', formatMT(data.titheSummary.total_paid)],
      ['Resultado Líquido do Período', formatMT(data.totals.netFlow, { showSign: true })],
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 37, 68], textColor: 255 },
    styles: { fontSize: 9 },
  });

  // Carteiras e Contas
  const afterSummaryY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 110;
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text('2. Situação das Carteiras e Contas', 14, afterSummaryY + 10);

  autoTable(doc, {
    startY: afterSummaryY + 14,
    head: [['Conta', 'Saldo Real', 'Dízimo Reservado', 'Poupança Reservada', 'Disponível']],
    body: data.accounts.map((a) => [
      a.name,
      formatMT(a.real_balance),
      formatMT(a.tithe_reserved),
      formatMT(a.savings_reserved),
      formatMT(a.available_balance),
    ]),
    theme: 'striped',
    headStyles: { fillColor: [15, 37, 68], textColor: 255 },
    styles: { fontSize: 8.5 },
  });

  // Movimentações
  const afterAccountsY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 160;
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text(`3. Movimentações do Período (${data.transactions.length})`, 14, afterAccountsY + 10);

  autoTable(doc, {
    startY: afterAccountsY + 14,
    head: [['Data', 'Tipo', 'Descrição', 'Categoria', 'Conta', 'Valor']],
    body: data.transactions.map((t) => [
      formatDateMZ(t.transaction_date),
      txTypeLabel(t),
      t.description || '—',
      txCategoryLabel(t, catMap),
      accMap.get(t.account_id) || '—',
      formatMT(
        t.type === 'income' || t.type === 'loan_repayment' ? t.amount : -t.amount,
        { showSign: true }
      ),
    ]),
    theme: 'striped',
    headStyles: { fillColor: [15, 37, 68], textColor: 255 },
    styles: { fontSize: 8 },
  });

  doc.save(`relatorio-financeiro-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportReportToXLSX(data: ReportExportInput) {
  const accMap = new Map(data.accounts.map((a) => [a.id, a.name]));
  const catMap = new Map(data.categories.map((c) => [c.id, c.name]));

  const wb = XLSX.utils.book_new();

  // Folha 1: Resumo
  const summaryRows = [
    { Indicador: 'Período', Valor: data.periodLabel },
    { Indicador: 'Saldo Total Real (MT)', Valor: data.totals.totalReal },
    { Indicador: 'Saldo Total Disponível (MT)', Valor: data.totals.totalAvailable },
    { Indicador: 'Entradas no Período (MT)', Valor: data.totals.income },
    { Indicador: 'Despesas no Período (MT)', Valor: data.totals.expenses },
    { Indicador: 'Dízimo Reservado Global (MT)', Valor: data.titheSummary.total_reserved },
    { Indicador: 'Dízimo Entregue Global (MT)', Valor: data.titheSummary.total_paid },
    { Indicador: 'Dízimo Pendente Global (MT)', Valor: data.titheSummary.total_pending },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Resumo');

  // Folha 2: Carteiras
  const walletRows = data.accounts.map((a) => ({
    Conta: a.name,
    Tipo: a.account_type,
    'Saldo Inicial (MT)': a.initial_balance,
    'Saldo Real (MT)': a.real_balance,
    'Dízimo Reservado (MT)': a.tithe_reserved,
    'Poupança Reservada (MT)': a.savings_reserved,
    'Saldo Disponível (MT)': a.available_balance,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(walletRows), 'Carteiras');

  // Folha 3: Movimentações
  const txRows = data.transactions.map((t) => ({
    Data: formatDateMZ(t.transaction_date),
    Tipo: txTypeLabel(t),
    Descrição: t.description,
    Categoria: txCategoryLabel(t, catMap),
    Conta: accMap.get(t.account_id) || '',
    'Valor (MT)': t.type === 'income' || t.type === 'loan_repayment' ? t.amount : -t.amount,
    'Dízimo Aplicado': t.apply_tithe ? 'Sim' : 'Não',
    Observações: t.notes || '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(txRows), 'Movimentações');

  // Folha 4: Transferências
  const trRows = data.transfers.map((tr) => ({
    Data: formatDateMZ(tr.transfer_date),
    Origem: accMap.get(tr.from_account_id) || '',
    Destino: accMap.get(tr.to_account_id) || '',
    'Valor Transferido (MT)': tr.amount,
    'Taxa (MT)': tr.fee_amount,
    'Cobrança Taxa': tr.fee_mode === 'additional' ? 'Adicional' : 'Descontada do valor',
    'Total Descontado Origem (MT)': tr.total_debited,
    'Recebido no Destino (MT)': tr.net_received,
    'Reserva Poupança Acompanhada (MT)': tr.savings_reserve_transferred,
    'Reserva Dízimo Acompanhada (MT)': tr.tithe_reserve_transferred,
    Descrição: tr.description,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(trRows), 'Transferências');

  XLSX.writeFile(wb, `relatorio-financeiro-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportReportToCSV(data: ReportExportInput) {
  const accMap = new Map(data.accounts.map((a) => [a.id, a.name]));
  const catMap = new Map(data.categories.map((c) => [c.id, c.name]));

  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes('"') || str.includes(';') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headers = ['Data', 'Tipo', 'Descrição', 'Categoria', 'Conta', 'Valor (MT)', 'Dízimo', 'Observações'];
  const lines = [headers.join(';')];

  for (const t of data.transactions) {
    lines.push(
      [
        formatDateMZ(t.transaction_date),
        txTypeLabel(t),
        t.description,
        txCategoryLabel(t, catMap),
        accMap.get(t.account_id) || '',
        (t.type === 'income' || t.type === 'loan_repayment' ? t.amount : -t.amount).toFixed(2),
        t.apply_tithe ? 'Sim' : 'Não',
        t.notes || '',
      ]
        .map(escape)
        .join(';')
    );
  }

  // BOM UTF-8 para abrir correctamente acentos em Excel
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `movimentacoes-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
