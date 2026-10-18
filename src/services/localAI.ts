import type { Flashcard } from '../state/types';

type Availability = 'available' | 'downloadable' | 'downloading' | 'unavailable';
type PromptSession = {
  prompt(input: string, options?: { responseConstraint?: object }): Promise<string>;
  destroy(): void;
};
type BrowserLanguageModel = {
  availability(): Promise<Availability>;
  create(options?: { monitor?: (monitor: EventTarget) => void }): Promise<PromptSession>;
};

function languageModel(): BrowserLanguageModel | undefined {
  return (globalThis as unknown as { LanguageModel?: BrowserLanguageModel }).LanguageModel;
}

export async function localAIAvailability(): Promise<Availability> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.id) return 'unavailable';
  const model = languageModel();
  if (!model) return 'unavailable';
  try { return await model.availability(); } catch { return 'unavailable'; }
}

export async function generateFlashcards(
  subject: string,
  notes: string,
  onProgress: (percent: number) => void,
): Promise<Flashcard[]> {
  const model = languageModel();
  if (!model || typeof chrome === 'undefined' || !chrome.runtime?.id) {
    throw new Error('On-device AI is unavailable in this browser. Open STRONGROOM as a Chrome extension on a supported PC.');
  }
  const availability = await model.availability();
  if (availability === 'unavailable') throw new Error('On-device AI is not supported on this PC or browser.');
  const session = await model.create({
    monitor: monitor => monitor.addEventListener('downloadprogress', event => {
      onProgress(Math.round(((event as Event & { loaded?: number }).loaded ?? 0) * 100));
    }),
  });
  try {
    const schema = {
      type: 'array', minItems: 3, maxItems: 6,
      items: {
        type: 'object', required: ['front', 'back'], additionalProperties: false,
        properties: { front: { type: 'string' }, back: { type: 'string' } },
      },
    };
    const result = await session.prompt(
      `Create 3 to 6 concise, factual study flashcards for ${subject} using ONLY the notes below. Do not invent facts. Each front is a question and each back is a brief answer. Return JSON only.\n\nNOTES:\n${notes.slice(0, 4000)}`,
      { responseConstraint: schema },
    );
    const parsed: unknown = JSON.parse(result);
    if (!Array.isArray(parsed)) throw new Error('The local model returned an invalid card list.');
    const cards = parsed.filter((card): card is { front: string; back: string } =>
      !!card && typeof card.front === 'string' && typeof card.back === 'string' &&
      !!card.front.trim() && !!card.back.trim()).slice(0, 6);
    if (cards.length < 3) throw new Error('The local model could not make enough cards from those notes.');
    return cards.map(card => ({ id: crypto.randomUUID(), front: card.front.trim().slice(0, 300), back: card.back.trim().slice(0, 300) }));
  } finally {
    session.destroy();
  }
}
