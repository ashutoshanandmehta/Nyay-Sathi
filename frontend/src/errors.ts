import type { Language } from './types'

export type SafeErrorCode =
  | 'auth_required'
  | 'auth_otp_failed'
  | 'auth_verify_failed'
  | 'auth_google_unavailable'
  | 'auth_google_failed'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'service_unavailable'
  | 'network_error'
  | 'request_failed'
  | 'turn_failed'
  | 'transfer_failed'
  | 'upload_empty'
  | 'upload_too_large'
  | 'unsupported_file_type'
  | 'upload_rejected'
  | 'storage_upload_failed'
  | 'storage_link_failed'
  | 'storage_list_failed'
  | 'storage_delete_failed'
  | 'storage_unavailable'
  | 'profile_load_failed'
  | 'profile_update_failed'
  | 'ticket_load_failed'
  | 'ticket_submit_failed'
  | 'ticket_close_failed'
  | 'invalid_input'
  | 'settings_save_failed'

const MESSAGES_EN: Record<SafeErrorCode, string> = {
  auth_required: 'Please sign in with your Gmail account to continue.',
  auth_otp_failed: 'Could not send a verification code right now. Please try again in a moment.',
  auth_verify_failed: 'Invalid or expired code. Please check your Gmail and try again.',
  auth_google_unavailable: 'Google sign-in is currently unavailable. Please sign in with Gmail OTP above.',
  auth_google_failed: 'Could not start Google sign-in right now. Please try Gmail OTP instead.',
  forbidden: 'You do not have permission to perform this action.',
  not_found: 'The requested item could not be found.',
  rate_limited: 'Too many requests. Please wait a moment and try again.',
  service_unavailable: 'The service is temporarily unavailable. Please try again shortly.',
  network_error: 'Unable to connect right now. Please check your internet connection and try again.',
  request_failed: 'Something went wrong while completing your request. Please try again.',
  turn_failed: 'We could not finish preparing your legal guidance. Please try sending your message again.',
  transfer_failed: 'Could not import the transfer package. Please verify your passphrase and file.',
  upload_empty: 'Cannot upload an empty file. Please choose a valid document.',
  upload_too_large: 'This file is too large. Please upload a smaller file.',
  unsupported_file_type: 'This file format is not supported. Please upload a PDF, image, or text file.',
  upload_rejected: 'This document could not be processed. Please try a clearer PDF, image, or text file.',
  storage_upload_failed: 'Could not upload your file right now. Please try again.',
  storage_link_failed: 'Could not open this private file right now. Please try again.',
  storage_list_failed: 'Could not load your uploaded files right now.',
  storage_delete_failed: 'Could not delete this file right now. Please try again.',
  storage_unavailable: 'Private file storage is only available when signed in.',
  profile_load_failed: 'Could not load your account profile right now.',
  profile_update_failed: 'Could not save your profile changes right now.',
  ticket_load_failed: 'Could not load your support requests right now.',
  ticket_submit_failed: 'Could not submit your support request right now.',
  ticket_close_failed: 'Could not close this support request right now.',
  invalid_input: 'Please check your details and try again.',
  settings_save_failed: 'Could not save your settings right now.',
}

const MESSAGES_HI: Record<SafeErrorCode, string> = {
  auth_required: 'आगे बढ़ने के लिए कृपया अपने Gmail खाते से साइन इन करें।',
  auth_otp_failed: 'अभी वेरिफिकेशन कोड नहीं भेजा जा सका। कृपया थोड़ी देर बाद फिर प्रयास करें।',
  auth_verify_failed: 'कोड अमान्य है या समाप्त हो गया है। कृपया अपना Gmail जाँचें और फिर प्रयास करें।',
  auth_google_unavailable: 'Google साइन-इन अभी उपलब्ध नहीं है। कृपया ऊपर दिए गए Gmail OTP से साइन इन करें।',
  auth_google_failed: 'अभी Google साइन-इन शुरू नहीं हो सका। कृपया Gmail OTP से प्रयास करें।',
  forbidden: 'आपको यह कार्रवाई करने की अनुमति नहीं है।',
  not_found: 'अनुरोधित जानकारी उपलब्ध नहीं है।',
  rate_limited: 'बहुत अधिक अनुरोध भेजे गए हैं। कृपया थोड़ा रुककर फिर प्रयास करें।',
  service_unavailable: 'सेवा अस्थायी रूप से अनुपलब्ध है। कृपया थोड़ी देर बाद प्रयास करें।',
  network_error: 'अभी कनेक्ट नहीं हो पा रहा है। कृपया अपना इंटरनेट कनेक्शन जाँचें।',
  request_failed: 'आपका अनुरोध पूरा करने में समस्या आई। कृपया फिर प्रयास करें।',
  turn_failed: 'कानूनी मार्गदर्शन तैयार नहीं हो सका। कृपया अपना संदेश फिर से भेजें।',
  transfer_failed: 'ट्रांसफ़र पैकेज इम्पोर्ट नहीं हो सका। कृपया पासफ़्रेज़ और फ़ाइल जाँचें।',
  upload_empty: 'खाली फ़ाइल अपलोड नहीं की जा सकती। कृपया सही दस्तावेज़ चुनें।',
  upload_too_large: 'यह फ़ाइल बहुत बड़ी है। कृपया छोटी फ़ाइल अपलोड करें।',
  unsupported_file_type: 'यह फ़ाइल फ़ॉर्मेट समर्थित नहीं है। कृपया PDF, इमेज या टेक्स्ट फ़ाइल अपलोड करें।',
  upload_rejected: 'यह दस्तावेज़ प्रोसेस नहीं हो सका। कृपया स्पष्ट PDF, इमेज या टेक्स्ट फ़ाइल अपलोड करें।',
  storage_upload_failed: 'अभी फ़ाइल अपलोड नहीं हो सकी। कृपया फिर प्रयास करें।',
  storage_link_failed: 'अभी यह निजी फ़ाइल नहीं खोली जा सकी। कृपया फिर प्रयास करें।',
  storage_list_failed: 'आपकी अपलोड की गई फ़ाइलें अभी लोड नहीं हो सकीं।',
  storage_delete_failed: 'अभी यह फ़ाइल हटाई नहीं जा सकी। कृपया फिर प्रयास करें।',
  storage_unavailable: 'निजी फ़ाइल स्टोरेज केवल साइन इन करने के बाद उपलब्ध है।',
  profile_load_failed: 'आपकी प्रोफ़ाइल अभी लोड नहीं हो सकी।',
  profile_update_failed: 'आपकी प्रोफ़ाइल के बदलाव अभी सहेजे नहीं जा सके।',
  ticket_load_failed: 'आपके सहायता अनुरोध अभी लोड नहीं हो सके।',
  ticket_submit_failed: 'आपका सहायता अनुरोध अभी सबमिट नहीं हो सका।',
  ticket_close_failed: 'यह सहायता अनुरोध अभी बंद नहीं किया जा सका।',
  invalid_input: 'कृपया अपने विवरण जाँचें और फिर प्रयास करें।',
  settings_save_failed: 'सेटिंग्स अभी सहेजी नहीं जा सकीं।',
}

const APPROVED_CODES = new Set<string>(Object.keys(MESSAGES_EN))

export class SafeAppError extends Error {
  readonly code: SafeErrorCode

  constructor(code: SafeErrorCode, language: Language = 'en', customMessage?: string) {
    super(customMessage || getLocalizedError(code, language))
    this.name = 'SafeAppError'
    this.code = code
  }
}

export function getLocalizedError(code: SafeErrorCode, language: Language = 'en'): string {
  if (language === 'hi') return MESSAGES_HI[code] || MESSAGES_HI.request_failed
  return MESSAGES_EN[code] || MESSAGES_EN.request_failed
}

export function mapHttpStatusToErrorCode(status: number, serverCode?: unknown): SafeErrorCode {
  if (typeof serverCode === 'string' && APPROVED_CODES.has(serverCode)) {
    return serverCode as SafeErrorCode
  }
  if (status === 401) return 'auth_required'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'not_found'
  if (status === 413) return 'upload_too_large'
  if (status === 415) return 'unsupported_file_type'
  if (status === 422 || status === 400) return 'invalid_input'
  if (status === 429) return 'rate_limited'
  if (status >= 500) return 'service_unavailable'
  return 'request_failed'
}

export function mapBackendErrorToSafeCode(raw: unknown, fallback: SafeErrorCode = 'request_failed'): SafeErrorCode {
  if (raw instanceof SafeAppError) return raw.code
  const msg = String(
    typeof raw === 'object' && raw !== null && 'message' in raw
      ? (raw as { message?: unknown }).message
      : raw ?? '',
  ).toLowerCase()

  if (!msg) return fallback
  if (msg.includes('rate limit') || msg.includes('too many requests') || msg.includes('429')) {
    return 'rate_limited'
  }
  if (msg.includes('jwt') || msg.includes('not authenticated') || msg.includes('unauthorized') || msg.includes('session')) {
    return 'auth_required'
  }
  if (msg.includes('otp') || msg.includes('token has expired') || msg.includes('invalid login')) {
    return 'auth_verify_failed'
  }
  if (msg.includes('payload too large') || msg.includes('exceeds') || msg.includes('too large')) {
    return 'upload_too_large'
  }
  if (msg.includes('mime') || msg.includes('unsupported') || msg.includes('file type')) {
    return 'unsupported_file_type'
  }
  if (msg.includes('network') || msg.includes('failed to fetch') || msg.includes('timeout') || msg.includes('abort')) {
    return 'network_error'
  }
  return fallback
}

export function getSafeErrorMessage(
  err: unknown,
  language: Language = 'en',
  fallback: SafeErrorCode = 'request_failed',
): string {
  if (err instanceof SafeAppError) {
    return getLocalizedError(err.code, language)
  }
  const code = mapBackendErrorToSafeCode(err, fallback)
  return getLocalizedError(code, language)
}

export function toSafeError(
  err: unknown,
  fallback: SafeErrorCode = 'request_failed',
  language: Language = 'en',
): SafeAppError {
  if (err instanceof SafeAppError) return err
  const code = mapBackendErrorToSafeCode(err, fallback)
  return new SafeAppError(code, language)
}
