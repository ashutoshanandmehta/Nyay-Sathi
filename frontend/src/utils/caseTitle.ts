const DEFAULT_TITLES = new Set(['', 'new case', 'new chat', 'untitled case', 'untitled chat'])

const LEADING_FILLER_RE =
  /^(?:(?:hi|hello|hey|namaste|namaskar|sir|madam|dear|please|pls|plz|kindly|help(?:\s+me)?(?:\s+with)?|i\s+(?:need|want)\s+help(?:\s+with)?|can\s+you\s+(?:please\s+)?(?:tell\s+me|help\s+me(?:\s+with)?|explain)|what\s+should\s+i\s+do\s+(?:about|if)?|mujhe\s+(?:madad\s+chahiye|bataiye|batao|janna\s+hai)|kya\s+aap\s+bata\s+sakte\s+hain|नमस्ते|नमस्कार|कृपया(?:\s+बताएं|\s+बताइए|\s+मदद\s+करें)?|मुझे\s+(?:बताइए|बताएं|जानना\s+है|मदद\s+चाहिए))[\s,.:;!?-]+)+/iu

export function isDefaultCaseTitle(title?: string | null): boolean {
  return DEFAULT_TITLES.has((title || '').trim().toLowerCase())
}

export function deriveCaseTitleFromQuery(rawQuery: string, maxLength = 52): string {
  const normalized = (rawQuery || '')
    .replace(/\s+/g, ' ')
    .replace(/^["'“”‘’(\[]+|["'“”‘’)\]]+$/g, '')
    .trim()

  if (!normalized) return 'Legal inquiry'

  const stripped = normalized
    .replace(LEADING_FILLER_RE, '')
    .replace(/^[,\-–—:;!?.]+\s*/, '')
    .replace(/[?!.।]+$/u, '')
    .trim()

  let candidate = stripped.length >= 4 ? stripped : normalized.replace(/[?!.।]+$/u, '').trim()
  if (!candidate) return 'Legal inquiry'

  // Capitalize leading ASCII letter while leaving Devanagari/non-Latin scripts intact
  if (/^[a-z]/.test(candidate)) {
    candidate = candidate[0].toUpperCase() + candidate.slice(1)
  }

  if (candidate.length <= maxLength) return candidate

  const slice = candidate.slice(0, maxLength - 1)
  const lastSpace = slice.lastIndexOf(' ')
  const cut = lastSpace >= Math.floor(maxLength * 0.55) ? slice.slice(0, lastSpace) : slice
  return `${cut.replace(/[,;:\-–—]+$/, '').trim()}…`
}
