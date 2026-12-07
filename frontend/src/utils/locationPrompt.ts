import type { Language } from '../types'

export interface CoarseUserLocation {
  city?: string
  district?: string
  state?: string
  source?: 'browser_geolocation' | 'manual'
}

const LOCATION_SENSITIVE_USER_RE =
  /\b(fir|zero\s+fir|police\s+station|thana|chowki|cyber\s*(?:cell|police|crime)|consumer\s*(?:court|commission|forum)|district\s+court|high\s+court|family\s+court|labour\s*(?:court|office|commissioner)|tehsil|sdm|collector|magistrate|dlsa|slsa|legal\s+aid|lok\s+adalat|rera|rent\s+authority|sub[- ]?registrar|where\s+(?:should|can|do)\s+i\s+(?:go|file|report|register|complain|submit)|near\s+me|nearby|nearest|local\s+(?:office|court|police|lawyer|helpline)|kahan\s+(?:jaun|jau|jayein|file|karun|karu)|kaha\s+(?:jaun|jau|file))\b|थाना|एफआईआर|पुलिस\s+स्टेशन|अदालत|कोर्ट|तहसील|कहाँ\s+(?:जाऊँ|जाएँ|शिकायत|दर्ज)|नजदीकी|पास\s+का\s+थाना|उपभोक्ता\s+फोरम/iu

const ASSISTANT_ASKS_LOCATION_RE =
  /\b(share\s+(?:your\s+)?location|add\s+location|which\s+(?:state|city|district)|what\s+(?:state|city)|where\s+(?:did|in\s+india)\s+the\s+incident|state[- ]specific\s+portal|jurisdiction\s+depends\s+on\s+where)\b|किस\s+(?:राज्य|शहर|ज़िले|जिले)|कहाँ\s+हुई|लोकेशन\s+(?:जोड़ें|शेयर)/iu

const EXPLICIT_LOCATION_RE =
  /\b(iit\s+kanpur|kanpur|lucknow|varanasi|prayagraj|allahabad|noida|ghaziabad|agra|meerut|gorakhpur|uttar\s+pradesh|patna|gaya|muzaffarpur|bhagalpur|bihar|new\s+delhi|delhi|ncr|mumbai|pune|nagpur|thane|nashik|maharashtra|bengaluru|bangalore|mysuru|karnataka|hyderabad|telangana|chennai|coimbatore|madurai|tamil\s+nadu|kolkata|howrah|west\s+bengal|ahmedabad|surat|vadodara|rajkot|gujarat|jaipur|jodhpur|udaipur|kota|rajasthan|bhopal|indore|gwalior|jabalpur|madhya\s+pradesh|chandigarh|ludhiana|amritsar|jalandhar|punjab|gurugram|gurgaon|faridabad|haryana|kochi|trivandrum|thiruvananthapuram|kerala|bhubaneswar|odisha|ranchi|jamshedpur|jharkhand|raipur|chhattisgarh|dehradun|uttarakhand|shimla|himachal\s+pradesh|guwahati|assam|srinagar|jammu|goa)\b|कानपुर|लखनऊ|वाराणसी|प्रयागराज|नोएडा|उत्तर\s+प्रदेश|पटना|बिहार|दिल्ली|मुंबई|पुणे|महाराष्ट्र|बेंगलुरु|कर्नाटक|हैदराबाद|चेन्नई|कोलकाता|जयपुर|राजस्थान|भोपाल|इंदौर|मध्य\s+प्रदेश/iu

export function formatCoarseLocation(loc: CoarseUserLocation | null | undefined): string {
  if (!loc) return ''
  return [loc.city, loc.state].filter(Boolean).join(', ')
}

export function isLocationSensitiveQuery(text: string): boolean {
  return LOCATION_SENSITIVE_USER_RE.test(text || '')
}

export function assistantAskedForLocation(text: string): boolean {
  return ASSISTANT_ASKS_LOCATION_RE.test(text || '')
}

export function hasExplicitLocationMention(text: string): boolean {
  return EXPLICIT_LOCATION_RE.test(text || '')
}

export function shouldShowInlineLocationPrompt(params: {
  lastUserText: string
  lastAssistantText: string
  userLocation: CoarseUserLocation | null
  dismissed: boolean
  awaitingIncidentConfirmation: boolean
}): 'ask_share' | 'confirm_incident' | null {
  if (params.dismissed) return null
  if (params.awaitingIncidentConfirmation && params.userLocation) {
    return 'confirm_incident'
  }
  if (params.userLocation) return null
  const userText = (params.lastUserText || '').trim()
  const assistantText = (params.lastAssistantText || '').trim()
  if (!userText || !assistantText) return null
  if (hasExplicitLocationMention(userText)) return null
  if (isLocationSensitiveQuery(userText) || assistantAskedForLocation(assistantText)) {
    return 'ask_share'
  }
  return null
}

export function buildIncidentHereMessage(locationLabel: string, language: Language): string {
  if (language === 'hi') {
    return `यह घटना ${locationLabel} में हुई थी। कृपया इस स्थान के अनुसार सही आधिकारिक पोर्टल, हेल्पलाइन और अगले कदम बताएं।`
  }
  if (language === 'hinglish') {
    return `Yeh incident ${locationLabel} mein hua tha. Please is location ke hisaab se sahi official portals, helplines aur next steps batayein.`
  }
  return `The incident happened in ${locationLabel}. Please provide the specific official portals, helplines, and jurisdiction steps for this location.`
}

export function buildIncidentElsewhereMessage(
  currentLocationLabel: string,
  incidentPlace: string,
  language: Language,
): string {
  const place = incidentPlace.trim()
  if (currentLocationLabel) {
    if (language === 'hi') {
      return `मैं अभी ${currentLocationLabel} में हूँ, लेकिन यह घटना ${place} में हुई थी। कृपया दोनों स्थानों के अधिकार-क्षेत्र, आधिकारिक पोर्टल और अगले कदम बताएं।`
    }
    if (language === 'hinglish') {
      return `Main abhi ${currentLocationLabel} mein hoon, lekin incident ${place} mein hua tha. Please jurisdiction, official portals aur next steps batayein.`
    }
    return `I am currently in ${currentLocationLabel}, but the incident happened in ${place}. Please guide me on territorial jurisdiction, Zero FIR or online filing options, and official portals.`
  }
  if (language === 'hi') {
    return `यह घटना ${place} में हुई थी। कृपया इस स्थान के अनुसार सही आधिकारिक पोर्टल, हेल्पलाइन और अगले कदम बताएं।`
  }
  if (language === 'hinglish') {
    return `Yeh incident ${place} mein hua tha. Please is location ke hisaab se sahi official portals, helplines aur next steps batayein.`
  }
  return `The incident happened in ${place}. Please provide the specific official portals, helplines, and jurisdiction steps for this location.`
}
