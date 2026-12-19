export type Language = 'en' | 'bn';
export type ChangeRequest = { id: string; category: 'cancel_appointment' | 'reschedule'; title: string };
export type Card = { title: string; lines: string[]; href?: string; slot?: string; doctor?: string; request?: Omit<ChangeRequest, 'title'> };
export type Answer = { text: string; cards?: Card[]; links?: { href: string; label: string }[]; language?: Language; focus?: string };
export type Turn = Answer & { role: 'user' | 'assistant' };

export const conversationLimit = 40;
const storageKey = 'gh_assistant_conversation_v1';

interface Conversation {
  turns: Turn[];
  preferred?: Language;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function isLanguage(value: unknown): value is Language {
  return value === 'en' || value === 'bn';
}

function isInternalLink(value: unknown): value is string {
  return typeof value === 'string' && /^\/(?!\/)[^\\\s]*$/u.test(value);
}

function isCard(value: unknown): value is Card {
  if (!isRecord(value)) return false;
  const { title, lines, href, request, slot, doctor } = value;
  return typeof title === 'string' && Array.isArray(lines) && lines.every((line) => typeof line === 'string')
    && (href === undefined || isInternalLink(href))
    && (doctor === undefined || typeof doctor === 'string')
    && (slot === undefined || (typeof slot === 'string' && /^\d+$/.test(slot)))
    && (request === undefined || (isRecord(request) && typeof request.id === 'string' && /^\d+$/.test(request.id)
      && (request.category === 'cancel_appointment' || request.category === 'reschedule')));
}

function isTurn(value: unknown): value is Turn {
  return isRecord(value) && (value.role === 'user' || value.role === 'assistant')
    && typeof value.text === 'string' && (value.language === undefined || isLanguage(value.language))
    && (value.focus === undefined || (typeof value.focus === 'string' && value.focus.length <= 96))
    && (value.cards === undefined || (Array.isArray(value.cards) && value.cards.every(isCard)))
    && (value.links === undefined || (Array.isArray(value.links) && value.links.every(
      (link: unknown) => isRecord(link) && isInternalLink(link.href) && typeof link.label === 'string'
    )));
}

function storedConversation(): unknown {
  try {
    const value = sessionStorage.getItem(storageKey);
    return value && value.length <= 160_000 ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

export function readConversation(scope: string): Conversation {
  const stored = storedConversation();
  if (!isRecord(stored) || stored.scope !== scope) return { turns: [] };
  return {
    turns: Array.isArray(stored.turns) ? stored.turns.slice(-conversationLimit).filter(isTurn) : [],
    preferred: isLanguage(stored.preferred) ? stored.preferred : undefined,
  };
}

export function saveConversation(scope: string, conversation: Conversation) {
  try {
    if (conversation.turns.length || conversation.preferred) {
      sessionStorage.setItem(storageKey, JSON.stringify({ scope, ...conversation }));
    } else {
      sessionStorage.removeItem(storageKey);
    }
  } catch {
    // The current conversation remains available if browser storage is disabled.
  }
}

export function discardOtherConversations(scope: string | null) {
  const stored = storedConversation();
  if (scope && isRecord(stored) && stored.scope === scope) return;
  try { sessionStorage.removeItem(storageKey); } catch {}
}
