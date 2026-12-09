import type { Language } from '../types'

export interface CoarseUserLocation {
  city?: string
  district?: string
  state?: string
  source?: 'browser_geolocation' | 'manual'
}

const ASSISTANT_ASKS_LOCATION_RE =
  /\b(which\s+(?:state|city|district)|what\s+(?:state|city)|tell\s+me\s+(?:your|the)\s+(?:state|city)|share\s+(?:your\s+)?(?:city|state|location))\b|किस\s+(?:राज्य|शहर|ज़िले|जिले)/iu

const EXPLICIT_LOCATION_RE =
  /\b(iit\s+kanpur|kanpur|lucknow|varanasi|prayagraj|allahabad|noida|ghaziabad|agra|meerut|gorakhpur|uttar\s+pradesh|patna|gaya|muzaffarpur|bhagalpur|bihar|new\s+delhi|delhi|ncr|mumbai|pune|nagpur|thane|nashik|maharashtra|bengaluru|bangalore|mysuru|karnataka|hyderabad|telangana|chennai|coimbatore|madurai|tamil\s+nadu|kolkata|howrah|west\s+bengal|ahmedabad|surat|vadodara|rajkot|gujarat|jaipur|jodhpur|udaipur|kota|rajasthan|bhopal|indore|gwalior|jabalpur|madhya\s+pradesh|chandigarh|ludhiana|amritsar|jalandhar|punjab|gurugram|gurgaon|faridabad|haryana|kochi|trivandrum|thiruvananthapuram|kerala|bhubaneswar|odisha|ranchi|jamshedpur|jharkhand|raipur|chhattisgarh|dehradun|uttarakhand|shimla|himachal\s+pradesh|guwahati|assam|srinagar|jammu|goa)\b|कानपुर|लखनऊ|वाराणसी|प्रयागराज|नोएडा|उत्तर\s+प्रदेश|पटना|बिहार|दिल्ली|मुंबई|पुणे|महाराष्ट्र|बेंगलुरु|कर्नाटक|हैदराबाद|चेन्नई|कोलकाता|जयपुर|राजस्थान|भोपाल|इंदौर|मध्य\s+प्रदेश/iu

export function formatCoarseLocation(loc: CoarseUserLocation | null | undefined): string {
  if (!loc) return ''
  return [loc.city, loc.state].filter(Boolean).join(', ')
}

export function assistantAskedForLocation(text: string): boolean {
  return ASSISTANT_ASKS_LOCATION_RE.test(text || '')
}

export function hasExplicitLocationMention(text: string): boolean {
  return EXPLICIT_LOCATION_RE.test(text || '')
}

/**
 * Only offer a lightweight one-tap location helper if the AI itself explicitly
 * asked the user for their city/state and no location has been provided yet.
 */
export function shouldShowLocationChip(params: {
  lastUserText: string
  lastAssistantText: string
  userLocation: CoarseUserLocation | null
  dismissed: boolean
}): boolean {
  if (params.dismissed || params.userLocation) return false
  const userText = (params.lastUserText || '').trim()
  const assistantText = (params.lastAssistantText || '').trim()
  if (!userText || !assistantText) return false
  if (hasExplicitLocationMention(userText)) return false
  return assistantAskedForLocation(assistantText)
}

export function buildNaturalLocationReply(locationLabel: string, language: Language): string {
  if (language === 'hi') return `मैं अभी ${locationLabel} में हूँ।`
  if (language === 'hinglish') return `Main abhi ${locationLabel} mein hoon.`
  return `I'm in ${locationLabel}.`
}
