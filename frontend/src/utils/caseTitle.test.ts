import { describe, expect, it } from 'vitest'
import { deriveCaseTitleFromQuery, isDefaultCaseTitle } from './caseTitle'

describe('deriveCaseTitleFromQuery', () => {
  it('recognizes default placeholder titles', () => {
    expect(isDefaultCaseTitle('New case')).toBe(true)
    expect(isDefaultCaseTitle('new chat')).toBe(true)
    expect(isDefaultCaseTitle('')).toBe(true)
    expect(isDefaultCaseTitle('Land encroachment in UP')).toBe(false)
  })

  it('strips leading greetings/fillers and capitalizes cleanly', () => {
    expect(deriveCaseTitleFromQuery('Hi please help me with my landlord refusing to return security deposit?'))
      .toBe('My landlord refusing to return security deposit')
    expect(deriveCaseTitleFromQuery('Hello, bank deducted Rs 15000 via unauthorized UPI transaction!'))
      .toBe('Bank deducted Rs 15000 via unauthorized UPI…')
  })

  it('preserves Hindi Devanagari and Hinglish queries cleanly', () => {
    expect(deriveCaseTitleFromQuery('नमस्ते कृपया बताएं जमीन पर पड़ोसी ने कब्जा कर लिया है।'))
      .toBe('जमीन पर पड़ोसी ने कब्जा कर लिया है')
    expect(deriveCaseTitleFromQuery('thana report nahi likh raha hai kya kare'))
      .toBe('Thana report nahi likh raha hai kya kare')
  })
})
