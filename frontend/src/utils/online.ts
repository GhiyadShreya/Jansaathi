import { useEffect, useState } from 'react';
import { Language } from '../types';

export const isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine);

export function useOnline(): boolean {
  const [online, setOnline] = useState(isOnline);
  useEffect(() => {
    const update = () => setOnline(isOnline());
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  return online;
}

type L = Record<Language, string>;

export const OFFLINE_TEXT = {
  banner: {
    en: "You're offline. Your schemes, money card, document list and forms still work. Chat, photo checks and voice need internet.",
    hi: 'आप ऑफ़लाइन हैं। आपकी योजनाएँ, पैसे का कार्ड, दस्तावेज़ सूची और फ़ॉर्म चलते रहेंगे। चैट, फ़ोटो जाँच और आवाज़ के लिए इंटरनेट चाहिए।',
    pa: 'ਤੁਸੀਂ ਆਫ਼ਲਾਈਨ ਹੋ। ਤੁਹਾਡੀਆਂ ਯੋਜਨਾਵਾਂ, ਪੈਸੇ ਵਾਲਾ ਕਾਰਡ, ਦਸਤਾਵੇਜ਼ ਸੂਚੀ ਅਤੇ ਫ਼ਾਰਮ ਚੱਲਦੇ ਰਹਿਣਗੇ। ਚੈਟ, ਫ਼ੋਟੋ ਜਾਂਚ ਅਤੇ ਆਵਾਜ਼ ਲਈ ਇੰਟਰਨੈੱਟ ਚਾਹੀਦਾ ਹੈ।',
    gu: 'તમે ઓફલાઇન છો. તમારી યોજનાઓ, પૈસાનું કાર્ડ, દસ્તાવેજ યાદી અને ફોર્મ ચાલુ રહેશે. ચેટ, ફોટો ચકાસણી અને અવાજ માટે ઇન્ટરનેટ જોઈએ.',
  },
  chat: {
    en: "You're offline, so I can't answer questions right now. Your schemes and the money card on Home still work. Ask me again when you're back online.",
    hi: 'आप ऑफ़लाइन हैं, इसलिए अभी सवालों के जवाब नहीं दे सकती। होम पर आपकी योजनाएँ और पैसे का कार्ड चलते हैं। इंटरनेट आने पर फिर पूछिए।',
    pa: 'ਤੁਸੀਂ ਆਫ਼ਲਾਈਨ ਹੋ, ਇਸ ਲਈ ਹੁਣੇ ਸਵਾਲਾਂ ਦੇ ਜਵਾਬ ਨਹੀਂ ਦੇ ਸਕਦੀ। ਹੋਮ ’ਤੇ ਤੁਹਾਡੀਆਂ ਯੋਜਨਾਵਾਂ ਅਤੇ ਪੈਸੇ ਵਾਲਾ ਕਾਰਡ ਚੱਲਦੇ ਹਨ। ਇੰਟਰਨੈੱਟ ਆਉਣ ’ਤੇ ਫਿਰ ਪੁੱਛੋ।',
    gu: 'તમે ઓફલાઇન છો, તેથી હમણાં પ્રશ્નોના જવાબ આપી શકતી નથી. હોમ પર તમારી યોજનાઓ અને પૈસાનું કાર્ડ ચાલે છે. ઇન્ટરનેટ આવે ત્યારે ફરી પૂછો.',
  },
  needsInternet: {
    en: 'Needs internet', hi: 'इंटरनेट चाहिए', pa: 'ਇੰਟਰਨੈੱਟ ਚਾਹੀਦਾ ਹੈ', gu: 'ઇન્ટરનેટ જોઈએ',
  },
  docCheck: {
    en: "Checking a document photo needs internet. Your document list is saved: upload when you're back online.",
    hi: 'दस्तावेज़ की फ़ोटो जाँचने के लिए इंटरनेट चाहिए। आपकी दस्तावेज़ सूची सुरक्षित है: इंटरनेट आने पर अपलोड करें।',
    pa: 'ਦਸਤਾਵੇਜ਼ ਦੀ ਫ਼ੋਟੋ ਜਾਂਚਣ ਲਈ ਇੰਟਰਨੈੱਟ ਚਾਹੀਦਾ ਹੈ। ਤੁਹਾਡੀ ਦਸਤਾਵੇਜ਼ ਸੂਚੀ ਸੁਰੱਖਿਅਤ ਹੈ: ਇੰਟਰਨੈੱਟ ਆਉਣ ’ਤੇ ਅਪਲੋਡ ਕਰੋ।',
    gu: 'દસ્તાવેજનો ફોટો ચકાસવા ઇન્ટરનેટ જોઈએ. તમારી દસ્તાવેજ યાદી સાચવેલી છે: ઇન્ટરનેટ આવે ત્યારે અપલોડ કરો.',
  },
} satisfies Record<string, L>;
