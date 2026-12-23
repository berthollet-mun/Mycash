import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Mail,
  MessageSquare,
  Sparkles,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ExpenseBreakdownChart } from '../charts/ExpenseBreakdownChart.tsx';
import {
  formatPeriodLabel,
  getPeriodRange,
  shiftPeriodAnchor,
  todayGomaDateKey,
} from '../../domain/dates.ts';
import { generateFinancialReport } from '../../domain/ledger.ts';
import { formatMoney } from '../../domain/money.ts';
import {
  Category,
  CurrencyCode,
  Debt,
  DebtPayment,
  ExchangeRate,
  PeriodKind,
  Transaction,
  Wallet,
} from '../../domain/types.ts';
import { askAssistantSummary } from '../../services/ai.ts';
import {
  exportReportPdf,
  exportTransactionsCsv,
  exportTransactionsPdf,
} from '../../services/exports.ts';
import {
  ChatAppNotConfiguredError,
  ChatSpace,
  WorkspaceAuthError,
  buildReportEmailText,
  listGoogleChatSpaces,
  postMessageToGoogleChat,
  sendReportViaGmail,
} from '../../services/workspace.ts';
import { useActionLoading } from '../ActionLoadingProvider.tsx';
import {
  Button,
  Card,
  ConfirmModal,
  EmptyState,
  FieldLabel,
  Input,
  Modal,
  Select,
} from '../ui/Primitives.tsx';

interface Props {
  ownerName: string;
  userEmail: string;
  wallets: Wallet[];
  transactions: Transaction[];
  categories: Category[];
  debts: Debt[];
  debtPayments: DebtPayment[];
  exchangeRates: ExchangeRate[];
  pendingTxIds: Set<string>;
  assistantEnabled: boolean;
  onRequireReauth: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const ReportsView: React.FC<Props> = ({
  ownerName,
  userEmail,
  wallets,
  transactions,
  categories,
  debts,
  debtPayments,
  exchangeRates,
  pendingTxIds,
  assistantEnabled,
  onRequireReauth,
  onToast,
}) => {
  const { runWithLoading } = useActionLoading();
  const [periodKind, setPeriodKind] = useState<PeriodKind>('month');
  const [anchor, setAnchor] = useState(todayGomaDateKey());
  const [customStart, setCustomStart] = useState(todayGomaDateKey());
  const [customEnd, setCustomEnd] = useState(todayGomaDateKey());
  const [walletFilterId, setWalletFilterId] = useState('');
  const [categoryFilterId, setCategoryFilterId] = useState('');
  const [chartCurrency, setChartCurrency] = useState<CurrencyCode>('USD');

  // Gmail modal
  const [gmailOpen, setGmailOpen] = useState(false);
  const [gmailTo, setGmailTo] = useState(userEmail);
  const [sendingGmail, setSendingGmail] = useState(false);

  // Google Chat modal
  const [chatOpen, setChatOpen] = useState(false);
  const [chatSpaces, setChatSpaces] = useState<ChatSpace[]>([]);
  const [selectedSpace, setSelectedSpace] = useState('');
  const [chatError, setChatError] = useState<{ message: string; consoleUrl?: string } | null>(null);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatConfirmOpen, setChatConfirmOpen] = useState(false);

  // Assistant summary
  const [aiText, setAiText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  const range = useMemo(() => {
    if (periodKind === 'custom') {
      return customStart <= customEnd
        ? { start: customStart, end: customEnd }
        : { start: customEnd, end: customStart };
    }
    return getPeriodRange(periodKind, anchor);
  }, [periodKind, anchor, customStart, customEnd]);

  const report = useMemo(
    () =>
      generateFinancialReport({
        periodKind,
        periodStart: range.start,
        periodEnd: range.end,
        wallets,
        transactions,
        categories,
        debts,
        debtPayments,
        exchangeRates,
        pendingTransactionIds: pendingTxIds,
        walletFilterId,
        categoryFilterId,
      }),
    [
      periodKind,
      range,
      wallets,
      transactions,
      categories,
      debts,
      debtPayments,
      exchangeRates,
      pendingTxIds,
      walletFilterId,
      categoryFilterId,
    ]
  );

  const periodLabel = formatPeriodLabel(periodKind, report.periodStart, report.periodEnd);
  const emailDraft = useMemo(() => buildReportEmailText(report, ownerName), [report, ownerName]);

  const barData = report.series.map((p) => ({
    label: p.label,
    Revenus: chartCurrency === 'USD' ? p.incomeUSD / 100 : p.incomeCDF,
    Dépenses: chartCurrency === 'USD' ? p.expenseUSD / 100 : p.expenseCDF,
  }));

  const pieReport = useMemo(
    () =>
      categoryFilterId
        ? generateFinancialReport({
            periodKind,
            periodStart: range.start,
            periodEnd: range.end,
            wallets,
            transactions,
            categories,
            debts,
            debtPayments,
            exchangeRates,
            pendingTransactionIds: pendingTxIds,
            walletFilterId,
          })
        : report,
    [
      categoryFilterId,
      periodKind,
      range,
      wallets,
      transactions,
      categories,
      debts,
      debtPayments,
      exchangeRates,
      pendingTxIds,
      walletFilterId,
      report,
    ]
  );

  const pieData =
    chartCurrency === 'USD' ? pieReport.expenseByCategoryUSD : pieReport.expenseByCategoryCDF;

  const handleSendGmail = async () => {
    setSendingGmail(true);
    try {
      await runWithLoading('Envoi du rapport par Gmail…', () =>
        sendReportViaGmail({
          toEmail: gmailTo,
          subject: emailDraft.subject,
          bodyText: emailDraft.bodyText,
        })
      );
      setGmailOpen(false);
      onToast(`Rapport envoyé à ${gmailTo} via Gmail.`);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        setGmailOpen(false);
        onToast(err.message);
        await onRequireReauth();
      } else {
        onToast(err instanceof Error ? err.message : "Erreur d'envoi Gmail.");
      }
    } finally {
      setSendingGmail(false);
    }
  };

  const openChatModal = async () => {
    setChatOpen(true);
    setChatError(null);
    setChatLoading(true);
    try {
      const spaces = await runWithLoading('Chargement des espaces Google Chat…', () =>
        listGoogleChatSpaces()
      );
      setChatSpaces(spaces);
      setSelectedSpace(spaces[0]?.name || '');
    } catch (err) {
      if (err instanceof ChatAppNotConfiguredError) {
        setChatError({ message: err.message, consoleUrl: err.consoleUrl });
      } else if (err instanceof WorkspaceAuthError) {
        setChatError({ message: err.message });
      } else {
        setChatError({
          message: err instanceof Error ? err.message : 'Google Chat indisponible.',
        });
      }
    } finally {
      setChatLoading(false);
    }
  };

  const handleSendChat = async () => {
    if (!selectedSpace) return;
    setChatLoading(true);
    try {
      await runWithLoading('Publication sur Google Chat…', () =>
        postMessageToGoogleChat(selectedSpace, `${emailDraft.subject}\n\n${emailDraft.bodyText}`)
      );
      setChatConfirmOpen(false);
      setChatOpen(false);
      onToast('Résumé publié dans Google Chat.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur Google Chat.');
    } finally {
      setChatLoading(false);
    }
  };

  const handleGenerateAiSummary = async () => {
    setAiBusy(true);
    setAiText('');
    try {
      const res = await runWithLoading('Génération de la synthèse…', () =>
        askAssistantSummary({
          period: periodLabel,
          incomeUSD: formatMoney(report.income.USD, 'USD'),
          expenseUSD: formatMoney(report.expense.USD, 'USD'),
          incomeCDF: formatMoney(report.income.CDF, 'CDF'),
          expenseCDF: formatMoney(report.expense.CDF, 'CDF'),
          topCategoriesUSD: report.expenseByCategoryUSD.slice(0, 5).map((c) => ({
            name: c.categoryName,
            amount: formatMoney(c.amountMinor, 'USD'),
          })),
          topCategoriesCDF: report.expenseByCategoryCDF.slice(0, 5).map((c) => ({
            name: c.categoryName,
            amount: formatMoney(c.amountMinor, 'CDF'),
          })),
          openDebtsUSD: formatMoney(report.openDebtsIOwe.USD, 'USD'),
          openDebtsCDF: formatMoney(report.openDebtsIOwe.CDF, 'CDF'),
          openReceivablesUSD: formatMoney(report.openReceivables.USD, 'USD'),
          openReceivablesCDF: formatMoney(report.openReceivables.CDF, 'CDF'),
        })
      );
      setAiText(res);
    } catch (err) {
      setAiText(err instanceof Error ? err.message : 'Assistant indisponible.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleExportPdf = async () => {
    await runWithLoading('Préparation du rapport PDF A4…', async () => {
      exportReportPdf(report, wallets, categories, ownerName);
    });
    onToast('Rapport PDF exporté.');
  };

  const handleExportTransactionsPdf = async () => {
    await runWithLoading('Préparation du PDF des transactions…', async () => {
      exportTransactionsPdf(report, wallets, categories, ownerName);
    });
    onToast('Journal des transactions exporté en PDF.');
  };

  const handleExportCsv = async () => {
    await runWithLoading('Préparation du fichier CSV…', async () => {
      exportTransactionsCsv(report, wallets, categories);
    });
    onToast('Export CSV généré.');
  };

  return (
    <div className="space-y-4 sm:space-y-5 w-full min-w-0 max-w-full">
      {/* Period & filters */}
      <Card className="p-3.5 sm:p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5F3F5] dark:bg-[#121315] max-w-full overflow-x-auto no-scrollbar">
            {(
              [
                ['day', 'Jour'],
                ['week', 'Semaine'],
                ['month', 'Mois'],
                ['year', 'Année'],
                ['custom', 'Personnalisé'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setPeriodKind(k)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                  periodKind === k
                    ? 'bg-white dark:bg-[#292A2C] text-[#0F2942] dark:text-white shadow-xs'
                    : 'text-[#43474D] dark:text-[#C3C6CE]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {periodKind !== 'custom' ? (
            <div className="flex items-center justify-between sm:justify-start gap-2 w-full sm:w-auto min-w-0">
              <button
                type="button"
                aria-label="Période précédente"
                onClick={() => setAnchor(shiftPeriodAnchor(periodKind, anchor, -1))}
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-[#C3C6CE] dark:border-[#43474D] cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold flex-1 sm:flex-none sm:min-w-[140px] text-center capitalize truncate">
                {periodLabel}
              </span>
              <button
                type="button"
                aria-label="Période suivante"
                onClick={() => setAnchor(shiftPeriodAnchor(periodKind, anchor, 1))}
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-[#C3C6CE] dark:border-[#43474D] cursor-pointer shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:flex sm:items-center gap-2 w-full sm:w-auto">
              <Input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className="w-full sm:w-auto min-h-[38px]" />
              <span className="text-xs text-center">à</span>
              <Input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className="w-full sm:w-auto min-h-[38px]" />
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center min-w-0">
          <Select value={walletFilterId} onChange={(e) => setWalletFilterId(e.target.value)}>
            <option value="">Tous les portefeuilles</option>
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.currency})
              </option>
            ))}
          </Select>
          <Select value={categoryFilterId} onChange={(e) => setCategoryFilterId(e.target.value)}>
            <option value="">Toutes les catégories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <p className="text-xs text-[#74777E] dark:text-[#8D9198]">
            Fuseau : Africa/Lubumbashi (UTC+2) · {report.hasPendingSync ? 'Opérations en attente incluses' : 'Synchronisé'}
          </p>
        </div>
      </Card>

      {/* Export & Workspace actions */}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="sm" onClick={handleExportPdf}>
          <Download className="w-4 h-4" />
          Rapport PDF
        </Button>
        <Button variant="secondary" size="sm" onClick={handleExportTransactionsPdf}>
          <FileText className="w-4 h-4" />
          Transactions PDF
        </Button>
        <Button variant="secondary" size="sm" onClick={handleExportCsv}>
          <FileSpreadsheet className="w-4 h-4" />
          Exporter CSV
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setGmailOpen(true)}>
          <Mail className="w-4 h-4" />
          Envoyer par Gmail
        </Button>
        <Button variant="secondary" size="sm" onClick={openChatModal}>
          <MessageSquare className="w-4 h-4" />
          Partager sur Chat
        </Button>
        {assistantEnabled && (
          <Button variant="emerald" size="sm" onClick={handleGenerateAiSummary} disabled={aiBusy}>
            <Sparkles className="w-4 h-4" />
            {aiBusy ? 'Synthèse…' : 'Synthèse IA'}
          </Button>
        )}
      </div>

      {aiText && (
        <Card variant="emerald" className="p-4">
          <p className="text-xs font-semibold text-[#00513C] dark:text-[#81D7B6] mb-1">
            Observation MyCash Assistant (calculs officiels ci-dessous)
          </p>
          <p className="text-sm text-[#1B1C1E] dark:text-[#E3E2E4] leading-relaxed">{aiText}</p>
        </Card>
      )}

      {/* Separated USD & CDF summary matrix */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#EFEDF0] dark:border-[#292A2C] text-xs font-semibold text-[#43474D] dark:text-[#C3C6CE]">
                <th className="py-3 px-4">Indicateur</th>
                <th className="py-3 px-4 text-right">USD</th>
                <th className="py-3 px-4 text-right">CDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEDF0] dark:divide-[#292A2C] text-sm tabular-nums">
              <tr>
                <td className="py-2.5 px-4">Solde d’ouverture</td>
                <td className="py-2.5 px-4 text-right font-mono">{formatMoney(report.openingBalance.USD, 'USD')}</td>
                <td className="py-2.5 px-4 text-right font-mono">{formatMoney(report.openingBalance.CDF, 'CDF')}</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4">Revenus d’exploitation</td>
                <td className="py-2.5 px-4 text-right font-mono text-[#1B7A5E] dark:text-[#81D7B6]">{formatMoney(report.income.USD, 'USD')}</td>
                <td className="py-2.5 px-4 text-right font-mono text-[#1B7A5E] dark:text-[#81D7B6]">{formatMoney(report.income.CDF, 'CDF')}</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4">Dépenses d’exploitation</td>
                <td className="py-2.5 px-4 text-right font-mono text-[#BA1A1A] dark:text-[#FFB4AB]">{formatMoney(report.expense.USD, 'USD')}</td>
                <td className="py-2.5 px-4 text-right font-mono text-[#BA1A1A] dark:text-[#FFB4AB]">{formatMoney(report.expense.CDF, 'CDF')}</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4">Flux net de trésorerie</td>
                <td className="py-2.5 px-4 text-right font-mono font-semibold">{formatMoney(report.netCashflow.USD, 'USD', { signed: true })}</td>
                <td className="py-2.5 px-4 text-right font-mono font-semibold">{formatMoney(report.netCashflow.CDF, 'CDF', { signed: true })}</td>
              </tr>
              <tr className="bg-[#F5F3F5]/60 dark:bg-[#121315]">
                <td className="py-2.5 px-4 font-semibold">Solde de clôture</td>
                <td className="py-2.5 px-4 text-right font-mono font-bold">{formatMoney(report.closingBalance.USD, 'USD')}</td>
                <td className="py-2.5 px-4 text-right font-mono font-bold">{formatMoney(report.closingBalance.CDF, 'CDF')}</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 text-[#43474D] dark:text-[#C3C6CE]">Transferts internes (exclus des dépenses)</td>
                <td className="py-2.5 px-4 text-right font-mono text-xs">{formatMoney(report.transfersTotal.USD, 'USD')}</td>
                <td className="py-2.5 px-4 text-right font-mono text-xs">{formatMoney(report.transfersTotal.CDF, 'CDF')}</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 text-[#43474D] dark:text-[#C3C6CE]">Dettes ouvertes / Créances ouvertes</td>
                <td className="py-2.5 px-4 text-right font-mono text-xs">
                  {formatMoney(report.openDebtsIOwe.USD, 'USD')} / {formatMoney(report.openReceivables.USD, 'USD')}
                </td>
                <td className="py-2.5 px-4 text-right font-mono text-xs">
                  {formatMoney(report.openDebtsIOwe.CDF, 'CDF')} / {formatMoney(report.openReceivables.CDF, 'CDF')}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {/* Charts */}
      <div className="flex items-center gap-1 p-1 rounded-lg bg-[#F5F3F5] dark:bg-[#1B1C1E] w-fit">
        {(['USD', 'CDF'] as const).map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setChartCurrency(c)}
            className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
              chartCurrency === c
                ? 'bg-white dark:bg-[#292A2C] text-[#0F2942] dark:text-white shadow-xs'
                : 'text-[#43474D] dark:text-[#C3C6CE]'
            }`}
          >
            Graphiques {c}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-w-0">
        <Card className="lg:col-span-7 p-4 sm:p-5 mc-card-pad min-w-0 overflow-hidden">
          <h3 className="text-sm font-bold text-[#0F2942] dark:text-white mb-4">
            Évolution revenus vs dépenses ({chartCurrency})
          </h3>
          {barData.length === 0 ? (
            <EmptyState title="Aucune donnée sur cette période" description="Ajoutez des opérations pour voir le graphique." />
          ) : (
            <div className="h-[260px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E3E2E4" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#74777E' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#74777E' }} width={52} />
                  <Tooltip />
                  <Bar dataKey="Revenus" fill="#1B7A5E" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Dépenses" fill="#BA1A1A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-5 p-4 sm:p-5 mc-card-pad min-w-0 overflow-hidden">
          <ExpenseBreakdownChart
            items={pieData}
            currency={chartCurrency}
            selectedCategoryId={categoryFilterId}
            onSelectCategory={setCategoryFilterId}
          />
        </Card>
      </div>

      {/* Gmail confirmation modal */}
      <ConfirmModal
        open={gmailOpen}
        onClose={() => setGmailOpen(false)}
        onConfirm={handleSendGmail}
        title="Envoyer le rapport par Gmail ?"
        description="Un e-mail texte contenant uniquement le résumé de cette période sera envoyé via votre compte Google."
        confirmLabel="Envoyer l’e-mail"
        busy={sendingGmail}
      >
        <div className="space-y-2">
          <FieldLabel htmlFor="gmail-to">Destinataire</FieldLabel>
          <Input id="gmail-to" type="email" value={gmailTo} onChange={(e) => setGmailTo(e.target.value)} required />
          <p className="text-xs text-[#74777E]">Objet : {emailDraft.subject}</p>
        </div>
      </ConfirmModal>

      {/* Google Chat modal */}
      <Modal open={chatOpen} onClose={() => setChatOpen(false)} title="Partager sur Google Chat" maxWidthClass="max-w-md">
        <div className="space-y-4">
          {chatLoading && <p className="text-sm text-[#43474D]">Chargement des espaces Google Chat…</p>}
          {chatError && (
            <div className="space-y-2 text-sm text-[#BA1A1A] dark:text-[#FFB4AB]">
              <p>{chatError.message}</p>
              {chatError.consoleUrl && (
                <a
                  href={chatError.consoleUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-semibold underline text-[#0F2942] dark:text-[#B0C9E8] block"
                >
                  Ouvrir la configuration Google Chat API dans Google Cloud Console
                </a>
              )}
              <Button variant="secondary" size="sm" onClick={onRequireReauth}>
                Reconnecter Google
              </Button>
            </div>
          )}
          {!chatLoading && !chatError && chatSpaces.length === 0 && (
            <p className="text-sm text-[#43474D]">Aucun espace Google Chat accessible.</p>
          )}
          {!chatLoading && !chatError && chatSpaces.length > 0 && (
            <>
              <div>
                <FieldLabel>Espace Google Chat</FieldLabel>
                <Select value={selectedSpace} onChange={(e) => setSelectedSpace(e.target.value)}>
                  {chatSpaces.map((sp) => (
                    <option key={sp.name} value={sp.name}>
                      {sp.displayName || sp.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setChatOpen(false)}>Annuler</Button>
                <Button variant="emerald" onClick={() => setChatConfirmOpen(true)}>Continuer</Button>
              </div>
            </>
          )}
        </div>
      </Modal>

      <ConfirmModal
        open={chatConfirmOpen}
        onClose={() => setChatConfirmOpen(false)}
        onConfirm={handleSendChat}
        title="Publier ce résumé dans Google Chat ?"
        description="Le résumé financier chiffré de la période sera publié dans l’espace sélectionné."
        confirmLabel="Publier"
        busy={chatLoading}
      />
    </div>
  );
};
