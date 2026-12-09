import { useId, useRef, useState, type ReactNode } from 'react'
import { CheckboxField, CheckboxButton } from 'react-aria-components/Checkbox'
import { Check, FileText, PanelRight } from 'lucide-react'
import { guidanceParts, isGuidanceBlock, isPublishedAnswer, matchesGuidedStep, type GuidedStepRef } from '../../../supabase/functions/nyay-api/guidance'
import { BLOCK_TYPE_ICONS, GROUNDING_ICONS } from '../icons'
import type { Language, Message, ResolutionBlock, Source, UserActionItem } from '../types'
import './guidance.css'

export type SaveGuidedStep = (ref: GuidedStepRef, status: 'pending' | 'completed') => Promise<void>

export const guidanceCopy = {
  en: { steps: 'Step-by-step', full: 'Full answer', progress: 'Your preparation progress', report: 'Ticks record what you report. They do not submit a complaint or verify evidence.', saving: 'Saving…', saved: 'Saved · reported by you', saveError: 'Could not confirm the save. Your progress is unchanged. Try again or refresh your case.', answer: 'Your answer', send: 'Continue', unsure: 'I’m not sure', sendError: 'Could not send. Your answer is still here.', sources: 'Why this guidance', review: 'Review case and options', edit: 'Review and edit draft', copy: 'Copy prepared draft', copied: 'Draft copied', copyError: 'Could not copy. Select the draft text to copy it.', handoff: 'Open Lawyer Escalation Bundle in Your case', reported: 'Reported by you', practical: 'Practical preparation', grounded: 'Source-linked guidance', confirm: 'Needs confirmation' },
  hi: { steps: 'एक-एक कदम', full: 'पूरा जवाब', progress: 'आपकी तैयारी', report: 'निशान आपकी दी हुई जानकारी बताते हैं। इससे शिकायत जमा नहीं होती और सबूत की जाँच नहीं होती।', saving: 'सहेज रहे हैं…', saved: 'सहेजा गया · आपके अनुसार', saveError: 'सहेजने की पुष्टि नहीं हुई। आपकी प्रगति नहीं बदली। फिर कोशिश करें या केस दोबारा खोलें।', answer: 'आपका जवाब', send: 'आगे बढ़ें', unsure: 'मुझे पक्का नहीं पता', sendError: 'जवाब भेजा नहीं गया। आपका लिखा जवाब यहाँ है।', sources: 'इस सलाह का आधार', review: 'केस और विकल्प देखें', edit: 'मसौदा देखें और बदलें', copy: 'मसौदा कॉपी करें', copied: 'मसौदा कॉपी हुआ', copyError: 'कॉपी नहीं हुआ। मसौदे का पाठ चुनकर कॉपी करें।', handoff: 'वकील के लिए केस का सार देखें', reported: 'आपके अनुसार', practical: 'तैयारी का कदम', grounded: 'स्रोत से जुड़ी जानकारी', confirm: 'पुष्टि चाहिए' },
  hinglish: { steps: 'Ek-ek kadam', full: 'Poora jawab', progress: 'Aapki taiyari', report: 'Tick aapki batayi hui progress hai. Isse complaint submit ya saboot verify nahi hota.', saving: 'Save ho raha hai…', saved: 'Saved · aapke mutabik', saveError: 'Save hone ki pushti nahi hui. Progress nahi badli. Dobara try karein ya case refresh karein.', answer: 'Aapka jawab', send: 'Aage badhein', unsure: 'Mujhe pakka nahi pata', sendError: 'Jawab send nahi hua. Aapka likha jawab yahin hai.', sources: 'Is salah ka aadhar', review: 'Case aur options dekhein', edit: 'Draft dekhein aur badlein', copy: 'Draft copy karein', copied: 'Draft copied', copyError: 'Copy nahi hua. Draft ka text select karke copy karein.', handoff: 'Vakil ke liye case summary dekhein', reported: 'Aapke mutabik', practical: 'Taiyari ka kadam', grounded: 'Source se judi jankari', confirm: 'Pushti chahiye' },
}

export function publishedGuidanceBlocks(message: Message): ResolutionBlock[] | null {
  const blocks = message.metadata?.resolution_blocks
  if (!isPublishedAnswer(message) || !Array.isArray(blocks) || !blocks.length || blocks.length > 20 ||
    !blocks.every(isGuidanceBlock) || new Set(blocks.map(block => block.block_id)).size !== blocks.length) return null
  return blocks
}

interface Props {
  blocks: ResolutionBlock[]
  messageId: string
  language: Language
  actions: UserActionItem[]
  disabled?: boolean
  onSaveStep?: SaveGuidedStep
  onAnswer?: (text: string) => Promise<boolean>
  onOpenCase?: () => void
  sources?: Source[]
  onSources: (sources: Source[], focus?: number) => void
  renderMarkdown: (content: string) => ReactNode
}

function PreparationStep({ text, stepRef, action, disabled, onSave, renderMarkdown, language }: {
  text: string; stepRef: GuidedStepRef; action?: UserActionItem; disabled?: boolean; onSave: SaveGuidedStep
  renderMarkdown: Props['renderMarkdown']; language: Language
}) {
  const id = useId(), inFlight = useRef(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState(false)
  const copy = guidanceCopy[language]
  async function toggle() {
    if (inFlight.current || disabled) return
    inFlight.current = true; setBusy(true); setError(false)
    try { await onSave(stepRef, action?.status === 'completed' ? 'pending' : 'completed') }
    catch { setError(true) }
    finally { inFlight.current = false; setBusy(false) }
  }
  return <li className={`guidance-step ${action?.status === 'completed' ? 'is-complete' : ''}`}>
    <CheckboxField className="guidance-check-field" aria-labelledby={id} isSelected={action?.status === 'completed'} isDisabled={busy || disabled}
      onChange={() => void toggle()}>
      <CheckboxButton className="guidance-toggle"><span className="guidance-check-mark"><Check size={15} aria-hidden="true"/></span></CheckboxButton>
    </CheckboxField>
    <div className="guidance-step-content"><div id={id}>{renderMarkdown(text)}</div>
      {busy ? <small role="status">{copy.saving}</small> : action?.status === 'completed' ? <small className="guidance-saved">{copy.saved}</small> : null}
      {error && <p className="guidance-error" role="alert">{copy.saveError}</p>}
    </div>
  </li>
}

function Question({ content, onAnswer, disabled, language }: {
  content: string; onAnswer: NonNullable<Props['onAnswer']>; disabled?: boolean; language: Language
}) {
  const id = useId(), pending = useRef(false)
  const [answer, setAnswer] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(false)
  const copy = guidanceCopy[language]
  async function submit(text: string) {
    if (!text.trim() || pending.current || disabled) return
    pending.current = true; setBusy(true); setError(false)
    try {
      const sent = await onAnswer(`${content}\n\n${text.trim()}`)
      if (sent) setAnswer(''); else setError(true)
    } catch { setError(true) }
    finally { pending.current = false; setBusy(false) }
  }
  return <form className="guidance-question" onSubmit={event => { event.preventDefault(); void submit(answer) }}>
    <label htmlFor={id}>{copy.answer}</label>
    <textarea id={id} value={answer} maxLength={4000} disabled={busy || disabled} onChange={event => setAnswer(event.target.value)} rows={2}/>
    <div className="guidance-controls"><button type="submit" className="guidance-primary" disabled={busy || disabled || !answer.trim()}>{copy.send}</button>
      <button type="button" disabled={busy || disabled} onClick={() => void submit(copy.unsure)}>{copy.unsure}</button></div>
    {error && <p role="alert" className="guidance-error">{copy.sendError}</p>}
  </form>
}

function AnswerCard({ block, ...props }: Props & { block: ResolutionBlock }) {
  const { language, messageId, actions, disabled, onSaveStep, onAnswer, onOpenCase, sources, onSources, renderMarkdown } = props
  const [copied, setCopied] = useState(false), [copyError, setCopyError] = useState(false)
  const copy = guidanceCopy[language], meta = BLOCK_TYPE_ICONS[block.block_type], Icon = meta.icon
  const GroundingIcon = GROUNDING_ICONS[block.grounding].icon
  const groundingLabel = { verified_legal_source: copy.grounded, reported_by_user: copy.reported, practical_precaution: copy.practical, requires_confirmation: copy.confirm }[block.grounding]
  const preparation = ['immediate_actions', 'evidence_checklist'].includes(block.block_type) && block.grounding !== 'requires_confirmation'
  const parts = preparation ? guidanceParts(block.content) : []
  const trackable = parts.filter(part => part.trackable)
  const completed = parts.filter((part, index) => part.trackable && actions.some(action => action.status === 'completed' &&
    matchesGuidedStep(action, { message_id: messageId, block_id: block.block_id, item_index: index }, part.content))).length
  const blockSources = (sources || []).filter(source => block.source_ids.includes(source.source_id))
  async function copyDraft() {
    setCopyError(false)
    try { await navigator.clipboard.writeText(block.content); setCopied(true) }
    catch { setCopyError(true) }
  }
  return <section className={`res-block res-block-${block.block_type} guidance-card`} data-block-type={block.block_type}>
    <div className="res-block-head"><div className="res-block-type-chip" style={{ color: meta.colorVar }}>
      <Icon size={18} aria-hidden="true"/><h3>{block.title}</h3></div>
      <span className={`grounding-pill grounding-${block.grounding}`}><GroundingIcon size={13} aria-hidden="true"/>{groundingLabel}</span></div>
    {preparation && onSaveStep && trackable.length > 0 ? <>
      <div className="guidance-progress"><span>{copy.progress}</span><b>{completed}/{trackable.length}</b>
        <progress value={completed} max={trackable.length} aria-label={copy.progress}/></div>
      <p className="guidance-report-note">{copy.report}</p>
      <ul className="guidance-steps">{parts.map((part, index) => {
        const ref = { message_id: messageId, block_id: block.block_id, item_index: index }
        return part.trackable ? <PreparationStep key={index} text={part.content} stepRef={ref}
          action={actions.find(action => matchesGuidedStep(action, ref, part.content))}
          disabled={disabled} onSave={onSaveStep} renderMarkdown={renderMarkdown} language={language}/>
          : <li className="guidance-context" key={index}>{renderMarkdown(part.content)}</li>
      })}</ul>
    </> : block.block_type === 'document' ? <div className="res-document-box"><pre>{block.content}</pre></div> : renderMarkdown(block.content)}
    {block.block_type === 'question' && onAnswer && <Question content={block.content} onAnswer={onAnswer} disabled={disabled} language={language}/>}
    <div className="guidance-controls">
      {block.block_type === 'document' && <button type="button" onClick={() => void copyDraft()}>{copied ? <Check size={16}/> : <FileText size={16}/>} {copied ? copy.copied : copy.copy}</button>}
      {onOpenCase && ['document', 'recommended_route', 'human_handoff'].includes(block.block_type) &&
        <button type="button" className={block.block_type === 'recommended_route' ? 'guidance-primary' : ''} onClick={onOpenCase}><PanelRight size={16} aria-hidden="true"/>
          {block.block_type === 'document' ? copy.edit : block.block_type === 'human_handoff' ? copy.handoff : copy.review}</button>}
      {blockSources.length > 0 && <button type="button" onClick={() => onSources(blockSources)}>{copy.sources}</button>}
    </div>
    {copyError && <p role="alert" className="guidance-error">{copy.copyError}</p>}
  </section>
}

export default function GuidedAnswer(props: Props) {
  return <div className="resolution-blocks" lang={props.language === 'hi' ? 'hi' : props.language === 'hinglish' ? 'hi-Latn' : 'en'}>
    {props.blocks.map(block => <AnswerCard {...props} key={block.block_id} block={block}/>)}
  </div>
}
