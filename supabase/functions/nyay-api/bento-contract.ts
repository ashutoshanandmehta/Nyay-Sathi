// Nyay Agent v3 — Static Strict Structured Bento Contract & Dynamic Form Validator
// Shared across Deno Edge Runtime (`nyay-api`) and React Frontend (`frontend/src`).

export type BentoLayout = 'simple_reply' | 'comparison' | 'bento_guidance'

// What the user's latest message is asking for. The answer's shape follows from it: a new problem
// gets the full layout, a follow-up gets only what it asks for.
export const BENTO_TURN_TYPES = ['new_issue', 'follow_up', 'draft_request', 'quick_lookup', 'reply_to_question', 'acknowledgement'] as const
export type BentoTurnType = typeof BENTO_TURN_TYPES[number]

export type BentoStatusBadge = 'partial_answer' | 'general_info' | 'urgent_guidance' | null

export type BentoCalloutIcon = 'clock' | 'alert' | 'shield' | 'scale'

export type DynamicQuestionKind =
  | 'single_choice'
  | 'multi_choice'
  | 'yes_no'
  | 'date'
  | 'location'
  | 'short_text'
  | 'choice'
  | 'checklist'
  | 'text'

export interface DynamicFormOption {
  id: string
  label: string
}

export interface DynamicFormQuestion {
  id: string
  kind: DynamicQuestionKind
  label: string
  why_it_matters: string
  reason?: string
  attempt?: number
  options?: DynamicFormOption[]
}

export interface DynamicReplyForm {
  id: string
  topic_id: string
  topic_summary?: string
  revision: 1
  language: 'en' | 'hi' | 'hinglish'
  questions: DynamicFormQuestion[]
}

export type DynamicReplyAnswer =
  | { question_id: string; status: 'answered'; value: string | string[] }
  | { question_id: string; status: 'skipped' | 'unsure' | 'declined' }

export interface DynamicReplySubmission {
  form_id: string
  revision: number
  answers: DynamicReplyAnswer[]
}

export interface BentoReply {
  turn_type?: BentoTurnType
  layout: BentoLayout
  status_badge: BentoStatusBadge
  headline: string | null
  summary: string
  caveat: string | null
  callout: {
    icon: BentoCalloutIcon
    title: string
    body: string
  } | null
  steps_heading: string | null
  steps: Array<{
    title: string
    detail: string
  }>
  table: {
    title: string
    headers: string[]
    rows: string[][]
  } | null
  drawer: {
    label: string
    content: string
    draft: {
      title: string
      body: string
    } | null
  } | null
  questions_heading: string | null
  questions: Array<{
    id: string
    kind: DynamicQuestionKind
    label: string
    why_it_matters: string
    options: Array<{
      id: string
      label: string
    }>
  }>
  follow_up_chips: string[]
  cited_refs: string[]
}

/**
 * 100% static OpenAI Responses API `strict: true` JSON Schema (`text.format`).
 * Keys are ordered strictly top-to-bottom to match visual streaming order and allow
 * server-side CFG grammar caching with zero TTFB penalty.
 */
export const BENTO_REPLY_JSON_SCHEMA = {
  type: 'json_schema',
  name: 'bento_reply',
  strict: true,
  schema: {
    type: 'object',
    properties: {
      // Emitted first so the model commits to a shape before writing content.
      turn_type: {
        type: 'string',
        enum: [...BENTO_TURN_TYPES],
      },
      layout: {
        type: 'string',
        enum: ['simple_reply', 'comparison', 'bento_guidance'],
      },
      status_badge: {
        type: ['string', 'null'],
        enum: ['partial_answer', 'general_info', 'urgent_guidance', null],
      },
      headline: {
        type: ['string', 'null'],
      },
      summary: {
        type: 'string',
      },
      caveat: {
        type: ['string', 'null'],
      },
      callout: {
        type: ['object', 'null'],
        properties: {
          icon: {
            type: 'string',
            enum: ['clock', 'alert', 'shield', 'scale'],
          },
          title: { type: 'string' },
          body: { type: 'string' },
        },
        required: ['icon', 'title', 'body'],
        additionalProperties: false,
      },
      steps_heading: {
        type: ['string', 'null'],
      },
      steps: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            detail: { type: 'string' },
          },
          required: ['title', 'detail'],
          additionalProperties: false,
        },
      },
      table: {
        type: ['object', 'null'],
        properties: {
          title: { type: 'string' },
          headers: {
            type: 'array',
            items: { type: 'string' },
          },
          rows: {
            type: 'array',
            items: {
              type: 'array',
              items: { type: 'string' },
            },
          },
        },
        required: ['title', 'headers', 'rows'],
        additionalProperties: false,
      },
      drawer: {
        type: ['object', 'null'],
        properties: {
          label: { type: 'string' },
          content: { type: 'string' },
          draft: {
            type: ['object', 'null'],
            properties: {
              title: { type: 'string' },
              body: { type: 'string' },
            },
            required: ['title', 'body'],
            additionalProperties: false,
          },
        },
        required: ['label', 'content', 'draft'],
        additionalProperties: false,
      },
      questions_heading: {
        type: ['string', 'null'],
      },
      questions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            kind: {
              type: 'string',
              enum: ['single_choice', 'multi_choice', 'yes_no', 'date', 'location', 'short_text'],
            },
            label: { type: 'string' },
            why_it_matters: { type: 'string' },
            options: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  label: { type: 'string' },
                },
                required: ['id', 'label'],
                additionalProperties: false,
              },
            },
          },
          required: ['id', 'kind', 'label', 'why_it_matters', 'options'],
          additionalProperties: false,
        },
      },
      follow_up_chips: {
        type: 'array',
        items: { type: 'string' },
      },
      cited_refs: {
        type: 'array',
        items: { type: 'string' },
      },
    },
    required: [
      'turn_type',
      'layout',
      'status_badge',
      'headline',
      'summary',
      'caveat',
      'callout',
      'steps_heading',
      'steps',
      'table',
      'drawer',
      'questions_heading',
      'questions',
      'follow_up_chips',
      'cited_refs',
    ],
    additionalProperties: false,
  },
} as const

export const SAFE_QUESTION_ID_RE = /^[a-z][a-z0-9_]{1,48}$/
const SAFE_OPTION_ID_RE = /^[a-z][a-z0-9_]{0,48}$/

const VALID_QUESTION_KINDS = new Set<DynamicQuestionKind>([
  'single_choice',
  'multi_choice',
  'yes_no',
  'date',
  'location',
  'short_text',
  'choice',
  'checklist',
  'text',
])

const CHOICE_KINDS = new Set<DynamicQuestionKind>([
  'single_choice',
  'multi_choice',
  'choice',
  'checklist',
])

const YES_NO_DEFAULTS: Record<'en' | 'hi' | 'hinglish', DynamicFormOption[]> = {
  en: [
    { id: 'yes', label: 'Yes' },
    { id: 'no', label: 'No' },
  ],
  hi: [
    { id: 'yes', label: 'हाँ' },
    { id: 'no', label: 'नहीं' },
  ],
  hinglish: [
    { id: 'yes', label: 'Haan' },
    { id: 'no', label: 'Nahi' },
  ],
}

export function sanitizeFormText(raw: unknown, maxLength: number): string {
  if (typeof raw !== 'string') return ''
  const cleaned = raw
    .replace(/<script[\s\S]*?<\/script>/giu, ' ')
    .replace(/<style[\s\S]*?<\/style>/giu, ' ')
    .replace(/<[^>]*>/gu, ' ')
    .replace(/[<>]/gu, '')
    .replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ')
    .replace(/\b(?:https?:\/\/|javascript:|data:)\S+/giu, '')
    .replace(/\s+/gu, ' ')
    .trim()
  if (cleaned.length <= maxLength) return cleaned
  return cleaned.slice(0, maxLength).trim()
}

export function validateDynamicForm(
  id: string,
  topicId: string,
  topicSummary: string,
  language: 'en' | 'hi' | 'hinglish',
  rawQuestions: unknown,
  previousAnswers?: Array<{ question_id: string; status: string; attempt?: number }>,
): DynamicReplyForm | undefined {
  if (typeof id !== 'string' || !id.trim()) return undefined
  if (!['en', 'hi', 'hinglish'].includes(language)) return undefined
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) return undefined

  const priorById = new Map<string, { question_id: string; status: string; attempt?: number }>()
  if (Array.isArray(previousAnswers)) {
    for (const item of previousAnswers) {
      if (item && typeof item.question_id === 'string') {
        priorById.set(item.question_id, item)
      }
    }
  }

  const questions: DynamicFormQuestion[] = []
  const seenIds = new Set<string>()

  for (const raw of rawQuestions) {
    if (questions.length >= 3) break
    if (!raw || typeof raw !== 'object') continue

    const candidate = raw as Record<string, unknown>
    const qId = typeof candidate.id === 'string' ? candidate.id.trim() : ''
    if (!SAFE_QUESTION_ID_RE.test(qId) || seenIds.has(qId)) continue

    const prior = priorById.get(qId)
    if (
      prior &&
      (prior.status === 'answered' ||
        prior.status === 'declined' ||
        prior.status === 'response_received' ||
        (prior.attempt ?? 0) >= 2)
    ) {
      continue
    }

    const kind = candidate.kind as DynamicQuestionKind
    if (typeof kind !== 'string' || !VALID_QUESTION_KINDS.has(kind)) continue

    const label = sanitizeFormText(candidate.label, 140)
    if (!label) continue

    const whySource =
      typeof candidate.why_it_matters === 'string' && candidate.why_it_matters.trim()
        ? candidate.why_it_matters
        : candidate.reason
    const why_it_matters = sanitizeFormText(whySource, 140)

    let validOptions: DynamicFormOption[] | undefined
    if (CHOICE_KINDS.has(kind)) {
      if (!Array.isArray(candidate.options) || candidate.options.length < 2 || candidate.options.length > 6) {
        continue
      }
      const parsedOptions: DynamicFormOption[] = []
      const seenOptionIds = new Set<string>()
      for (const opt of candidate.options) {
        if (!opt || typeof opt !== 'object') continue
        const optRec = opt as Record<string, unknown>
        const optId = typeof optRec.id === 'string' ? optRec.id.trim() : ''
        if (!SAFE_OPTION_ID_RE.test(optId) || seenOptionIds.has(optId)) continue
        const optLabel = sanitizeFormText(optRec.label, 80)
        if (!optLabel) continue
        seenOptionIds.add(optId)
        parsedOptions.push({ id: optId, label: optLabel })
      }
      if (parsedOptions.length < 2 || parsedOptions.length > 6) continue
      validOptions = parsedOptions
    } else if (kind === 'yes_no') {
      const parsedOptions: DynamicFormOption[] = []
      const seenOptionIds = new Set<string>()
      if (Array.isArray(candidate.options) && candidate.options.length > 0) {
        if (candidate.options.length > 6) continue
        for (const opt of candidate.options) {
          if (!opt || typeof opt !== 'object') continue
          const optRec = opt as Record<string, unknown>
          const optId = typeof optRec.id === 'string' ? optRec.id.trim() : ''
          if (!SAFE_OPTION_ID_RE.test(optId) || seenOptionIds.has(optId)) continue
          const optLabel = sanitizeFormText(optRec.label, 80)
          if (!optLabel) continue
          seenOptionIds.add(optId)
          parsedOptions.push({ id: optId, label: optLabel })
        }
      }
      validOptions = parsedOptions.length >= 2 ? parsedOptions : YES_NO_DEFAULTS[language].map((o) => ({ ...o }))
    }

    seenIds.add(qId)
    const attempt = (prior?.attempt ?? 0) + 1
    questions.push({
      id: qId,
      kind,
      label,
      why_it_matters,
      reason: why_it_matters,
      attempt,
      ...(validOptions ? { options: validOptions } : {}),
    })
  }

  if (questions.length === 0) return undefined

  const cleanSummary = sanitizeFormText(topicSummary, 400)
  return {
    id: id.trim(),
    topic_id: (typeof topicId === 'string' && topicId.trim()) || id.trim(),
    ...(cleanSummary ? { topic_summary: cleanSummary } : {}),
    revision: 1,
    language,
    questions,
  }
}
