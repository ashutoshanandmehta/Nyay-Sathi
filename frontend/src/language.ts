import { Briefcase, Landmark, ShieldAlert, Undo2 } from 'lucide-react'
import type { Language } from './types'

export interface WelcomeContent {
  badge: string
  headline: string
  description: string
  problemTitle: string
  problemSub: string
  voiceHeading: string
  placeholder: string
}

export const WELCOME_CONTENT: Record<Language, WelcomeContent> = {
  hi: {
    badge: 'नमस्ते! 😊',
    headline: 'बताइए, क्या हुआ?',
    description: 'अपनी बात खुलकर बताइए। हम आपकी परेशानी समझकर कानूनी विकल्प बताएँगे।',
    problemTitle: 'कुछ आम परेशानियाँ',
    problemSub: 'क्या आपके साथ भी ऐसा हुआ है?',
    voiceHeading: 'बोलकर अपनी बात बताइए',
    placeholder: 'चाहें तो यहाँ लिखें…',
  },
  en: {
    badge: 'Hello! 😊',
    headline: 'What happened?',
    description: 'Tell us what happened in your own words. We’ll help you understand your legal options.',
    problemTitle: 'Common Problems',
    problemSub: 'Has something like this happened to you?',
    voiceHeading: 'Tell us what happened',
    placeholder: 'Type your message or question here…',
  },
  hinglish: {
    badge: 'Namaste! 😊',
    headline: 'Bataiye, kya hua?',
    description: 'Apni baat khulkar bataiye. Hum aapki pareshani samajhkar legal options samjhayenge.',
    problemTitle: 'Kuch aam pareshaniyan',
    problemSub: 'Kya aapke saath bhi aisa hua hai?',
    voiceHeading: 'Bolkar apni baat bataiye',
    placeholder: 'Chahein toh yahan likhein...',
  },
}

export const LANGUAGE_TAG: Record<Language, string> = { hi: 'hi', en: 'en', hinglish: 'hi-Latn' }

export const CHAT_COPY = {
  hi: {
    subtitle: 'Nyay Saathi एक AI सहायक है।',
    case: 'आपका केस',
    roleplayLocked: 'पहले अपना केस बताइए, फिर Roleplay खुलेगा।',
    restoreError: 'पुरानी चैट लोड नहीं हो पाई। फिर से कोशिश करें।',
    restoreRetry: 'फिर से कोशिश करें',
    restoring: 'चैट लोड हो रही है…',
    micHelper: 'माइक दबाकर रखें और बोलें',
    micLabel: 'बोलने के लिए माइक या स्पेस दबाकर रखें',
    connecting: 'माइक जुड़ रहा है…',
    listening: 'सुन रहे हैं',
    release: 'पूरा करने के लिए छोड़ें। रद्द करने के लिए Esc दबाएँ।',
    finishing: 'आपकी बात लिखी जा रही है…',
    microphoneUnavailable: 'माइक इस्तेमाल करने की अनुमति नहीं मिली। चाहें तो अपनी बात लिखें।',
    noSpeech: 'आवाज़ सुनाई नहीं दी। माइक दबाकर बोलें, फिर छोड़ें।',
    transcriptionFailed: 'आपकी बात लिखी नहीं जा सकी। फिर से कोशिश करें या अपनी बात लिखें।',
    attach: 'दस्तावेज़ या फ़ोटो जोड़ें',
    message: 'संदेश',
    send: 'भेजें',
    sendError: 'संदेश नहीं भेजा जा सका। आपका लिखा संदेश सुरक्षित है।',
    uploading: 'फ़ाइल अपलोड हो रही है…',
    disclaimer: 'यह सिर्फ़ सामान्य कानूनी जानकारी है, वकील की सलाह नहीं।',
  },
  en: {
    subtitle: 'Nyay Saathi is an AI assistant.',
    case: 'Your case',
    roleplayLocked: 'Describe your case first to unlock Roleplay.',
    restoreError: 'Could not load your chat. Please try again.',
    restoreRetry: 'Try again',
    restoring: 'Loading your chat…',
    micHelper: 'Press and hold the mic while you speak',
    micLabel: 'Hold to talk, or hold Space',
    connecting: 'Connecting microphone…',
    listening: 'Listening',
    release: 'Release to finish. Press Esc to cancel.',
    finishing: 'Finishing transcript…',
    microphoneUnavailable: 'Microphone permission was not available.',
    noSpeech: 'No speech was picked up. Hold the mic and speak, then release.',
    transcriptionFailed: 'Transcription failed. Please try again or type your message.',
    attach: 'Attach a document or photo',
    message: 'Message',
    send: 'Send message',
    sendError: 'Could not send. Your draft is preserved.',
    uploading: 'Uploading and extracting…',
    disclaimer: 'This is general legal information. For legal advice, speak to a lawyer.',
  },
  hinglish: {
    subtitle: 'Nyay Saathi ek AI sahayak hai.',
    case: 'Aapka case',
    roleplayLocked: 'Pehle apna case batayein, phir Roleplay khulega',
    restoreError: 'Purani chat load nahi ho paayi. Phir se koshish karein.',
    restoreRetry: 'Phir try karein',
    restoring: 'Chat load ho rahi hai…',
    micHelper: 'Mic daba kar rakhein aur bolein',
    micLabel: 'Bolne ke liye mic ya Space daba kar rakhein',
    connecting: 'Mic connect ho raha hai…',
    listening: 'Sun rahe hain',
    release: 'Poora hone par chhod dein. Cancel karne ke liye Esc dabayein.',
    finishing: 'Aapki baat likhi ja rahi hai…',
    microphoneUnavailable: 'Mic ki permission nahi mili. Chahein toh apni baat likhein.',
    noSpeech: 'Awaaz sunai nahi di. Mic daba kar bolein, phir chhod dein.',
    transcriptionFailed: 'Aapki baat likhi nahi ja saki. Phir try karein ya apni baat likhein.',
    attach: 'Document ya photo attach karein',
    message: 'Message',
    send: 'Bhejein',
    sendError: 'Message nahi bheja ja saka. Aapka draft abhi bhi yahan hai.',
    uploading: 'File upload ho rahi hai…',
    disclaimer: 'Yeh sirf general legal jaankari hai, wakeel ki salah nahi.',
  },
}

export const STARTER_CARDS = [
  { icon: Landmark, text: {
    hi: 'बैंक ने मेरे पैसे रोक रखे हैं…', en: 'My bank has put a hold on my money…',
    hinglish: 'Bank ne mere paise hold kar rakhe hain...',
  } },
  { icon: Undo2, text: {
    hi: 'सामान लौटाया, पर पैसे वापस नहीं मिले…', en: 'I returned an item but didn’t get a refund…',
    hinglish: 'Saman return kiya, par refund nahi mila...',
  } },
  { icon: ShieldAlert, text: {
    hi: 'मेरे साथ ऑनलाइन धोखाधड़ी हुई है…', en: 'I think I was scammed online…',
    hinglish: 'Mere saath online fraud hua hai...',
  } },
  { icon: Briefcase, text: {
    hi: 'मुझे समय पर तनख़्वाह नहीं मिली…', en: 'I haven’t been paid my salary…',
    hinglish: 'Mujhe salary time par nahi mili...',
  } },
]

// Unambiguous Hinglish marker tokens that do not collide with standard English words.
const HINGLISH_UNAMBIGUOUS = new Set([
  'hai', 'hain', 'hona', 'hoga', 'hogi', 'hoge', 'hua', 'hue', 'hui',
  'nahi', 'nahin', 'mat',
  'kya', 'kyu', 'kyun', 'kaise', 'kaha', 'kahan', 'kab', 'kisko', 'kisse', 'kaun',
  'kare', 'karein', 'karna', 'karne', 'karo', 'kiya', 'kiye',
  'diya', 'diye', 'dena', 'dene',
  'gaya', 'gaye', 'gayi', 'jana', 'jao', 'jaun',
  'paise', 'paisa', 'rupaye', 'rupay', 'kat', 'kate', 'katgaye', 'katwaye',
  'mera', 'meri', 'mere', 'mujhe', 'mujhko', 'mai', 'main',
  'hume', 'humko', 'hamara', 'hamari', 'hamare',
  'aap', 'aapka', 'aapke', 'aapki', 'aapne', 'aapko',
  'tum', 'tumhara', 'tumhe', 'tumko',
  'uska', 'uski', 'uske', 'usne', 'unka', 'unke', 'unki', 'unhone',
  'iska', 'iski', 'iske', 'isne', 'inke', 'inhe',
  'bataiye', 'batao', 'bataye', 'boliye', 'suno', 'dekho',
  'chahiye', 'mila', 'mile', 'mili', 'milna',
  'raha', 'rahe', 'rahi', 'tha', 'thi',
  'bhi', 'toh', 'lekin', 'magar',
  'baat', 'cheez', 'saman', 'khata', 'shikayat', 'thaney', 'thana',
  'abhi', 'pehle', 'baad', 'bheja', 'bhejo', 'wapas', 'laute', 'lautaya', 'rok', 'roka', 'rakha',
])

// English indicator words
const ENGLISH_WORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'has', 'have', 'had', 'and', 'or', 'to', 'in', 'on', 'at', 'by', 'for', 'with',
  'my', 'i', 'me', 'you', 'your', 'we', 'our', 'it', 'its', 'they', 'their', 'this', 'that', 'these', 'those',
  'refund', 'fraud', 'money', 'bank', 'account', 'returned', 'return', 'order', 'ordered', 'item', 'product',
  'seller', 'merchant', 'complaint', 'police', 'help', 'what', 'how', 'can', 'should', 'where', 'when', 'why', 'who',
  'deducted', 'payment', 'transaction', 'defective', 'court', 'legal', 'rights', 'please', 'withheld', 'weeks',
  'under', 'act', 'section', 'draft', 'consumer', 'commission', 'notice', 'reply', 'process', 'limitation', 'period',
  'cheated', 'delivery', 'delayed', 'damaged', 'compensation', 'lawyer', 'guidance', 'advice',
])

/**
 * Automatically detects whether the input string is in Hindi (Devanagari),
 * Hinglish (romanized Hindi), or English.
 * Returns null if the text is too short or ambiguous to determine.
 */
export function detectLanguage(text: string): Language | null {
  if (!text || text.trim().length < 2) return null
  const trimmed = text.trim()

  // 1. Devanagari script check (Hindi)
  const devanagariMatches = trimmed.match(/[\u0900-\u097F]/g)
  const devanagariCount = devanagariMatches ? devanagariMatches.length : 0
  if (devanagariCount >= 3 || (trimmed.length > 0 && devanagariCount / trimmed.length > 0.15)) {
    return 'hi'
  }

  // 2. Tokenize Latin script words
  const lower = trimmed.toLowerCase()
  const words = lower.match(/[a-z]+/g) || []
  if (words.length === 0) return null

  // 3. Hinglish tokens check
  let hinglishCount = 0
  for (const w of words) {
    if (HINGLISH_UNAMBIGUOUS.has(w)) hinglishCount++
  }

  if (hinglishCount >= 1) {
    return 'hinglish'
  }

  // 4. English tokens check
  let englishCount = 0
  for (const w of words) {
    if (ENGLISH_WORDS.has(w)) englishCount++
  }

  if (englishCount >= 1 && hinglishCount === 0) {
    return 'en'
  }

  return null
}
