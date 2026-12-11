export const QUESTION_KEYS = [
  'refund_started', 'return_date', 'records_available', 'incident_date',
  'incident_location', 'desired_resolution', 'other_detail',
] as const

export type QuestionKey = typeof QUESTION_KEYS[number]
export type QuestionKind = 'yes_no' | 'choice' | 'checklist' | 'date' | 'location' | 'text'

export interface ReplyQuestion {
  id: QuestionKey
  kind: QuestionKind
  label: string
  reason: string
  attempt: number
  options?: Array<{ id: string; label: string }>
}

export interface ReplyForm {
  id: string
  topic_id: string
  revision: 1
  language: 'en' | 'hi' | 'hinglish'
  questions: ReplyQuestion[]
}

export type ReplyAnswer =
  | { question_id: QuestionKey; status: 'answered'; value: string | string[] }
  | { question_id: QuestionKey; status: 'skipped' | 'unsure' | 'declined' }

export interface ReplySubmission {
  form_id: string
  revision: number
  answers: ReplyAnswer[]
}

export interface ReplyTable {
  headers: [string, string]
  rows: Array<[string, string]>
}
