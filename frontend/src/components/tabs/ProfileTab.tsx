import React from 'react';
import { motion } from 'motion/react';
import { Language, UserProfile } from '../../types';
import { ProfileForm } from '../ProfileForm';
import { RestartButton } from '../RestartButton';
import { tr } from '../../utils/i18n';

interface ProfileTabProps {
  language: Language;
  profile: UserProfile;
  setProfile: (profile: UserProfile) => void;
  onSave: () => void;
  isSaving: boolean;
  onRestart: () => void;
}

export const ProfileTab: React.FC<ProfileTabProps> = ({
  language, profile, setProfile, onSave, isSaving, onRestart,
}) => (
  <motion.div
    initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }}
    className="max-w-2xl mx-auto"
  >
    <div
      className="rounded-3xl p-6 mb-5"
      style={{ background: 'linear-gradient(135deg, #FFF7ED, #FFF0E8)', border: '1px solid #FED7AA' }}
    >
      <h2 className="text-2xl font-black text-gray-900" style={{ fontFamily: "'Baloo 2', 'Baloo Bhai 2', 'Baloo Paaji 2', cursive" }}>
        {language === 'hi' ? '👤 आपकी प्रोफ़ाइल' : language === 'pa' ? '👤 ਤੁਹਾਡੀ ਪ੍ਰੋਫਾਈਲ' : language === 'gu' ? '👤 તમારી પ્રોફાઇલ' : '👤 Your Profile'}
      </h2>
      <p className="text-sm text-gray-500 mt-1">
        {language === 'hi' ? 'सटीक जानकारी से बेहतर योजनाएं मिलती हैं' : language === 'pa' ? 'ਸਹੀ ਵੇਰਵੇ ਬਿਹਤਰ ਯੋਜਨਾਵਾਂ ਲੱਭਣ ਵਿੱਚ ਮਦਦ ਕਰਦੇ ਹਨ' : language === 'gu' ? 'સાચી વિગતોથી વધુ સારી યોજનાઓ મળે છે' : 'Accurate details help find better schemes for you'}
      </p>
    </div>

    <div className="rounded-3xl p-6" style={{ background: 'white', border: '1px solid #F0EDE8' }}>
      <ProfileForm
        profile={profile}
        setProfile={setProfile}
        onSave={onSave}
        language={language}
        isSaving={isSaving}
      />
    </div>

    <div className="rounded-3xl p-6 mt-5 space-y-3" style={{ background: 'white', border: '1px solid #F0EDE8' }}>
      <h3 className="font-black text-gray-800">{tr(language, { en: 'Start over', hi: 'फिर से शुरू करें', pa: 'ਮੁੜ ਸ਼ੁਰੂ ਕਰੋ', gu: 'ફરી શરૂ કરો' })}</h3>
      <p className="text-sm text-gray-500">
        {tr(language, { en: 'For a new person, or to fill everything in again.', hi: 'नए व्यक्ति के लिए, या सब कुछ फिर से भरने के लिए।', pa: 'ਨਵੇਂ ਵਿਅਕਤੀ ਲਈ, ਜਾਂ ਸਭ ਕੁਝ ਮੁੜ ਭਰਨ ਲਈ।', gu: 'નવી વ્યક્તિ માટે, અથવા બધું ફરી ભરવા માટે.' })}
      </p>
      <RestartButton language={language} onRestart={onRestart} />
    </div>
  </motion.div>
);