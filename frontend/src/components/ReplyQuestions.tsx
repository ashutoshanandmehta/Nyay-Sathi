import { CircleHelp } from 'lucide-react'
import { useId } from 'react'
import type { AnyReplyAnswer, AnyReplyForm, AnyReplySubmission, Language } from '../types'

export type ReplyDraft = Partial<Record<string, AnyReplyAnswer>>

type FormQuestion = AnyReplyForm['questions'][number]

export const REPLY_FORM_COPY = {
  en: {
    title: 'A few details to tailor your next step',
    instructions: 'Answer what you know. You can skip any question.',
    yes: 'Yes',
    no: 'No',
    unsurePill: "I'm not sure",
    skipped: 'Skip',
    unsure: 'Not sure',
    declined: 'Prefer not to answer',
    location: 'City, state',
    text: 'Write your answer',
    send: (count: number) => count === 1 ? 'Send 1 answer' : count ? `Send ${count} answers` : 'Send answers',
    sent: 'Answers sent',
  },
  hi: {
    title: 'अगला कदम तय करने के लिए कुछ जानकारी',
    instructions: 'जितना पता हो उतना जवाब दें। आप कोई भी सवाल छोड़ सकते हैं।',
    yes: 'हाँ',
    no: 'नहीं',
    unsurePill: 'पता नहीं',
    skipped: 'छोड़ें',
    unsure: 'पता नहीं',
    declined: 'जवाब नहीं देना',
    location: 'शहर, राज्य',
    text: 'अपना जवाब लिखें',
    send: (count: number) => count ? `${count} जवाब भेजें` : 'जवाब भेजें',
    sent: 'जवाब भेज दिए गए',
  },
  hinglish: {
    title: 'Agla kadam tailor karne ke liye kuch details',
    instructions: 'Jo pata hai batayein. Aap koi bhi sawaal skip kar sakte hain.',
    yes: 'Yes',
    no: 'No',
    unsurePill: 'Pata nahi',
    skipped: 'Skip',
    unsure: 'Pata nahi',
    declined: 'Jawab nahi dena',
    location: 'City, state',
    text: 'Apna jawab likhein',
    send: (count: number) => count ? `${count} jawab bhejein` : 'Jawab bhejein',
    sent: 'Jawab bhej diye gaye',
  },
} as const

const indiaToday = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date())

function resolveQuestionOptions(question: FormQuestion, language: Language): Array<{ id: string; label: string }> | undefined {
  if (Array.isArray(question.options) && question.options.length > 0) {
    return question.options
  }
  if (question.kind === 'yes_no') {
    const labels = REPLY_FORM_COPY[language]
    return [
      { id: 'yes', label: labels.yes },
      { id: 'no', label: labels.no },
    ]
  }
  return undefined
}

export function replyActions(form: AnyReplyForm, draft: ReplyDraft) {
  const answers: AnyReplyAnswer[] = form.questions.flatMap((question): AnyReplyAnswer[] => {
    const answer = draft[question.id]
    if (!answer) return []
    if (answer.status === 'answered') {
      if (typeof answer.value === 'string' && !answer.value.trim()) return []
      if (Array.isArray(answer.value) && answer.value.length === 0) return []
    }
    return [answer]
  })
  const count = answers.filter(answer => answer.status !== 'skipped').length
  return { answers, count, label: REPLY_FORM_COPY[form.language].send(count), sent: REPLY_FORM_COPY[form.language].sent }
}

const receiptStatuses = {
  en: { skipped: 'Skipped', unsure: 'Not sure', declined: 'Prefer not to answer' },
  hi: { skipped: 'छोड़ा', unsure: 'पता नहीं', declined: 'जवाब नहीं देना चाहते' },
  hinglish: { skipped: 'Skip kiya', unsure: 'Pata nahi', declined: 'Jawab nahi dena' },
} as const

export function formatReplySubmission(form: AnyReplyForm, submission: AnyReplySubmission): string {
  const byId = new Map(submission.answers.map(answer => [answer.question_id, answer]))
  const statuses = receiptStatuses[form.language]
  return form.questions.map(question => {
    const options = resolveQuestionOptions(question, form.language)
    const answer = byId.get(question.id) ?? { question_id: question.id, status: 'skipped' as const }
    const labelFor = (value: string) => options?.find(option => option.id === value)?.label || value
    const value = answer.status === 'answered'
      ? [answer.value].flat().map(labelFor).join(', ')
      : statuses[answer.status]
    return `${question.label} — ${value}`
  }).join('\n')
}

function QuestionField({ question, language, answer, setAnswer }: {
  question: FormQuestion
  language: Language
  answer?: AnyReplyAnswer
  setAnswer: (answer?: AnyReplyAnswer) => void
}) {
  const id = useId()
  const labels = REPLY_FORM_COPY[language]
  const hasValue = answer?.status === 'answered'
  const value = hasValue ? answer.value : ''
  const options = resolveQuestionOptions(question, language)
  const isMulti = question.kind === 'checklist' || question.kind === 'multi_choice'
  const isDynamic = 'why_it_matters' in question
  const isPillChoice = isDynamic && !isMulti && Boolean(options?.length)
  const whyText = (isDynamic ? question.why_it_matters : question.reason)?.trim()

  const writeValue = (next: string | string[]) =>
    setAnswer(next.length ? { question_id: question.id, status: 'answered', value: next } : undefined)

  const hasBuiltInUnsureOption = Boolean(
    options?.some(opt => /^(unsure|not_sure)$/i.test(opt.id) || /not sure|pata nahi|पता नहीं/i.test(opt.label)),
  )
  const showInlineUnsurePill = isPillChoice && question.kind === 'yes_no' && !hasBuiltInUnsureOption

  return (
    <div className={`reply-question-card reply-kind-${question.kind} bento-fade-in`}>
      <fieldset
        className="reply-question"
        aria-describedby={whyText ? id + '-reason' : undefined}
      >
        <legend>{question.label}</legend>
        {whyText && <p id={id + '-reason'} className="reply-question-why">{whyText}</p>}

        {isPillChoice && options ? (
          <div className="reply-pill-options" role="group" aria-label={question.label}>
            {options.map(option => {
              const selected = typeof value === 'string' && value === option.id
              return (
                <button
                  key={option.id}
                  type="button"
                  className="reply-pill-btn"
                  aria-pressed={selected}
                  onClick={() => setAnswer(selected ? undefined : { question_id: question.id, status: 'answered', value: option.id })}
                >
                  {option.label}
                </button>
              )
            })}
            {showInlineUnsurePill && (
              <button
                type="button"
                className="reply-pill-btn reply-pill-unsure"
                aria-pressed={answer?.status === 'unsure'}
                aria-label={`${labels.unsure} · ${question.label}`}
                onClick={() => setAnswer(answer?.status === 'unsure' ? undefined : { question_id: question.id, status: 'unsure' })}
              >
                {labels.unsurePill}
              </button>
            )}
          </div>
        ) : options && isMulti ? (
          <div className="reply-checklist">
            {options.map(option => {
              const checked = Array.isArray(value) && value.includes(option.id)
              return (
                <label key={option.id} className="reply-check-row">
                  <input
                    type="checkbox"
                    name={id}
                    checked={checked}
                    onChange={event => {
                      const current = Array.isArray(value) ? value : []
                      if (!event.target.checked) return writeValue(current.filter(item => item !== option.id))
                      writeValue(option.id === 'none' ? [option.id] : [...current.filter(item => item !== 'none'), option.id])
                    }}
                  />
                  <span>{option.label}</span>
                </label>
              )
            })}
          </div>
        ) : options ? (
          <div className="reply-checklist">
            {options.map(option => (
              <label key={option.id} className="reply-check-row">
                <input type="radio" name={id} checked={value === option.id} onChange={() => writeValue(option.id)} />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        ) : question.kind === 'text' ? (
          <textarea
            aria-label={question.label}
            className="reply-input reply-textarea"
            maxLength={500}
            rows={2}
            placeholder={labels.text}
            value={typeof value === 'string' ? value : ''}
            onChange={event => writeValue(event.target.value)}
          />
        ) : (
          <input
            aria-label={question.label}
            className="reply-input"
            type={question.kind === 'date' ? 'date' : 'text'}
            max={question.kind === 'date' ? indiaToday() : undefined}
            min={question.kind === 'date' ? '1900-01-01' : undefined}
            maxLength={question.kind === 'short_text' ? 500 : 100}
            placeholder={question.kind === 'location' ? labels.location : question.kind === 'short_text' ? labels.text : undefined}
            value={typeof value === 'string' ? value : ''}
            onChange={event => writeValue(event.target.value)}
          />
        )}

        <div className="reply-skip-actions">
          {(['skipped', 'unsure', 'declined'] as const)
            .filter(status => !(status === 'unsure' && showInlineUnsurePill))
            .map(status => (
              <button
                key={status}
                type="button"
                className={`reply-skip-btn reply-skip-${status}`}
                aria-pressed={answer?.status === status}
                aria-label={`${labels[status]} · ${question.label}`}
                onClick={() => setAnswer(answer?.status === status ? undefined : { question_id: question.id, status })}
              >
                {labels[status]}
              </button>
            ))}
        </div>
      </fieldset>
    </div>
  )
}

export default function ReplyQuestions({
  id,
  form,
  heading,
  draft,
  onChange,
  onSubmit,
}: {
  id: string
  form: AnyReplyForm
  heading?: string | null
  draft: ReplyDraft
  onChange: (draft: ReplyDraft) => void
  onSubmit: () => void
}) {
  const labels = REPLY_FORM_COPY[form.language]
  return (
    <form
      id={id}
      className="reply-questions"
      aria-labelledby={id + '-title'}
      onSubmit={event => { event.preventDefault(); onSubmit() }}
    >
      <div className="reply-questions-head">
        <CircleHelp size={16} aria-hidden="true" className="reply-questions-icon" />
        <h3 id={id + '-title'}>{heading?.trim() || labels.title}</h3>
      </div>
      <div className="reply-questions-grid" data-question-count={form.questions.length}>
        {form.questions.map(question => (
          <QuestionField
            key={question.id}
            question={question}
            language={form.language}
            answer={draft[question.id]}
            setAnswer={answer => onChange({ ...draft, [question.id]: answer })}
          />
        ))}
      </div>
    </form>
  )
}
