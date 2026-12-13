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

/** Earlier messages sent with each question, so a follow-up ("how do I apply for it?") makes sense. */
const HISTORY_SENT = 6;

export async function getChatReply(
  message: string,
  profile: UserProfile,
  language: Language,
  history: { role: 'user' | 'ai'; text: string }[] = [],
): Promise<ChatReply> {
  if (!isOnline()) return { reply: OFFLINE_TEXT.chat[language] };
  try {
    const data = await post<{ reply: string; segments?: SpeechSegment[] }>('/chat/', {
      message, profile, language, history: history.slice(-HISTORY_SENT),
    });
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
export type Verdict = 'ok' | 'incomplete' | 'wrong_document' | 'not_needed' | 'unreadable' | 'blurry' | 'dark' | 'invalid_aadhaar' | 'locked_pdf';
/** Details read from a document (ID numbers are never returned, only masked). */
export interface DocFields { name?: string; father?: string; birth?: string; gender?: string; state?: string }
export interface DocMatch {
  kind: 'profile' | 'document'; field: 'name' | 'father' | 'birth' | 'age' | 'gender' | 'state';
  status: 'match' | 'partial' | 'mismatch'; value: string | number; other: string | number; other_doc?: DocType;
}
export interface DocCheck {
  doc_type: DocType; masked_id: string | null; expected: DocType | null; required: DocType[]; still_needed: DocType[];
  verdict: Verdict; valid: boolean; checked_by: 'local-ai' | 'rules'; checksum_failed: boolean; problems: string[];
  /** verified: right document, details agree. attention: right document, but details missing or differing. */
  status: 'verified' | 'attention' | 'rejected';
  template: { matched: boolean; found: string[]; missing: string[] };
  fields: DocFields;
  checks: DocMatch[];
  /** locked_pdf only: a password was given but did not open the PDF. */
  wrong_password?: boolean;
}
/** `others`: details read from the user's other documents, so this one is checked against them. */
export async function checkDocumentPhoto(file: File, schemeTitle: string, expected: string, profile: UserProfile,
  others: { doc_type: DocType; fields: DocFields }[], password = ''): Promise<DocCheck | null> {
  const form = new FormData();
  form.append('file', file); form.append('scheme_title', schemeTitle); form.append('expected', expected);
  form.append('profile', JSON.stringify({ name: profile.name, age: profile.age, gender: profile.gender, state: profile.state }));
  form.append('others', JSON.stringify(others));
  if (password) form.append('password', password);  // only to open a locked PDF; never stored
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
