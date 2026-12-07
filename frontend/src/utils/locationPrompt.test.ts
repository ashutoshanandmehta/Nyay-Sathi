import { describe, expect, it } from 'vitest'
import {
  buildIncidentElsewhereMessage,
  buildIncidentHereMessage,
  hasExplicitLocationMention,
  isLocationSensitiveQuery,
  shouldShowInlineLocationPrompt,
} from './locationPrompt'

describe('locationPrompt utilities', () => {
  it('detects location-sensitive queries in English, Hindi, and Hinglish', () => {
    expect(isLocationSensitiveQuery('Where should I go to file an FIR?')).toBe(true)
    expect(isLocationSensitiveQuery('FIR darj karne ke liye kahan jaun?')).toBe(true)
    expect(isLocationSensitiveQuery('मुझे थाना कहाँ जाना होगा?')).toBe(true)
    expect(isLocationSensitiveQuery('Can I file in consumer court?')).toBe(true)
    expect(isLocationSensitiveQuery('What does Section 103 BNS mean?')).toBe(false)
  })

  it('skips prompt when the user already explicitly named a city/state', () => {
    expect(hasExplicitLocationMention('If I have to register for FIR, where should I go? I am in IIT Kanpur')).toBe(true)
    expect(
      shouldShowInlineLocationPrompt({
        lastUserText: 'Where should I register an FIR? I am in IIT Kanpur',
        lastAssistantText: 'Did the incident happen on the IIT Kanpur campus or somewhere else?',
        userLocation: null,
        dismissed: false,
        awaitingIncidentConfirmation: false,
      }),
    ).toBeNull()
  })

  it('shows ask_share when a location-sensitive question has no shared or named location', () => {
    expect(
      shouldShowInlineLocationPrompt({
        lastUserText: 'Where should I go to register an FIR?',
        lastAssistantText: 'You can visit any police station under BNSS Section 173(1).',
        userLocation: null,
        dismissed: false,
        awaitingIncidentConfirmation: false,
      }),
    ).toBe('ask_share')
  })

  it('transitions to confirm_incident after location is shared from the card', () => {
    expect(
      shouldShowInlineLocationPrompt({
        lastUserText: 'Where should I go to register an FIR?',
        lastAssistantText: 'You can visit any police station.',
        userLocation: { city: 'Kanpur', state: 'Uttar Pradesh', source: 'browser_geolocation' },
        dismissed: false,
        awaitingIncidentConfirmation: true,
      }),
    ).toBe('confirm_incident')
  })

  it('builds localized follow-up messages distinguishing current location vs incident location', () => {
    expect(buildIncidentHereMessage('Kanpur, Uttar Pradesh', 'en')).toContain('Kanpur, Uttar Pradesh')
    expect(buildIncidentHereMessage('कानपुर, उत्तर प्रदेश', 'hi')).toContain('कानपुर, उत्तर प्रदेश')
    const elsewhere = buildIncidentElsewhereMessage('Kanpur, Uttar Pradesh', 'Patna, Bihar', 'en')
    expect(elsewhere).toContain('currently in Kanpur, Uttar Pradesh')
    expect(elsewhere).toContain('incident happened in Patna, Bihar')
  })
})
