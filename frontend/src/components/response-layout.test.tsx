import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import MessageView, { formatInlineCitations } from './MessageView'
import type { Message, ResolutionBlock } from '../types'

const block=(type:ResolutionBlock['block_type'],content:string):ResolutionBlock=>({block_id:type,block_type:type,title:type,content,items:[content],grounding:'practical_precaution',claim_ids:[],source_ids:[],revision:1,publication_status:'approved'})
const message=(content:string,blocks?:ResolutionBlock[]):Message=>({id:'fixture',role:'assistant',content,created_at:'2026-12-07',metadata:{resolution_blocks:blocks}} as Message)

describe('approved response presentation',()=>{
  it('preserves reviewed conditions immediately before citations',()=>{
    const text='The route may apply (except for commercial purchases) [1](#cite-1)'
    expect(formatInlineCitations(text)).toBe(text)
  })
  it('renders a draft exactly once from structured blocks',()=>{
    render(<MessageView message={message('Unique prepared draft',[block('document','Unique prepared draft')])} onSources={()=>{}}/>)
    expect(screen.getAllByText('Unique prepared draft')).toHaveLength(1)
    expect(screen.getByRole('button',{name:/copy prepared draft/i})).toBeInTheDocument()
  })
  it('renders titles and source buttons inside action items',()=>{
    const sources=vi.fn()
    const actions={...block('immediate_actions','Contact support.'),items:['Keep the invoice [1](#cite-1)','Record the reply.']}
    const item=message('flat text',[actions])
    item.metadata!.sources=[{passage_id:'source-1',citation_number:1,title:'Official source',locator:'Section 1'} as any]
    render(<MessageView message={item} onSources={sources}/>)
    expect(screen.getByText('immediate_actions')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button',{name:'Source 1: Official source'}))
    expect(sources).toHaveBeenCalledWith(item.metadata!.sources,1)
    expect(screen.queryByText('flat text')).not.toBeInTheDocument()
  })
  it('keeps Markdown compatibility for older messages',()=>{
    render(<MessageView message={message('**Previous answer**')} onSources={()=>{}}/>)
    expect(screen.getByText('Previous answer').tagName).toBe('STRONG')
  })
})
