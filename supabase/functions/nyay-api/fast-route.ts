import type { AgentAnswer,Language } from './contracts.ts'
import { publicIssueQuery } from './case-context.ts'

export function isStandalonePublicQuery(text: string, attachmentIds: string[]): boolean {
  if (attachmentIds.length || text.length > 130) return false
  const question = text.normalize('NFKC').trim().replace(/[?।]+$/u, '').trim()
  if (/\b(?:legal|law|rights?|court|police|judge|lawyer|counsel|suit|bail|arrest|officer|act|case|v\.?s?\.?|tribunal|bank|refund|consumer|my|our|this|that|here|above|deadline|lease|tax|limitation|section)\b|कानून|पुलिस|अधिकार|अदालत|धारा/iu.test(question) ||
      publicIssueQuery(question, [], 'unknown')) return false
  const name = question.match(/^who (?:is|was) (?!the\b|an?\b)(.+)$/i)?.[1]
  if (name && /^(?:[\p{L}][\p{L}\p{M}.'’-]*\s){1,4}[\p{L}][\p{L}\p{M}.'’-]*$/u.test(name)) return true
  return /^(?:what (?:is|are) (?:the )?|define |explain |how does )(?:[\p{L}\p{M} -]+)$/iu.test(question)
}

// Entire-message allowlist. Mixed legal messages, intake replies, attachments
// and unknown wording always use the normal reasoning and verification path.
export function routineReply(content:string,language:Language,attachmentIds:string[]):AgentAnswer|null {
  if(attachmentIds.length)return null
  const normalized=content.normalize('NFKC').toLowerCase().trim().replace(/[.!?,।🙏👋\s]+$/gu,'').trim()
  const greeting=/^(?:hi|hello|hey|namaste|namaskar|नमस्ते|नमस्कार|हेलो)$/u.test(normalized)
  const thanks=/^(?:thanks|thank you|thank you so much|shukriya|dhanyavaad|dhanyawad|धन्यवाद|शुक्रिया)$/u.test(normalized)
  const definition=/^(?:what(?:['’]s| is) (?:a |the )?refund reference(?: number)?|refund reference(?: number)? kya (?:hai|hota hai)|रिफंड रेफ़रेंस क्या है)$/u.test(normalized)
  const suggestion=/^(?:what should i do first if my refund hasn['’]t arrived|what should i do first if my refund has not arrived|refund nahi aaya pehle kya karun|रिफंड नहीं आया तो पहले क्या करूँ)$/u.test(normalized)
  if (!greeting && !thanks && !definition && !suggestion) return null
  const conversationText=language==='hi' ? (greeting?'नमस्ते। बताइए, मैं आपकी किस बात में मदद करूँ?':'आपका स्वागत है। ज़रूरत पड़ने पर आप इस मामले पर वापस आ सकते हैं।')
    :language==='hinglish'?(greeting?'Namaste. Batayiye, kis baat mein madad chahiye?':'Aapka swagat hai. Zaroorat ho to is case par wapas aa sakte hain.')
    :(greeting?'Hello. What would you like help with?':"You’re welcome. You can return to this case whenever you need.")
  const text = definition ? {
    en: 'A refund reference is an identifier your payment provider can use to trace a refund.',
    hi: 'रिफंड रेफ़रेंस एक पहचान संख्या है जिसकी मदद से भुगतान सेवा रिफंड का पता लगा सकती है।',
    hinglish: 'Refund reference ek ID hai jisse aapka payment provider refund trace kar sakta hai.',
  }[language] : suggestion ? {
    en: 'Ask the seller in writing whether they’ve issued the refund. If they have, ask for the refund reference so your payment provider can trace it.',
    hi: 'विक्रेता से लिखकर पूछें कि क्या उसने रिफंड भेज दिया है। यदि भेज दिया है, तो रिफंड रेफ़रेंस लें ताकि भुगतान सेवा उसका पता लगा सके।',
    hinglish: 'Seller se likhkar poochhein ki refund bheja hai ya nahi. Agar bheja hai, refund reference maangein taaki payment provider use trace kar sake.',
  }[language] : conversationText
  return {central_question:content,tasks:[{task_id:'routine',title:'Conversation',intent:'conversation',domain:'general',case_link:'unrelated'}],claims:[{claim_id:'routine_reply',task_id:'routine',kind:'practical',grounding:'practical_precaution',block_type:'direct_answer',text}],case_patches:[]}
}
