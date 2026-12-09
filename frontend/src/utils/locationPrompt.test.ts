import { describe, expect, it } from 'vitest'
import {
  buildNaturalLocationReply,
  hasExplicitLocationMention,
  shouldShowLocationChip,
} from './locationPrompt'

describe('locationPrompt utilities', () => {
  it('does not show any fixed location prompt for general questions unless the assistant explicitly asked', () => {
    expect(
      shouldShowLocationChip({
        lastUserText: 'What is an FIR?',
        lastAssistantText: 'An FIR is a First Information Report under Section 173 BNSS.',
        userLocation: null,
        dismissed: false,
      }),
    ).toBe(false)
  })

  it('skips location chip when the user already explicitly named a city/state', () => {
    expect(hasExplicitLocationMention('Where should I register an FIR? I am in IIT Kanpur')).toBe(true)
    expect(
      shouldShowLocationChip({
        lastUserText: 'Where should I register an FIR? I am in IIT Kanpur',
        lastAssistantText: 'Which state or city did this happen in?',
        userLocation: null,
        dismissed: false,
      }),
    ).toBe(false)
  })

  it('offers a lightweight chip only when the assistant explicitly asked for city/state', () => {
    expect(
      shouldShowLocationChip({
        lastUserText: 'Where is my nearest consumer commission?',
        lastAssistantText: 'Which city or state are you in so I can share the right portal?',
        userLocation: null,
        dismissed: false,
      }),
    ).toBe(true)
  })

  it('builds a concise natural reply without canned portal instructions', () => {
    expect(buildNaturalLocationReply('Kanpur, Uttar Pradesh', 'en')).toBe("I'm in Kanpur, Uttar Pradesh.")
    expect(buildNaturalLocationReply('कानपुर, उत्तर प्रदेश', 'hi')).toBe('मैं अभी कानपुर, उत्तर प्रदेश में हूँ।')
  })
})
