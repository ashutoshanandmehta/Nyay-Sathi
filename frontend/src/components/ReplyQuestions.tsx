import { useId } from 'react'
import type { QuestionKey, ReplyAnswer, ReplyForm, ReplyQuestion, ReplySubmission } from '../../../supabase/functions/nyay-api/adaptive-contract'

export type ReplyDraft = Partial<Record<QuestionKey, ReplyAnswer>>

const copy = {
  en: {
    title: 'A few details', instructions: 'Answer what you can. You can also keep chatting.',
    skipped: 'Skip', unsure: 'Not sure', declined: 'Prefer not to answer',
    location: 'City, state', text: 'Write your answer',
    send: (count: number) => count === 1 ? 'Send 1 answer' : count ? `Send ${count} answers` : 'Send answers',
    sent: 'Answers sent',
  },
  hi: {
    title: 'कुछ जानकारी', instructions: 'जितना हो सके जवाब दें। आप बातचीत भी जारी रख सकते हैं।',
    skipped: 'छोड़ें', unsure: 'पता नहीं', declined: 'जवाब नहीं देना',
    location: 'शहर, राज्य', text: 'अपना जवाब लिखें',
    send: (count: number) => count ? `${count} जवाब भेजें` : 'जवाब भेजें', sent: 'जवाब भेज दिए गए',
  },
  hinglish: {
    title: 'Kuch details', instructions: 'Jo pata hai batayein. Aap chat bhi jaari rakh sakte hain.',
    skipped: 'Skip', unsure: 'Pata nahi', declined: 'Jawab nahi dena',
    location: 'City, state', text: 'Apna jawab likhein',
    send: (count: number) => count ? `${count} jawab bhejein` : 'Jawab bhejein',
    sent: 'Jawab bhej diye gaye',
  },
}

const indiaToday = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date())

export function replyActions(form: ReplyForm, draft: ReplyDraft) {
  const answers = form.questions.flatMap(question => {
    const answer = draft[question.id]
    if (!answer || answer.status === 'answered' && typeof answer.value === 'string' && !answer.value.trim()) return []
    return [answer]
  })
  const count = answers.filter(answer => answer.status !== 'skipped').length
  return { answers, count, label: copy[form.language].send(count), sent: copy[form.language].sent }
}

const receiptStatuses = {
  en: { skipped: 'Skipped', unsure: 'Not sure', declined: 'Prefer not to answer' },
  hi: { skipped: 'छोड़ा', unsure: 'पता नहीं', declined: 'जवाब नहीं देना चाहते' },
  hinglish: { skipped: 'Skip kiya', unsure: 'Pata nahi', declined: 'Jawab nahi dena' },
} as const

export function formatReplySubmission(form: ReplyForm, submission: ReplySubmission): string {
  const byId = new Map(submission.answers.map(answer => [answer.question_id, answer]))
  const statuses = receiptStatuses[form.language]
  return form.questions.map(question => {
    const answer = byId.get(question.id) ?? { question_id: question.id, status: 'skipped' as const }
    const labelFor = (value: string) => question.options?.find(option => option.id === value)?.label || value
    const value = answer.status === 'answered'
      ? [answer.value].flat().map(labelFor).join(', ')
      : statuses[answer.status]
    return `${question.label} — ${value}`
  }).join('\n')
}

function QuestionField({ question, language, answer, setAnswer }: {
  question: ReplyQuestion
  language: ReplyForm['language']
  answer?: ReplyAnswer
  setAnswer: (answer?: ReplyAnswer) => void
}) {
  const id = useId()
  const labels = copy[language]
  const hasValue = answer?.status === 'answered'
  const value = hasValue ? answer.value : ''
  const writeValue = (value: string | string[]) =>
    setAnswer(value.length ? {question_id: question.id, status:'answered', value} : undefined)

  return (
    <fieldset className="reply-question" aria-describedby={id + '-reason'}>
      <legend>{question.label}</legend>
      <p id={id + '-reason'}>{question.reason}</p>
      {question.options ? (
        <div className="reply-options">
          {question.options.map(option => (
            <label key={option.id}>
              <input
                type={question.kind === 'checklist' ? 'checkbox' : 'radio'}
                name={id}
                checked={Array.isArray(value) ? value.includes(option.id) : value === option.id}
                onChange={event => {
                  if (question.kind !== 'checklist') return writeValue(option.id)
                  const current = Array.isArray(value) ? value : []
                  if (!event.target.checked) return writeValue(current.filter(item => item !== option.id))
                  writeValue(option.id === 'none' ? [option.id] : [...current.filter(item => item !== 'none'), option.id])
                }}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      ) : question.kind === 'text' ? (
        <textarea
          aria-label={question.label} maxLength={500} rows={2} placeholder={labels.text}
          value={typeof value === 'string' ? value : ''} onChange={event => writeValue(event.target.value)}
        />
      ) : (
        <input
          aria-label={question.label} type={question.kind === 'date' ? 'date' : 'text'}
          max={question.kind === 'date' ? indiaToday() : undefined} min={question.kind === 'date' ? '1900-01-01' : undefined}
          maxLength={100} placeholder={question.kind === 'location' ? labels.location : undefined}
          value={typeof value === 'string' ? value : ''} onChange={event => writeValue(event.target.value)}
        />
      )}
      <div className="reply-skip-actions">
        {(['skipped', 'unsure', 'declined'] as const).map(status => (
          <button
            key={status} type="button" aria-pressed={answer?.status === status}
            aria-label={`${labels[status]} · ${question.label}`}
            onClick={() => setAnswer(answer?.status === status ? undefined : {question_id: question.id, status})}
          >
            {labels[status]}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export default function ReplyQuestions({ id, form, draft, onChange, onSubmit }: {
  id: string
  form: ReplyForm
  draft: ReplyDraft
  onChange: (draft: ReplyDraft) => void
  onSubmit: () => void
}) {
  const labels = copy[form.language]
  return (
    <form
      id={id} className="reply-questions" aria-labelledby={id + '-title'}
      onSubmit={event => { event.preventDefault(); onSubmit() }}
    >
      <h3 id={id + '-title'}>{labels.title}</h3>
      <p>{labels.instructions}</p>
      {form.questions.map(question => (
        <QuestionField
          key={question.id} question={question} language={form.language} answer={draft[question.id]}
          setAnswer={answer => onChange({...draft, [question.id]:answer})}
        />
      ))}
    </form>
  )
}
