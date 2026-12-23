import React, { useMemo, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { RotateCcw } from 'lucide-react';
import { formatMoney } from '../../domain/money.ts';
import { CategoryBreakdownItem, CurrencyCode } from '../../domain/types.ts';
import { EmptyState } from '../ui/Primitives.tsx';

interface Props {
  items: CategoryBreakdownItem[];
  currency: CurrencyCode;
  selectedCategoryId: string;
  onSelectCategory: (categoryId: string) => void;
}

type ChartShape = 'donut' | 'pie';

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: CategoryBreakdownItem }>;
  currency: CurrencyCode;
}

const BreakdownTooltip: React.FC<CustomTooltipProps> = ({ active, payload, currency }) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0].payload;
  return (
    <div className="rounded-xl bg-white dark:bg-[#1B1C1E] border border-[#C3C6CE]/80 dark:border-[#43474D] px-3 py-2 shadow-lg text-xs max-w-[210px]">
      <div className="flex items-center gap-2 font-semibold text-[#0F2942] dark:text-white">
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ backgroundColor: item.color }}
        />
        <span className="truncate">{item.categoryName}</span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-3 font-mono tabular-nums text-[#1B1C1E] dark:text-[#E3E2E4]">
        <span className="font-bold">{formatMoney(item.amountMinor, currency)}</span>
        <span className="text-[#74777E] dark:text-[#8D9198]">{item.sharePct} %</span>
      </div>
    </div>
  );
};

export const ExpenseBreakdownChart: React.FC<Props> = ({
  items,
  currency,
  selectedCategoryId,
  onSelectCategory,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [shape, setShape] = useState<ChartShape>('donut');

  const totalMinor = useMemo(
    () => items.reduce((sum, item) => sum + item.amountMinor, 0),
    [items]
  );

  const focusedId = hoveredId ?? (selectedCategoryId || null);
  const focusedItem = useMemo(
    () => (focusedId ? items.find((item) => item.categoryId === focusedId) ?? null : null),
    [items, focusedId]
  );

  const handleToggleCategory = (categoryId: string) => {
    onSelectCategory(selectedCategoryId === categoryId ? '' : categoryId);
  };

  if (items.length === 0 || totalMinor <= 0) {
    return (
      <div className="space-y-3 min-w-0">
        <h3 className="text-sm font-bold text-[#0F2942] dark:text-white">
          Répartition des dépenses ({currency})
        </h3>
        <EmptyState
          title="Aucune dépense"
          description={`Pas de dépense ${currency} enregistrée sur cette période.`}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-[#0F2942] dark:text-white">
            Répartition des dépenses ({currency})
          </h3>
          <p className="text-[11px] text-[#74777E] dark:text-[#8D9198]">
            Touchez une catégorie pour filtrer le rapport
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {selectedCategoryId && (
            <button
              type="button"
              onClick={() => onSelectCategory('')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#1B7A5E] dark:text-[#81D7B6] bg-[#EAF6F1] dark:bg-[#002E21]/60 cursor-pointer mc-press"
            >
              <RotateCcw className="w-3 h-3" />
              Tout
            </button>
          )}
          <div
            className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#F5F3F5] dark:bg-[#121315]"
            role="group"
            aria-label="Style du graphique"
          >
            {(
              [
                ['donut', 'Anneau'],
                ['pie', 'Disque'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setShape(id)}
                className={`px-2 py-1 text-[11px] font-semibold rounded-md cursor-pointer transition-colors ${
                  shape === id
                    ? 'bg-white dark:bg-[#292A2C] text-[#0F2942] dark:text-white shadow-xs'
                    : 'text-[#43474D] dark:text-[#C3C6CE]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Interactive Recharts Pie / Donut */}
      <div className="relative h-[220px] sm:h-[240px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={items}
              dataKey="amountMinor"
              nameKey="categoryName"
              cx="50%"
              cy="50%"
              innerRadius={shape === 'donut' ? '58%' : 0}
              outerRadius="86%"
              paddingAngle={items.length > 1 ? 2 : 0}
              cornerRadius={shape === 'donut' ? 5 : 0}
              isAnimationActive
              animationDuration={480}
              onClick={(_data, index) => {
                const entry = items[index];
                if (entry?.categoryId) handleToggleCategory(entry.categoryId);
              }}
              onMouseEnter={(_data, index) => {
                const entry = items[index];
                if (entry?.categoryId) setHoveredId(entry.categoryId);
              }}
              onMouseLeave={() => setHoveredId(null)}
            >
              {items.map((entry) => {
                const isFocused = !focusedId || focusedId === entry.categoryId;
                const isSelected = selectedCategoryId === entry.categoryId;
                return (
                  <Cell
                    key={entry.categoryId}
                    fill={entry.color}
                    fillOpacity={isFocused ? 1 : 0.32}
                    stroke={isSelected ? '#0F2942' : 'transparent'}
                    strokeWidth={isSelected ? 2.5 : 0}
                    style={{ cursor: 'pointer', transition: 'fill-opacity 180ms ease' }}
                  />
                );
              })}
            </Pie>
            <Tooltip content={<BreakdownTooltip currency={currency} />} />
          </PieChart>
        </ResponsiveContainer>

        {shape === 'donut' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
            {focusedItem ? (
              <>
                <span className="text-[11px] font-medium text-[#74777E] dark:text-[#8D9198] max-w-[120px] truncate">
                  {focusedItem.categoryName}
                </span>
                <span className="text-sm sm:text-base font-bold font-mono tabular-nums text-[#0F2942] dark:text-white leading-tight mt-0.5">
                  {formatMoney(focusedItem.amountMinor, currency)}
                </span>
                <span
                  className="text-[11px] font-semibold tabular-nums mt-0.5"
                  style={{ color: focusedItem.color }}
                >
                  {focusedItem.sharePct} %
                </span>
              </>
            ) : (
              <>
                <span className="text-[11px] font-medium text-[#74777E] dark:text-[#8D9198]">
                  Total dépenses
                </span>
                <span className="text-sm sm:text-base font-bold font-mono tabular-nums text-[#0F2942] dark:text-white leading-tight mt-0.5">
                  {formatMoney(totalMinor, currency)}
                </span>
                <span className="text-[11px] text-[#74777E] dark:text-[#8D9198] mt-0.5">
                  {items.length} catégorie{items.length > 1 ? 's' : ''}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Interactive Category Legend */}
      <ul className="space-y-1.5 max-h-[240px] overflow-y-auto pr-0.5 min-w-0">
        {items.map((item) => {
          const isSelected = selectedCategoryId === item.categoryId;
          const isDimmed = Boolean(focusedId && focusedId !== item.categoryId);
          return (
            <li key={item.categoryId} className="min-w-0">
              <button
                type="button"
                onClick={() => handleToggleCategory(item.categoryId)}
                onMouseEnter={() => setHoveredId(item.categoryId)}
                onMouseLeave={() => setHoveredId(null)}
                aria-pressed={isSelected}
                className={`w-full text-left rounded-xl px-2.5 py-2 transition-all duration-150 cursor-pointer mc-press border ${
                  isSelected
                    ? 'bg-[#E9F1FF] dark:bg-[#0F2942]/70 border-[#0F2942]/30 dark:border-[#B0C9E8]/40'
                    : 'bg-transparent hover:bg-[#F5F3F5] dark:hover:bg-[#292A2C]/60 border-transparent'
                } ${isDimmed ? 'opacity-55' : 'opacity-100'}`}
              >
                <div className="flex items-center justify-between gap-2 text-xs tabular-nums min-w-0">
                  <span className="flex items-center gap-2 min-w-0 flex-1">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="font-medium text-[#1B1C1E] dark:text-[#E3E2E4] truncate">
                      {item.categoryName}
                    </span>
                  </span>
                  <span className="font-mono font-semibold text-[#0F2942] dark:text-white whitespace-nowrap shrink-0">
                    {formatMoney(item.amountMinor, currency)}{' '}
                    <span className="text-[#74777E] dark:text-[#8D9198] font-normal">
                      ({item.sharePct} %)
                    </span>
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full rounded-full bg-[#EFEDF0] dark:bg-[#292A2C] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500 ease-out"
                    style={{
                      width: `${Math.max(2, Math.min(100, item.sharePct))}%`,
                      backgroundColor: item.color,
                    }}
                  />
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
