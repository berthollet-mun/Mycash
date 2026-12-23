export interface ParsedDraftItem {
  kind: 'expense' | 'income';
  amountText: string;
  currency: 'USD' | 'CDF';
  suggestedCategoryName: string;
  note: string;
  uncertaintyNote: string;
}

export interface ReceiptExtraction {
  amountText: string;
  currency: 'USD' | 'CDF';
  effectiveDate: string;
  merchant: string;
  suggestedCategoryName: string;
  reference: string;
  summary: string;
  uncertainFields: string[];
}

export async function checkAiHealth(): Promise<{ ok: boolean; aiConfigured: boolean; model: string }> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return { ok: false, aiConfigured: false, model: '' };
    return (await res.json()) as { ok: boolean; aiConfigured: boolean; model: string };
  } catch {
    return { ok: false, aiConfigured: false, model: '' };
  }
}

export async function parseNaturalLanguageDrafts(
  text: string,
  categories: string[]
): Promise<ParsedDraftItem[]> {
  const res = await fetch('/api/ai/parse-draft', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, categories }),
  });
  const data = (await res.json()) as { drafts?: ParsedDraftItem[]; error?: string };
  if (!res.ok) {
    throw new Error(data.error || "Impossible d'analyser ce texte.");
  }
  return data.drafts ?? [];
}

export async function analyzeReceiptImage(
  imageBase64: string,
  mimeType: string,
  categories: string[]
): Promise<ReceiptExtraction> {
  const res = await fetch('/api/ai/receipt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64, mimeType, categories }),
  });
  const data = (await res.json()) as { receipt?: ReceiptExtraction; error?: string };
  if (!res.ok || !data.receipt) {
    throw new Error(data.error || "Impossible d'analyser ce justificatif.");
  }
  return data.receipt;
}

export async function askAssistantSummary(
  aggregates: Record<string, unknown>,
  question?: string
): Promise<string> {
  const res = await fetch('/api/ai/summary', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ aggregates, question }),
  });
  const data = (await res.json()) as { text?: string; error?: string };
  if (!res.ok) {
    throw new Error(data.error || "L'assistant est indisponible pour le moment.");
  }
  return data.text || '';
}
