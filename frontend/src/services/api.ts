import { UserProfile, Scheme, Language } from '../types';
import { API_BASE_URL } from '../config/api';
import type { SpeechSegment } from './tts';
import { isOnline, OFFLINE_TEXT } from '../utils/online';

const BASE_URL = API_BASE_URL;

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${path} failed (${res.status}): ${text}`);
  }
  return res.json();
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`);
  if (!res.ok) throw new Error(`API GET ${path} failed (${res.status})`);
  return res.json();
}

export interface ChatReply {
  reply: string;
  /** The reply in 1-3 parts, each with an avatar mood. Absent on error messages. */
  segments?: SpeechSegment[];
}

export async function getChatReply(
  message: string,
  profile: UserProfile,
  language: Language,
): Promise<ChatReply> {
  if (!isOnline()) return { reply: OFFLINE_TEXT.chat[language] };
  try {
    const data = await post<{ reply: string; segments?: SpeechSegment[] }>('/chat/', { message, profile, language });
    const segments = Array.isArray(data.segments)
      ? data.segments.filter(s => s && typeof s.text === 'string' && s.text.trim())
      : undefined;
    return { reply: data.reply, segments: segments?.length ? segments : undefined };
  } catch (e) {
    console.error('getChatReply error:', e);
    if (e instanceof Error && e.message.includes('AI key not set')) {
      return {
        reply: language === 'hi'
          ? 'AI कुंजी सेट नहीं है। AI जवाबों के लिए backend/.env में GROQ_API_KEY जोड़ें।'
          : 'AI key not set. Add GROQ_API_KEY to backend/.env to enable AI replies.',
      };
    }
    return { reply: ({
      en: 'Sorry, I could not respond right now. Please try again.',
      hi: 'क्षमा करें, अभी जवाब नहीं दे पा रही। कृपया दोबारा कोशिश करें।',
      pa: 'ਮਾਫ਼ ਕਰਨਾ, ਮੈਂ ਹੁਣੇ ਜਵਾਬ ਨਹੀਂ ਦੇ ਸਕੀ। ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
      gu: 'માફ કરશો, હું અત્યારે જવાબ આપી શકી નથી. કૃપા કરીને ફરી પ્રયાસ કરો.',
    } as Record<Language, string>)[language] };
  }
}

export async function getChatResponse(message: string, profile: UserProfile, language: Language): Promise<string> {
  return (await getChatReply(message, profile, language)).reply;
}

export async function getChatHistory(): Promise<{ role: 'user' | 'ai'; text: string }[]> {
  const data = await get<{ history: { role: 'user' | 'ai'; text: string }[] }>('/chat/history');
  return data.history;
}

export async function clearChatHistory(): Promise<void> {
  await fetch(`${BASE_URL}/chat/history`, { method: 'DELETE' });
}

export async function getMatchedSchemes(
  profile: UserProfile,
  language: Language,
): Promise<Scheme[]> {
  try {
    const data = await post<{ schemes: Scheme[] }>('/schemes/match', { profile, language });
    return data.schemes;
  } catch (e) {
    console.warn('getMatchedSchemes: server unavailable, matching on this device.', e);
    const { matchOnDevice } = await import('../utils/localMatch');
    return matchOnDevice(profile, language);
  }
}

export type DocType = 'aadhaar' | 'pan' | 'income' | 'caste' | 'ration' | 'land' | 'bank' | 'birth' | 'marksheet' | 'unknown';
export type Verdict = 'ok' | 'wrong_document' | 'not_needed' | 'unreadable' | 'invalid_aadhaar';
export interface DocCheck {
  doc_type: DocType; masked_id: string | null; expected: DocType | null; required: DocType[]; still_needed: DocType[];
  verdict: Verdict; valid: boolean; checked_by: 'local-ai' | 'rules'; checksum_failed: boolean; problems: string[];
}
export async function checkDocumentPhoto(file: File, schemeTitle: string, language: Language, expected = ''): Promise<DocCheck | null> {
  const form = new FormData();
  form.append('file', file); form.append('scheme_title', schemeTitle); form.append('language', language);
  form.append('expected', expected);
  try {
    const res = await fetch(`${BASE_URL}/verify/document`, { method: 'POST', body: form });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } catch (e) { console.error('checkDocumentPhoto', e); return null; }
}

export interface VerifyScheme { code: string; name: string; doc_types: DocType[] }
export async function getVerifySchemes(): Promise<VerifyScheme[]> {
  try { return (await get<{ schemes: VerifyScheme[] }>('/verify/schemes')).schemes; } catch { return []; }
}
