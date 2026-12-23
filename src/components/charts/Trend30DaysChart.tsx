import React, { useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { addDays, formatDateFr, formatShortDateFr, todayGomaDateKey } from '../../domain/dates.ts';
import { formatMoney } from '../../domain/money.ts';
import { CurrencyCode, Transaction } from '../../domain/types.ts';

interface Props {
  transactions: Transaction[];
  currency: CurrencyCode;
  onCurrencyChange: (currency: CurrencyCode) => void;
}

interface DayPoint {
  dateKey: string;
  label: string;
  Revenus: number;
  Dépenses: number;
  incomeMinor: number;
  expenseMinor: number;
}

interface TrendTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: DayPoint }>;
  currency: CurrencyCode;
}

const TrendTooltip: React.FC<TrendTooltipProps> = ({ active, payload, currency }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  const netMinor = point.incomeMinor - point.expenseMinor;
  return (
    <div className="rounded-xl bg-white dark:bg-[#1B1C1E] border border-[#C3C6CE]/80 dark:border-[#43474D] px-3 py-2.5 shadow-lg text-xs min-w-[175px]">
      <p className="font-semibold text-[#0F2942] dark:text-white mb-1.5">
        {formatDateFr(point.dateKey)}
      </p>
      <div className="space-y-1 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-3 text-[#1B7A5E] dark:text-[#81D7B6]">
          <span className="font-sans font-medium">Revenus</span>
          <span className="font-bold">+{formatMoney(point.incomeMinor, currency)}</span>
        </div>
        <div className="flex items-center justify-between gap-3 text-[#BA1A1A] dark:text-[#FFB4AB]">
          <span className="font-sans font-medium">Dépenses</span>
          <span className="font-bold">−{formatMoney(point.expenseMinor, currency)}</span>
        </div>
        <div className="pt-1 border-t border-[#EFEDF0] dark:border-[#292A2C] flex items-center justify-between gap-3 text-[#0F2942] dark:text-white">
          <span className="font-sans font-medium">Net</span>
          <span className="font-bold">{formatMoney(netMinor, currency, { signed: true })}</span>
        </div>
      </div>
    </div>
  );
};

export const Trend30DaysChart: React.FC<Props> = ({
  transactions,
  currency,
  onCurrencyChange,
}) => {
  const [showIncome, setShowIncome] = useState(true);
  const [showExpense, setShowExpense] = useState(true);

  const { data, totalIncomeMinor, totalExpenseMinor, hasActivity } = useMemo(() => {
    const today = todayGomaDateKey();
    const start = addDays(today, -29);
    const buckets = new Map<string, { incomeMinor: number; expenseMinor: number }>();

    for (let i = 0; i < 30; i += 1) {
      buckets.set(addDays(start, i), { incomeMinor: 0, expenseMinor: 0 });
    }

    for (const tx of transactions) {
      if (tx.status !== 'confirmed' || tx.currency !== currency) continue;
      if (tx.effectiveDate < start || tx.effectiveDate > today) continue;
      const bucket = buckets.get(tx.effectiveDate);
      if (!bucket) continue;
      if (tx.kind === 'income') {
        bucket.incomeMinor += tx.amountMinor;
      } else if (tx.kind === 'expense' || tx.kind === 'fee_expense') {
        bucket.expenseMinor += tx.amountMinor;
      }
    }

    const divisor = currency === 'USD' ? 100 : 1;
    let totalIn = 0;
    let totalOut = 0;
    const points: DayPoint[] = [];

    buckets.forEach((vals, dateKey) => {
      totalIn += vals.incomeMinor;
      totalOut += vals.expenseMinor;
      points.push({
        dateKey,
        label: formatShortDateFr(dateKey),
        Revenus: vals.incomeMinor / divisor,
        Dépenses: vals.expenseMinor / divisor,
        incomeMinor: vals.incomeMinor,
        expenseMinor: vals.expenseMinor,
      });
    });

    return {
      data: points,
      totalIncomeMinor: totalIn,
      totalExpenseMinor: totalOut,
      hasActivity: totalIn > 0 || totalOut > 0,
    };
  }, [transactions, currency]);

  const netMinor = totalIncomeMinor - totalExpenseMinor;

  return (
    <div className="space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-[#0F2942] dark:text-white">
            Évolution sur les 30 derniers jours
          </h2>
          <p className="text-xs text-[#43474D] dark:text-[#C3C6CE]">
            Courbe quotidienne des revenus et dépenses ({currency})
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#F5F3F5] dark:bg-[#121315] shrink-0">
          {(['USD', 'CDF'] as const).map((cur) => (
            <button
              key={cur}
              type="button"
              onClick={() => onCurrencyChange(cur)}
              className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer mc-press ${
                currency === cur
                  ? 'bg-white dark:bg-[#292A2C] text-[#0F2942] dark:text-white shadow-xs'
                  : 'text-[#43474D] dark:text-[#C3C6CE]'
              }`}
            >
              {cur}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive series toggle & 30-day totals */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 min-w-0">
        <button
          type="button"
          onClick={() => setShowIncome((v) => !v)}
          aria-pressed={showIncome}
          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition-all cursor-pointer mc-press ${
            showIncome
              ? 'bg-[#EAF6F1]/80 dark:bg-[#002E21]/45 border-[#1B7A5E]/35 text-[#00513C] dark:text-[#81D7B6]'
              : 'bg-[#F5F3F5]/60 dark:bg-[#121315] border-transparent text-[#74777E] opacity-60'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 font-semibold truncate">
            <TrendingUp className="w-3.5 h-3.5 shrink-0" />
            Revenus 30j
          </span>
          <span className="font-mono font-bold tabular-nums whitespace-nowrap shrink-0">
            {formatMoney(totalIncomeMinor, currency)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setShowExpense((v) => !v)}
          aria-pressed={showExpense}
          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition-all cursor-pointer mc-press ${
            showExpense
              ? 'bg-[#FFDAD6]/45 dark:bg-[#93000A]/30 border-[#BA1A1A]/25 text-[#BA1A1A] dark:text-[#FFB4AB]'
              : 'bg-[#F5F3F5]/60 dark:bg-[#121315] border-transparent text-[#74777E] opacity-60'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 font-semibold truncate">
            <TrendingDown className="w-3.5 h-3.5 shrink-0" />
            Dépenses 30j
          </span>
          <span className="font-mono font-bold tabular-nums whitespace-nowrap shrink-0">
            {formatMoney(totalExpenseMinor, currency)}
          </span>
        </button>

        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F5F3F5] dark:bg-[#121315] text-xs">
          <span className="font-semibold text-[#43474D] dark:text-[#C3C6CE] truncate">
            Solde net 30j
          </span>
          <span
            className={`font-mono font-bold tabular-nums whitespace-nowrap shrink-0 ${
              netMinor >= 0
                ? 'text-[#1B7A5E] dark:text-[#81D7B6]'
                : 'text-[#BA1A1A] dark:text-[#FFB4AB]'
            }`}
          >
            {formatMoney(netMinor, currency, { signed: true })}
          </span>
        </div>
      </div>

      {/* Recharts 30-day Line/Area Chart */}
      <div className="h-[240px] sm:h-[270px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 10, right: 10, left: -6, bottom: 2 }}>
            <defs>
              <linearGradient id={`mcIncomeGrad-${currency}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#1B7A5E" stopOpacity={0.22} />
                <stop offset="95%" stopColor="#1B7A5E" stopOpacity={0} />
              </linearGradient>
              <linearGradient id={`mcExpenseGrad-${currency}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#BA1A1A" stopOpacity={0.18} />
                <stop offset="95%" stopColor="#BA1A1A" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#E3E2E4" strokeOpacity={0.65} vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 10.5, fill: '#74777E' }}
              interval={4}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              tick={{ fontSize: 10.5, fill: '#74777E' }}
              width={52}
              tickLine={false}
              axisLine={false}
              allowDecimals={currency === 'USD'}
            />
            <Tooltip content={<TrendTooltip currency={currency} />} />
            {showIncome && (
              <Area
                type="monotone"
                dataKey="Revenus"
                fill={`url(#mcIncomeGrad-${currency})`}
                stroke="none"
                isAnimationActive
                animationDuration={800}
              />
            )}
            {showExpense && (
              <Area
                type="monotone"
                dataKey="Dépenses"
                fill={`url(#mcExpenseGrad-${currency})`}
                stroke="none"
                isAnimationActive
                animationDuration={850}
              />
            )}
            {showIncome && (
              <Line
                type="monotone"
                dataKey="Revenus"
                stroke="#1B7A5E"
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 5, fill: '#1B7A5E', stroke: '#FFFFFF', strokeWidth: 2 }}
                isAnimationActive
                animationDuration={900}
              />
            )}
            {showExpense && (
              <Line
                type="monotone"
                dataKey="Dépenses"
                stroke="#BA1A1A"
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 5, fill: '#BA1A1A', stroke: '#FFFFFF', strokeWidth: 2 }}
                isAnimationActive
                animationDuration={950}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {!hasActivity && (
        <p className="text-center text-xs text-[#74777E] dark:text-[#8D9198] -mt-2">
          Aucun revenu ni dépense {currency} sur les 30 derniers jours. Les courbes s’animeront dès
          votre première écriture.
        </p>
      )}
    </div>
  );
};
