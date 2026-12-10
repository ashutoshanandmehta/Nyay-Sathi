import { Briefcase, Landmark, ShieldAlert, Undo2 } from 'lucide-react'
import type { TopicArtKey } from './components/NyayArt'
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
    badge: 'भारतीय कानून · सरल मार्गदर्शन',
    headline: 'बताइए, क्या हुआ?',
    description: 'बोलकर या लिखकर अपनी बात बताएँ — साफ़ अधिकार और अगले कदम तुरंत जानें।',
    problemTitle: 'अपना विषय चुनें',
    problemSub: 'या नीचे अपना सवाल सीधे पूछें',
    voiceHeading: 'बोलकर पूछें',
    placeholder: 'अपना सवाल या परेशानी यहाँ लिखें…',
  },
  en: {
    badge: 'Indian Legal Guide · Private & Clear',
    headline: 'How can we help today?',
    description: 'Ask in your own words by voice or text. Get plain-language rights and clear next steps.',
    problemTitle: 'Start with a topic',
    problemSub: 'Pick a topic to add a question you can edit.',
    voiceHeading: 'Speak your question',
    placeholder: 'Ask a legal question or describe what happened…',
  },
  hinglish: {
    badge: 'Indian Legal Guide · Simple & Private',
    headline: 'Bataiye, kya hua?',
    description: 'Bolkar ya likhkar apna sawaal poochhein — simple language mein rights aur agle steps jaanein.',
    problemTitle: 'Topic chunein',
    problemSub: 'Ya neeche apna sawaal seedhe likhein',
    voiceHeading: 'Bolkar poochhein',
    placeholder: 'Apna sawaal ya pareshani yahan likhein…',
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
    chatUnavailable: 'यह चैट उपलब्ध नहीं है। आप नई बातचीत शुरू कर सकते हैं।',
    conversation: 'बातचीत',
    answerReady: 'जवाब तैयार है।',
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
    chatUnavailable: 'This chat is unavailable. You can start a new conversation here.',
    conversation: 'Conversation',
    answerReady: 'Your answer is ready.',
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
    chatUnavailable: 'Yeh chat available nahi hai. Aap yahan nayi baatcheet shuru kar sakte hain.',
    conversation: 'Baatcheet',
    answerReady: 'Aapka jawab taiyaar hai.',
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

export interface BentoStarterCard {
  art: TopicArtKey
  icon: typeof Landmark
  title: Record<Language, string>
  hint: Record<Language, string>
  text: Record<Language, string>
}

export const STARTER_CARDS: BentoStarterCard[] = [
  {
    art: 'police_fir',
    icon: ShieldAlert,
    title: { hi: 'पुलिस व FIR', en: 'Police & FIR', hinglish: 'Police & FIR' },
    hint: { hi: 'FIR दर्ज करना व Zero FIR अधिकार', en: 'Filing an FIR, Zero FIR & your rights', hinglish: 'FIR darj karna aur Zero FIR rights' },
    text: {
      hi: 'FIR क्या होती है और अगर पुलिस FIR दर्ज करने से मना करे तो क्या करें?',
      en: 'What is an FIR and what can I do if police refuse to register it?',
      hinglish: 'FIR kya hoti hai aur agar police FIR darj karne se mana kare toh kya karein?',
    },
  },
  {
    art: 'upi_fraud',
    icon: Landmark,
    title: { hi: 'UPI व बैंक फ्रॉड', en: 'UPI & Bank Fraud', hinglish: 'UPI & Bank Fraud' },
    hint: { hi: 'अटका पैसा, 1930 रिपोर्ट व RBI नियम', en: 'Stuck transfer, 1930 cyber report & RBI rules', hinglish: 'Fraud report 1930, stuck UPI & bank dispute' },
    text: {
      hi: 'मेरे साथ ऑनलाइन UPI धोखाधड़ी हुई है — पैसे बचाने के लिए तुरंत क्या करूँ?',
      en: 'I think I was scammed online via UPI — what should I do right now?',
      hinglish: 'Mere saath online UPI fraud hua hai — paise bachane ke liye turant kya karun?',
    },
  },
  {
    art: 'consumer_refund',
    icon: Undo2,
    title: { hi: 'रिफंड व उपभोक्ता', en: 'Refunds & Consumer', hinglish: 'Refunds & Consumer' },
    hint: { hi: 'खराब सामान, अटका रिफंड व शिकायत', en: 'Defective delivery, denied refund & NCH', hinglish: 'Wrong item, denied refund aur consumer complaint' },
    text: {
      hi: 'सामान लौटाया, पर पैसे वापस नहीं मिले — उपभोक्ता शिकायत कैसे करूँ?',
      en: 'I returned an item but didn’t get a refund — how do I escalate?',
      hinglish: 'Saman return kiya, par refund nahi mila — consumer complaint kaise karein?',
    },
  },
  {
    art: 'salary_work',
    icon: Briefcase,
    title: { hi: 'वेतन व नौकरी', en: 'Salary & Workplace', hinglish: 'Salary & Workplace' },
    hint: { hi: 'रुकी तनख़्वाह, नोटिस व श्रम अधिकार', en: 'Unpaid wages, FnF settlement & labour rights', hinglish: 'Ruki salary, FnF settlement aur labour rights' },
    text: {
      hi: 'मुझे समय पर तनख़्वाह नहीं मिली — अपने बकाया वेतन के लिए क्या करूँ?',
      en: 'I haven’t been paid my salary — what are my legal steps?',
      hinglish: 'Mujhe salary time par nahi mili — pending salary ke liye kya steps lein?',
    },
  },
  {
    art: 'land_property',
    icon: Landmark,
    title: { hi: 'जमीन व किराया', en: 'Property & Rent', hinglish: 'Property & Rent' },
    hint: { hi: 'दाखिल-खारिज, सिक्योरिटी डिपॉजिट', en: 'Security deposit, tenancy & land records', hinglish: 'Deposit refund, rent agreement aur property' },
    text: {
      hi: 'मकान मालिक मेरा सिक्योरिटी डिपॉजिट वापस नहीं कर रहा है, मैं क्या कर सकता हूँ?',
      en: 'My landlord is refusing to return my security deposit — what are my options?',
      hinglish: 'Mera landlord security deposit wapas nahi kar raha hai, main kya kar sakta hun?',
    },
  },
  {
    art: 'safety_rights',
    icon: ShieldAlert,
    title: { hi: 'सुरक्षा व परिवार', en: 'Safety & Family', hinglish: 'Safety & Family' },
    hint: { hi: 'घरेलू सुरक्षा, 112/181 व मुफ्त वकील', en: 'Protection rights, helplines & free legal aid', hinglish: 'Protection rights, 112/181 aur free legal aid' },
    text: {
      hi: 'मुफ़्त सरकारी कानूनी सहायता (DLSA) कैसे और किसे मिलती है?',
      en: 'How do I get free legal aid (DLSA) and who is eligible in India?',
      hinglish: 'Free legal aid (DLSA) kaise milti hai aur kaun eligible hota hai?',
    },
  },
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
