import React, { useState } from 'react';
import { Bell, Globe, WifiLow } from 'lucide-react';
import { motion } from 'motion/react';
import { Language, UserProfile, LANGUAGES, AppStep } from '../../types';
import { Logo } from '../Logo';
import { setLowDataMode, useLowDataMode } from '../../utils/lowData';
import { RestartButton } from '../RestartButton';

const LOW_DATA_LABEL: Record<Language, { on: string; off: string }> = {
  en: { on: 'Low-data mode is on: avatar hidden, voice kept', off: 'Low-data mode: hide the avatar, keep the voice' },
  hi: { on: 'कम डेटा मोड चालू है: अवतार छिपा है, आवाज़ चालू है', off: 'कम डेटा मोड: अवतार छिपाएँ, आवाज़ रखें' },
  gu: { on: 'ઓછો ડેટા મોડ ચાલુ છે: અવતાર છુપાયેલ છે, અવાજ ચાલુ છે', off: 'ઓછો ડેટા મોડ: અવતાર છુપાવો, અવાજ રાખો' },
  pa: { on: 'ਘੱਟ ਡਾਟਾ ਮੋਡ ਚਾਲੂ ਹੈ: ਅਵਤਾਰ ਲੁਕਿਆ ਹੈ, ਆਵਾਜ਼ ਚਾਲੂ ਹੈ', off: 'ਘੱਟ ਡਾਟਾ ਮੋਡ: ਅਵਤਾਰ ਲੁਕਾਓ, ਆਵਾਜ਼ ਰੱਖੋ' },
};

const LowDataToggle: React.FC<{ language: Language }> = ({ language }) => {
  const lowData = useLowDataMode();
  const label = LOW_DATA_LABEL[language][lowData ? 'on' : 'off'];
  return (
    <button
      onClick={() => setLowDataMode(!lowData)}
      title={label}
      aria-label={label}
      aria-pressed={lowData}
      className="w-10 h-10 rounded-2xl flex items-center justify-center transition-all hover:scale-105"
      style={{ background: lowData ? '#FF6B35' : '#F5F0EB' }}
    >
      <WifiLow size={18} style={{ color: lowData ? 'white' : '#D97706' }} />
    </button>
  );
};

interface NavbarProps {
  language: Language;
  setLanguage: (lang: Language) => void;
  profile: UserProfile;
  unreadCount: number;
  showNotifications: boolean;
  setShowNotifications: (val: boolean) => void;
  setAppStep: (step: AppStep) => void;
  renderNotificationPanel: React.ReactNode;
  onRestart: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  language, setLanguage, profile,
  unreadCount, showNotifications, setShowNotifications,
  setAppStep, renderNotificationPanel, onRestart,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
  <nav
    className="sticky top-0 z-40 backdrop-blur-xl border-b"
    style={{ background: 'rgba(255,255,255,0.92)', borderColor: '#F0EDE8' }}
  >
    <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
      <Logo size="md" />

      <div className="flex items-center gap-3">
        <div className="hidden md:flex items-center gap-1 p-1 rounded-2xl" style={{ background: '#F5F0EB' }}>
          {(Object.keys(LANGUAGES) as Language[]).map(l => (
            <button
              key={l}
              onClick={() => setLanguage(l)}
              className="px-3 py-1.5 rounded-xl text-xs font-black transition-all"
              style={{
                background: language === l ? '#FF6B35' : 'transparent',
                color: language === l ? 'white' : '#9CA3AF',
              }}
            >
              {LANGUAGES[l].native}
            </button>
          ))}
        </div>

        <button
          className="md:hidden flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold"
          style={{ background: '#FFF7ED', color: '#D97706' }}
          onClick={() => setAppStep('language')}
        >
          <Globe size={14} />
          {LANGUAGES[language].native}
        </button>

        <LowDataToggle language={language} />

        <div className="relative">
          <button
            onClick={() => setShowNotifications(!showNotifications)}
            className="relative w-10 h-10 rounded-2xl flex items-center justify-center transition-all hover:scale-105"
            style={{ background: showNotifications ? '#FFF7ED' : '#F5F0EB' }}
          >
            <Bell size={18} style={{ color: '#D97706' }} />
            {unreadCount > 0 && (
              <motion.span
                initial={{ scale: 0 }} animate={{ scale: 1 }}
                className="absolute -top-1 -right-1 w-5 h-5 rounded-full text-[9px] font-black text-white flex items-center justify-center"
                style={{ background: '#EF4444' }}
              >
                {unreadCount}
              </motion.span>
            )}
          </button>
          {renderNotificationPanel}
        </div>

        <div className="flex items-center gap-2 pl-3 border-l" style={{ borderColor: '#F0EDE8' }}>
          <div className="hidden sm:block text-right">
            <p className="text-xs font-bold text-gray-800">{profile.name || 'Guest'}</p>
            <p className="text-[10px] text-gray-400">{profile.state || 'Set location'}</p>
          </div>
          <div className="relative">
            <button
              onClick={() => setMenuOpen(o => !o)}
              aria-haspopup="menu" aria-expanded={menuOpen}
              aria-label={profile.name || 'Profile'}
              className="w-9 h-9 rounded-2xl overflow-hidden flex items-center justify-center hover:scale-105 transition-transform"
              style={{ background: 'linear-gradient(135deg, #FF6B35, #F59E0B)' }}
            >
              <span className="text-white text-sm font-black">
                {profile.name ? profile.name[0].toUpperCase() : '?'}
              </span>
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                <div role="menu" className="absolute right-0 top-full mt-2 z-50 w-72 rounded-2xl bg-white shadow-xl border border-[#F0EDE8] p-4 space-y-3">
                  <div>
                    <p className="font-black text-gray-900">{profile.name || 'Guest'}</p>
                    <p className="text-xs text-gray-500">{[profile.age && `${profile.age}`, profile.state].filter(Boolean).join(' · ')}</p>
                  </div>
                  <RestartButton language={language} onRestart={() => { setMenuOpen(false); onRestart(); }} />
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  </nav>
  );
};
