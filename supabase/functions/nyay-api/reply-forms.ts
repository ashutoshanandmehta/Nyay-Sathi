import { QUESTION_KEYS, type QuestionKey, type ReplyAnswer, type ReplyForm, type ReplyQuestion, type ReplySubmission } from './adaptive-contract.ts'
import type { Language } from './contracts.ts'

type Translation = [string, string, string]
const locale = { en: 0, hi: 1, hinglish: 2 } as const
const read = (text: Translation, language: Language) => text[locale[language]]

const questions: Record<QuestionKey, {
  kind: ReplyQuestion['kind']
  label: Translation
  reason: Translation
  options?: Record<string, Translation>
}> = {
  refund_started: {
    kind: 'yes_no',
    label: ['Has the seller said they issued the refund?', 'क्या विक्रेता ने कहा है कि उसने पैसे वापस भेज दिए हैं?', 'Kya seller ne kaha hai ki refund bhej diya hai?'],
    reason: ['This helps decide whether to ask for a refund or trace one already sent.', 'इससे पता चलेगा कि रिफंड माँगना है या भेजे गए रिफंड का पता लगाना है।', 'Isse pata chalega ki refund maangein ya bheje gaye refund ko trace karein.'],
    options: { yes: ['Yes', 'हाँ', 'Haan'], no: ['No', 'नहीं', 'Nahi'] },
  },
  return_date: {
    kind: 'date',
    label: ['When did you return the item?', 'आपने सामान कब वापस किया?', 'Aapne item kab return kiya?'],
    reason: ['The return date helps establish the timeline.', 'इस तारीख से घटनाओं का क्रम समझने में मदद मिलती है।', 'Return date se timeline samajhne mein madad milti hai.'],
  },
  records_available: {
    kind: 'checklist',
    label: ['Which records do you have?', 'आपके पास कौन से रिकॉर्ड हैं?', 'Aapke paas kaun se records hain?'],
    reason: ['This helps tailor the next step to the records you can use.', 'इससे उपलब्ध रिकॉर्ड के अनुसार अगला कदम चुनने में मदद मिलती है।', 'Isse aapke records ke hisaab se agla step chun sakte hain.'],
    options: {
      receipt: ['Receipt or invoice', 'रसीद या बिल', 'Receipt ya bill'],
      return_proof: ['Proof of return', 'सामान लौटाने का प्रमाण', 'Return ka proof'],
      messages: ['Messages or emails', 'संदेश या ईमेल', 'Messages ya emails'],
      payment: ['Payment record', 'भुगतान का रिकॉर्ड', 'Payment record'],
      none: ['None of these', 'इनमें से कोई नहीं', 'Inmein se koi nahi'],
    },
  },
  incident_date: {
    kind: 'date',
    label: ['On what date did the incident happen?', 'घटना किस तारीख को हुई?', 'Incident kis tareekh ko hua?'],
    reason: ['The date can affect which rules apply.', 'तारीख से तय हो सकता है कि कौन से नियम लागू हैं।', 'Tareekh se pata chal sakta hai ki kaun se rules apply hote hain.'],
  },
  incident_location: {
    kind: 'location',
    label: ['In which city and state did this happen?', 'यह किस शहर और राज्य में हुआ?', 'Yeh kis city aur state mein hua?'],
    reason: ['The place can affect where to take the next step.', 'जगह के अनुसार अगला कदम बदल सकता है।', 'Jagah ke hisaab se agla step badal sakta hai.'],
  },
  desired_resolution: {
    kind: 'choice',
    label: ['What outcome would help most?', 'आप किस तरह का समाधान चाहते हैं?', 'Aap kaunsa outcome chahte hain?'],
    reason: ['This lets the reply focus on what you want to achieve.', 'इससे जवाब आपके लक्ष्य पर केंद्रित रहेगा।', 'Isse jawab aapke goal par focus kar sakta hai.'],
    options: {
      refund: ['Refund', 'रिफंड', 'Refund'], replacement: ['Replacement', 'बदली', 'Replacement'],
      correction: ['A correction', 'सुधार', 'Correction'], explanation: ['An explanation', 'स्पष्टीकरण', 'Explanation'],
      other: ['Something else', 'कुछ और', 'Kuch aur'],
    },
  },
  other_detail: {
    kind: 'text',
    label: ['What else would you like me to know before suggesting a next step?', 'अगला कदम सुझाने से पहले आप और क्या बताना चाहेंगे?', 'Agla step suggest karne se pehle aap aur kya batana chahte hain?'],
    reason: ['Add anything that could change the guidance.', 'ऐसी जानकारी जोड़ें जिससे सुझाव बदल सकता है।', 'Koi bhi detail batayein jo guidance badal sakti hai.'],
  },
}

export interface SubmittedIntake {
  form_id: string
  topic_id: string
  topic: string
  answers: Array<ReplyAnswer & { attempt: number }>
}

export function buildReplyForm(id: string, keys: QuestionKey[], language: Language, previous?: SubmittedIntake): ReplyForm | undefined {
  const fields: ReplyQuestion[] = []
  for (const key of [...new Set(keys)].slice(0, 4)) {
    if (!QUESTION_KEYS.includes(key)) continue
    const prior = previous?.answers.find(answer => answer.question_id === key)
    if (prior && (prior.status === 'answered' || prior.status === 'declined' || prior.attempt >= 2)) continue
    const { kind, label, reason, options } = questions[key]
    fields.push({
      id: key, kind, label: read(label, language), reason: read(reason, language), attempt: (prior?.attempt ?? 0) + 1,
      ...(options ? { options: Object.entries(options).map(([id, text]) => ({ id, label: read(text, language) })) } : {}),
    })
  }
  if (fields.length) return { id, topic_id: previous?.topic_id ?? id, revision: 1, language, questions: fields }
}

export function readReplySubmission(value: unknown): ReplySubmission | null {
  if (!value || typeof value !== 'object') return null
  const { form_id, revision, answers } = value as Partial<ReplySubmission>
  if (typeof form_id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(form_id)
      || revision !== 1 || !Array.isArray(answers) || !answers.length || answers.length > 4) return null
  return { form_id, revision, answers }
}

export function validateReply(
  form: ReplyForm, submission: ReplySubmission, topic: string, today: string, previous: SubmittedIntake['answers'] = [],
): { intake: SubmittedIntake; content: string } | null {
  if (submission.form_id !== form.id || submission.revision !== form.revision) return null
  const seen = new Map<QuestionKey, ReplyAnswer>()
  for (const raw of submission.answers) {
    if (!raw || typeof raw !== 'object' || !QUESTION_KEYS.includes(raw.question_id) || seen.has(raw.question_id)) return null
    const field = form.questions.find(question => question.id === raw.question_id)
    if (!field) return null
    const question_id = field.id
    if (raw.status !== 'answered') {
      if (!['skipped', 'unsure', 'declined'].includes(raw.status) || 'value' in raw) return null
      seen.set(question_id, { question_id, status: raw.status })
      continue
    }
    const options = field.options ?? []
    let value = raw.value
    if (field.kind === 'checklist') {
      if (!Array.isArray(value) || !value.length || value.length > options.length ||
          new Set(value).size !== value.length || value.some(choice => !options.some(option => option.id === choice)) ||
          value.includes('none') && value.length !== 1) return null
      value = options.filter(option => (raw.value as string[]).includes(option.id)).map(option => option.id)
    } else {
      if (typeof value !== 'string') return null
      value = value.trim().replace(/\s+/gu, ' ')
      if (!value || value.length > (field.kind === 'location' ? 100 : 500) || /[\u0000-\u001f\u007f]/u.test(value)) return null
      if (options.length && !options.some(option => option.id === value)) return null
      if (field.kind === 'date') {
        if (!/^(?:19|20)\d{2}-\d{2}-\d{2}$/.test(value) || value > today) return null
        const day = new Date(value)
        if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== value) return null
      }
    }
    seen.set(question_id, { question_id, status: 'answered', value })
  }
  const statuses = {
    skipped: ['Skipped', 'छोड़ा', 'Skip kiya'],
    unsure: ['Not sure', 'पता नहीं', 'Pata nahi'],
    declined: ['Prefer not to answer', 'जवाब नहीं देना चाहते', 'Jawab nahi dena'],
  } satisfies Record<string, Translation>
  const answers = form.questions.map(field => ({
    ...(seen.get(field.id) || { question_id: field.id, status: 'skipped' as const }), attempt: field.attempt,
  }))
  if (!answers.some(answer => answer.status !== 'skipped')) return null
  const lines = answers.map((answer, index) => {
    const { label, options } = form.questions[index]
    const labelFor = (value: string) => options?.find(option => option.id === value)?.label || value
    const value = answer.status === 'answered' ? [answer.value].flat().map(labelFor).join(', ') : read(statuses[answer.status], form.language)
    return `${label} — ${value}`
  })
  const carried = new Map(previous.map(answer => [answer.question_id, answer]))
  for (const answer of answers) carried.set(answer.question_id, answer)
  return {
    intake: { form_id: form.id, topic_id: form.topic_id, topic: topic.slice(0, 1800), answers: [...carried.values()] },
    content: lines.join('\n'),
  }
}
