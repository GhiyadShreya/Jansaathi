import React, { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Language } from '../types';

type L = Record<Language, string>;

const T = {
  label: { en: 'Clear profile & restart', hi: 'प्रोफ़ाइल मिटाएँ और फिर से शुरू करें', pa: 'ਪ੍ਰੋਫਾਈਲ ਮਿਟਾਓ ਅਤੇ ਮੁੜ ਸ਼ੁਰੂ ਕਰੋ', gu: 'પ્રોફાઇલ કાઢી નાખો અને ફરી શરૂ કરો' },
  confirm: {
    en: 'This deletes your details, documents list and chat from this device. Continue?',
    hi: 'इससे इस फ़ोन से आपकी जानकारी, दस्तावेज़ सूची और चैट मिट जाएगी। आगे बढ़ें?',
    pa: 'ਇਸ ਨਾਲ ਇਸ ਫ਼ੋਨ ਤੋਂ ਤੁਹਾਡੀ ਜਾਣਕਾਰੀ, ਦਸਤਾਵੇਜ਼ ਸੂਚੀ ਅਤੇ ਚੈਟ ਮਿਟ ਜਾਵੇਗੀ। ਅੱਗੇ ਵਧੀਏ?',
    gu: 'આનાથી આ ફોન પરથી તમારી માહિતી, દસ્તાવેજ યાદી અને ચેટ કાઢી નખાશે. આગળ વધીએ?',
  },
  yes: { en: 'Yes, clear and restart', hi: 'हाँ, मिटाकर फिर शुरू करें', pa: 'ਹਾਂ, ਮਿਟਾ ਕੇ ਮੁੜ ਸ਼ੁਰੂ ਕਰੋ', gu: 'હા, કાઢીને ફરી શરૂ કરો' },
  cancel: { en: 'Cancel', hi: 'रद्द करें', pa: 'ਰੱਦ ਕਰੋ', gu: 'રદ કરો' },
} satisfies Record<string, L>;

interface Props {
  language: Language;
  onRestart: () => void;
  className?: string;
}

/** Two-step "clear profile & restart": the first tap asks, the second clears and goes back to the start. */
export const RestartButton: React.FC<Props> = ({ language, onRestart, className = '' }) => {
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <button onClick={() => setAsking(true)}
        className={`w-full flex items-center justify-center gap-2 py-3 px-4 rounded-2xl text-sm font-bold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 transition-colors ${className}`}>
        <RotateCcw size={16} /> {T.label[language]}
      </button>
    );
  }
  return (
    <div role="alertdialog" aria-label={T.label[language]} className={`rounded-2xl p-4 bg-red-50 border-2 border-red-200 space-y-3 ${className}`}>
      <p className="text-sm font-semibold text-red-900">{T.confirm[language]}</p>
      <div className="flex flex-wrap gap-2">
        <button onClick={onRestart} className="flex-1 min-w-[8rem] py-2.5 px-3 rounded-xl text-sm font-black text-white bg-red-600 hover:bg-red-700">
          {T.yes[language]}
        </button>
        <button onClick={() => setAsking(false)} className="flex-1 min-w-[6rem] py-2.5 px-3 rounded-xl text-sm font-bold text-gray-700 bg-white border border-gray-200 hover:bg-gray-50">
          {T.cancel[language]}
        </button>
      </div>
    </div>
  );
};
