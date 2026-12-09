// Shared, deterministic presentation rules. No generated code or new legal content.
export interface GuidedStepRef {
  message_id: string
  block_id: string
  item_index: number
}

export interface GuidancePart { content: string; trackable: boolean }

const BLOCK_TYPES = new Set(['direct_answer', 'immediate_actions', 'recommended_route', 'alternatives', 'evidence_checklist', 'document', 'question', 'limitation', 'human_handoff'])
const GROUNDINGS = new Set(['reported_by_user', 'practical_precaution', 'verified_legal_source', 'requires_confirmation'])
const LIST_MARKER = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/

export function isPublishedAnswer(message: { role?: unknown; status?: unknown; metadata?: unknown }): boolean {
  const meta = message.metadata as Record<string, unknown> | undefined
  const verification = meta?.verification as Record<string, unknown> | undefined
  return message.role === 'assistant' && message.status === 'complete' &&
    (verification?.passed === true || verification?.publication_safe === true) &&
    !['withheld', 'failed', 'pending'].includes(String(meta?.publication_status))
}

export function isGuidanceBlock(value: unknown): value is {
  block_id: string; block_type: string; title: string; content: string; grounding: string; source_ids: string[]
} {
  if (!value || typeof value !== 'object') return false
  const block = value as Record<string, unknown>
  return typeof block.block_id === 'string' && block.block_id.length > 0 && block.block_id.length <= 128 &&
    BLOCK_TYPES.has(String(block.block_type)) && GROUNDINGS.has(String(block.grounding)) &&
    typeof block.title === 'string' && typeof block.content === 'string' &&
    block.content.length <= 100_000 && Array.isArray(block.source_ids) && block.source_ids.every(id => typeof id === 'string') &&
    (block.publication_status === undefined || ['approved', 'partial'].includes(String(block.publication_status)))
}

// Keep whole paragraphs and qualifications together. Complex Markdown stays read-only.
// Strip a list marker only when every line in that paragraph is a simple list item.
export function guidanceParts(content: string): GuidancePart[] {
  return content.trim().split(/\n\s*\n/).filter(Boolean).flatMap(paragraph => {
    const lines = paragraph.split('\n')
    const matches = lines.map(line => LIST_MARKER.exec(line))
    const texts = matches.every(Boolean) ? matches.map(match => match![1]) : [paragraph]
    return texts.map(text => ({ content: text, trackable: text.length >= 2 && text.length <= 300 &&
      !/[\n\r]/.test(text) && !/^\s*(?:#|>|```|\||---)/.test(text) }))
  })
}

export function guidedStepText(message: { role?: unknown; status?: unknown; metadata?: unknown }, ref: GuidedStepRef): string | null {
  if (!isPublishedAnswer(message)) return null
  const blocks = (message.metadata as Record<string, unknown>).resolution_blocks
  if (!Array.isArray(blocks)) return null
  const block = blocks.find(block => isGuidanceBlock(block) && block.block_id === ref.block_id)
  if (!isGuidanceBlock(block) || !['immediate_actions', 'evidence_checklist'].includes(block.block_type) ||
    block.grounding === 'requires_confirmation') return null
  const part = guidanceParts(block.content)[ref.item_index]
  return part?.trackable ? part.content : null
}

export function guidedStepNotes(ref: GuidedStepRef): string {
  return JSON.stringify({ kind: 'guided_step', version: 1, ...ref })
}

export function matchesGuidedStep(action: { notes: string; title: string }, ref: GuidedStepRef, text: string): boolean {
  if (action.title !== text) return false
  try {
    const note = JSON.parse(action.notes)
    return note?.kind === 'guided_step' && note.version === 1 && note.message_id === ref.message_id &&
      note.block_id === ref.block_id && note.item_index === ref.item_index
  } catch { return false }
}
