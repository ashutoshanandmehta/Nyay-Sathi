import type { AgentAnswer,Language } from './contracts.ts'

// Entire-message allowlist. Mixed legal messages, intake replies, attachments
// and unknown wording always use the normal reasoning and verification path.
export function routineReply(content:string,language:Language,attachmentIds:string[]):AgentAnswer|null {
  if(attachmentIds.length)return null
  const normalized=content.normalize('NFKC').toLowerCase().trim().replace(/[.!?,।🙏👋\s]+$/gu,'').trim()
  const greeting=/^(?:hi|hello|hey|namaste|namaskar|नमस्ते|नमस्कार|हेलो)$/u.test(normalized)
  const thanks=/^(?:thanks|thank you|thank you so much|shukriya|dhanyavaad|dhanyawad|धन्यवाद|शुक्रिया)$/u.test(normalized)
  if(!greeting&&!thanks)return null
  const text=language==='hi' ? (greeting?'नमस्ते। बताइए, मैं आपकी किस बात में मदद करूँ?':'आपका स्वागत है। ज़रूरत पड़ने पर आप इस मामले पर वापस आ सकते हैं।')
    :language==='hinglish'?(greeting?'Namaste. Batayiye, kis baat mein madad chahiye?':'Aapka swagat hai. Zaroorat ho to is case par wapas aa sakte hain.')
    :(greeting?'Hello. What would you like help with?':"You’re welcome. You can return to this case whenever you need.")
  return {central_question:content,tasks:[{task_id:'routine',title:'Conversation',intent:'conversation',domain:'general',case_link:'unrelated'}],claims:[{claim_id:'routine_reply',task_id:'routine',kind:'practical',grounding:'practical_precaution',block_type:'direct_answer',text}],case_patches:[]}
}
