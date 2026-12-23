import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateFr, formatPeriodLabel } from '../domain/dates.ts';
import { getTransactionKindLabel, getWalletDisplayName } from '../domain/ledger.ts';
import { formatMoney, formatRateScaled } from '../domain/money.ts';
import { Category, FinancialReport, Wallet } from '../domain/types.ts';

function addPdfPageFooters(doc: jsPDF, label: string): void {
  const totalPages = doc.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFontSize(8);
  doc.setTextColor(116, 119, 126);
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.text(label, 14, pageHeight - 7);
    doc.text(`Page ${i} / ${totalPages}`, pageWidth - 14, pageHeight - 7, { align: 'right' });
  }
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? '');
  if (/[",;\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportTransactionsCsv(
  report: FinancialReport,
  wallets: Wallet[],
  categories: Category[]
): void {
  const wMap = new Map(wallets.map((w) => [w.id, w.name]));
  const cMap = new Map(categories.map((c) => [c.id, c.name]));

  const headers = [
    'Date effective',
    'Type',
    'Montant',
    'Devise',
    'Portefeuille',
    'Catégorie',
    'Périmètre',
    'Statut',
    'Référence',
    'Note',
  ];

  const rows = report.transactions.map((tx) => [
    tx.effectiveDate,
    getTransactionKindLabel(tx.kind),
    tx.currency === 'USD' ? (tx.amountMinor / 100).toFixed(2) : String(tx.amountMinor),
    tx.currency,
    getWalletDisplayName(tx.walletId, wMap, 'Portefeuille supprimé'),
    cMap.get(tx.categoryId) ?? '',
    tx.scope === 'business' ? 'Professionnel' : 'Personnel',
    tx.status === 'confirmed' ? 'Confirmée' : 'Annulée',
    tx.reference,
    tx.note,
  ]);

  const csvLines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(';'));
  const content = '\uFEFF' + csvLines.join('\r\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mycash-${report.periodStart}-${report.periodEnd}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportReportPdf(
  report: FinancialReport,
  wallets: Wallet[],
  categories: Category[],
  ownerName: string
): void {
  const wMap = new Map(wallets.map((w) => [w.id, w.name]));
  const cMap = new Map(categories.map((c) => [c.id, c.name]));
  const periodLabel = formatPeriodLabel(report.periodKind, report.periodStart, report.periodEnd);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // Institutional header bar (Expertise Plus navy)
  doc.setFillColor(15, 41, 66);
  doc.rect(0, 0, 210, 34, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(20);
  doc.setFont('helvetica', 'bold');
  doc.text('MyCash', 14, 15);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text('Mes finances, sous contrôle — Rapport financier', 14, 22);
  doc.text(`Période : ${periodLabel}`, 14, 28);

  doc.setTextColor(27, 28, 30);
  doc.setFontSize(9);
  doc.text(`Titulaire : ${ownerName}`, 14, 42);
  doc.text(`Fuseau : Africa/Lubumbashi (UTC+2)`, 14, 47);
  doc.text(`Généré le : ${formatDateFr(report.generatedAt.slice(0, 10))}`, 135, 42);
  doc.text(
    `Sync : ${report.hasPendingSync ? 'Opérations en attente incluses' : 'Synchronisé'}`,
    135,
    47
  );

  // Separate USD and CDF summary table (never combined)
  autoTable(doc, {
    startY: 54,
    head: [['Indicateur', 'Dollars américains (USD)', 'Francs congolais (CDF)']],
    body: [
      ['Solde d’ouverture', formatMoney(report.openingBalance.USD, 'USD'), formatMoney(report.openingBalance.CDF, 'CDF')],
      ['Revenus d’exploitation', formatMoney(report.income.USD, 'USD'), formatMoney(report.income.CDF, 'CDF')],
      ['Dépenses d’exploitation', formatMoney(report.expense.USD, 'USD'), formatMoney(report.expense.CDF, 'CDF')],
      ['Flux net de trésorerie', formatMoney(report.netCashflow.USD, 'USD', { signed: true }), formatMoney(report.netCashflow.CDF, 'CDF', { signed: true })],
      ['Solde de clôture', formatMoney(report.closingBalance.USD, 'USD'), formatMoney(report.closingBalance.CDF, 'CDF')],
      ['Dettes ouvertes (je dois)', formatMoney(report.openDebtsIOwe.USD, 'USD'), formatMoney(report.openDebtsIOwe.CDF, 'CDF')],
      ['Créances ouvertes (on me doit)', formatMoney(report.openReceivables.USD, 'USD'), formatMoney(report.openReceivables.CDF, 'CDF')],
    ],
    headStyles: { fillColor: [15, 41, 66], fontSize: 9 },
    styles: { fontSize: 9, cellPadding: 3 },
  });

  const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 115;

  if (report.activeRate) {
    doc.setFontSize(8.5);
    doc.setTextColor(67, 71, 77);
    doc.text(
      `Taux indicatif enregistré (non appliqué aux totaux ci-dessus) : 1 USD = ${formatRateScaled(report.activeRate.rateScaled)} (${report.activeRate.source}).`,
      14,
      lastY + 7
    );
  }

  const txBody = report.transactions
    .filter((tx) => tx.status === 'confirmed')
    .map((tx) => [
      tx.effectiveDate,
      getTransactionKindLabel(tx.kind),
      getWalletDisplayName(tx.walletId, wMap, 'Portefeuille supprimé'),
      cMap.get(tx.categoryId) ?? '-',
      tx.note.slice(0, 42),
      formatMoney(tx.amountMinor, tx.currency),
    ]);

  if (txBody.length > 0) {
    autoTable(doc, {
      startY: lastY + 13,
      head: [['Date', 'Type', 'Portefeuille', 'Catégorie', 'Note', 'Montant']],
      body: txBody,
      headStyles: { fillColor: [27, 122, 94], fontSize: 8.5 },
      styles: { fontSize: 8, cellPadding: 2.2 },
    });
  }

  addPdfPageFooters(doc, `MyCash — Rapport ${periodLabel}`);
  doc.save(`mycash-rapport-${report.periodStart}-${report.periodEnd}.pdf`);
}

export function exportTransactionsPdf(
  report: FinancialReport,
  wallets: Wallet[],
  categories: Category[],
  ownerName: string
): void {
  const wMap = new Map(wallets.map((w) => [w.id, w.name]));
  const cMap = new Map(categories.map((c) => [c.id, c.name]));
  const periodLabel = formatPeriodLabel(report.periodKind, report.periodStart, report.periodEnd);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFillColor(15, 41, 66);
  doc.rect(0, 0, 297, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text('MyCash — Journal détaillé des transactions', 14, 13);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Période : ${periodLabel}  ·  Titulaire : ${ownerName}`, 14, 21);
  doc.text(
    `Généré le ${formatDateFr(report.generatedAt.slice(0, 10))}  ·  Africa/Lubumbashi (UTC+2)`,
    14,
    26
  );

  const confirmedCount = report.transactions.filter((tx) => tx.status === 'confirmed').length;
  const cancelledCount = report.transactions.length - confirmedCount;

  doc.setTextColor(27, 28, 30);
  doc.setFontSize(9);
  doc.text(
    `${report.transactions.length} opération(s) (${confirmedCount} confirmée(s), ${cancelledCount} annulée(s))  ·  Revenus : ${formatMoney(
      report.income.USD,
      'USD'
    )} / ${formatMoney(report.income.CDF, 'CDF')}  ·  Dépenses : ${formatMoney(
      report.expense.USD,
      'USD'
    )} / ${formatMoney(report.expense.CDF, 'CDF')}`,
    14,
    38
  );

  const body = report.transactions.map((tx) => [
    formatDateFr(tx.effectiveDate),
    getTransactionKindLabel(tx.kind),
    getWalletDisplayName(tx.walletId, wMap, 'Portefeuille supprimé'),
    cMap.get(tx.categoryId) ?? '-',
    tx.scope === 'business' ? 'Pro' : 'Perso',
    tx.status === 'confirmed' ? 'Confirmée' : 'Annulée',
    tx.reference || '-',
    tx.note || '-',
    formatMoney(tx.amountMinor, tx.currency),
  ]);

  autoTable(doc, {
    startY: 43,
    head: [['Date', 'Type', 'Portefeuille', 'Catégorie', 'Périmètre', 'Statut', 'Référence', 'Note', 'Montant']],
    body: body.length > 0 ? body : [['-', '-', '-', '-', '-', '-', '-', 'Aucune transaction sur la période', '-']],
    headStyles: { fillColor: [27, 122, 94], fontSize: 8.5 },
    styles: { fontSize: 8, cellPadding: 2.3, overflow: 'linebreak' },
    columnStyles: {
      7: { cellWidth: 55 },
      8: { halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'body' && hookData.row.raw && Array.isArray(hookData.row.raw)) {
        if (hookData.row.raw[5] === 'Annulée') {
          hookData.cell.styles.textColor = [130, 130, 130];
        }
      }
    },
  });

  addPdfPageFooters(doc, `MyCash — Transactions ${periodLabel}`);
  doc.save(`mycash-transactions-${report.periodStart}-${report.periodEnd}.pdf`);
}
