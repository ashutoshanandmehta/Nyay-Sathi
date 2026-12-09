import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MessageView from './MessageView'
import { guidanceParts, guidedStepNotes, guidedStepText } from '../../../supabase/functions/nyay-api/guidance'
import type { Message, ResolutionBlock, UserActionItem } from '../types'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

function block(type: ResolutionBlock['block_type'], content: string): ResolutionBlock {
  return { block_id: `block-${type}`, block_type: type, title: `Your ${type}`, content,
    items: [], claim_ids: [], source_ids: [], grounding: 'practical_precaution' }
}
function message(blocks = [block('immediate_actions', '1. Save the order confirmation.\n2. Keep the seller’s reply, if available.')]): Message {
  return { id: 'answer-1', role: 'assistant', status: 'complete', created_at: '', content: 'The complete original answer.',
    metadata: { verification: { publication_safe: true }, resolution_blocks: blocks } }
}
const ref = { message_id: 'answer-1', block_id: 'block-immediate_actions', item_index: 0 }
const saved: UserActionItem = { id: 'action-1', conversation_id: 'case-1', title: 'Save the order confirmation.',
  notes: guidedStepNotes(ref), status: 'completed', created_at: '', updated_at: '' }

describe('published visual guidance', () => {
  it('preserves qualifications, sources and access to the full answer', () => {
    const onSources = vi.fn()
    const source = { source_id: 'source-1', passage_id: 'p1', title: 'Fixture source', locator: 'Paragraph 1', text: 'Test passage', canonical_url: 'https://example.gov.in/source', retrieved_at: '', limitations: 'Fixture only', citation_number: 1 }
    const cited = block('recommended_route', 'Check the applicable channel before filing. [1](#cite-1)')
    cited.source_ids = ['source-1']
    const value = message([cited, block('limitation', 'Eligibility has not been established.')])
    value.metadata.sources = [source]
    render(<MessageView message={value} onSources={onSources}/>)
    expect(screen.getByText('Eligibility has not been established.')).toBeInTheDocument()
    expect(screen.queryByText('The complete original answer.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Source 1: Fixture source' }))
    expect(onSources).toHaveBeenCalledWith([source], 1)
    fireEvent.click(screen.getByRole('button', { name: 'Full answer' }))
    expect(screen.getByText('The complete original answer.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Step-by-step' }))
    expect(screen.getByText('Eligibility has not been established.')).toBeInTheDocument()
  })

  it('waits for confirmation, prevents repeated clicks, and restores saved progress on remount', async () => {
    let finish!: () => void
    const save = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    const view = render(<MessageView message={message()} onSources={() => {}} onSaveStep={save}/>)
    const checkbox = screen.getByRole('checkbox', { name: 'Save the order confirmation.' })
    fireEvent.click(checkbox)
    expect(save).toHaveBeenCalledWith(ref, 'completed')
    expect(checkbox).not.toBeChecked()
    expect(checkbox).toBeDisabled()
    fireEvent.click(checkbox)
    expect(save).toHaveBeenCalledTimes(1)
    await act(async () => finish())
    view.unmount()
    render(<MessageView message={message()} onSources={() => {}} onSaveStep={save} actions={[saved]}/>)
    expect(screen.getByRole('checkbox', { name: 'Save the order confirmation.' })).toBeChecked()
    expect(screen.getByText('1/2')).toBeInTheDocument()
    expect(screen.getByText('Keep the seller’s reply, if available.')).toBeInTheDocument()
    expect(screen.getByText(/Ticks record what you report/)).toBeInTheDocument()
  })

  it('keeps failed saves unchecked and hides internal error details', async () => {
    render(<MessageView message={message()} onSources={() => {}} onSaveStep={vi.fn().mockRejectedValue(new Error('internal SQL and provider details'))}/>)
    const checkbox = screen.getByRole('checkbox', { name: 'Save the order confirmation.' })
    fireEvent.click(checkbox)
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not confirm the save'))
    expect(checkbox).not.toBeChecked()
    expect(checkbox).toBeEnabled()
    expect(screen.queryByText(/internal SQL/)).toBeNull()
  })

  it.each(['withheld', 'unknown-component', 'bad-grounding', 'duplicate-id'])('falls back to readable text for %s metadata', reason => {
    const value = message()
    if (reason === 'withheld') value.metadata.publication_status = 'withheld'
    if (reason === 'unknown-component') value.metadata.resolution_blocks![0].block_type = 'script' as never
    if (reason === 'bad-grounding') value.metadata.resolution_blocks![0].grounding = 'invented' as never
    if (reason === 'duplicate-id') value.metadata.resolution_blocks!.push(value.metadata.resolution_blocks![0])
    render(<MessageView message={value} onSources={() => {}} onSaveStep={vi.fn()}/>)
    expect(screen.getByText('The complete original answer.')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Step-by-step' })).toBeNull()
  })

  it('does not offer progress controls for unconfirmed guidance or failed answers', () => {
    const item = block('immediate_actions', 'Confirm whether this happened.')
    item.grounding = 'requires_confirmation'
    const value = message([item])
    const view = render(<MessageView message={value} onSources={() => {}} onSaveStep={vi.fn()}/>)
    expect(screen.queryByRole('checkbox')).toBeNull()
    view.rerender(<MessageView message={{ ...value, status: 'failed' }} onSources={() => {}} onSaveStep={vi.fn()}/>)
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('sends a question answer through chat and preserves it on failure', async () => {
    const answer = vi.fn().mockResolvedValue(false)
    render(<MessageView message={message([block('question', 'When did you request the refund?')])} onSources={() => {}} onAnswer={answer}/>)
    const box = screen.getByRole('textbox', { name: 'Your answer' })
    fireEvent.change(box, { target: { value: 'On 2 December' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not send'))
    expect(answer).toHaveBeenCalledWith('When did you request the refund?\n\nOn 2 December')
    expect(box).toHaveValue('On 2 December')
  })

  it('localizes the controls and keeps the same saved step identity', () => {
    render(<MessageView message={message()} onSources={() => {}} onSaveStep={vi.fn()} actions={[saved]} language="hi"/>)
    expect(screen.getByRole('button', { name: 'एक-एक कदम' })).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'आपकी तैयारी' })).toHaveAttribute('value', '1')
    expect(screen.getByText('सहेजा गया · आपके अनुसार')).toBeInTheDocument()
  })


})

describe('guidance contract', () => {
  it('keeps multiline qualifications intact and read-only', () => {
    expect(guidanceParts('1. Keep your receipts.\n   Only if available.')).toEqual([
      { content: '1. Keep your receipts.\n   Only if available.', trackable: false },
    ])
    expect(guidedStepText(message(), { ...ref, item_index: 1 })).toBe('Keep the seller’s reply, if available.')
    expect(guidedStepText(message(), { ...ref, item_index: 99 })).toBeNull()
    expect(guidedStepText({ ...message(), role: 'user' }, ref)).toBeNull()
  })
})
