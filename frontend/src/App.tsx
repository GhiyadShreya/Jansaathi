import React, { useEffect, useState } from 'react';
import { AnimatePresence } from 'motion/react';

import { GenieIntro } from './components/GenieIntro';
import { LanguageSelect } from './components/LanguageSelect';
import { QuestionnaireModal } from './components/QuestionnaireModal';
import { Navbar } from './components/layout/Navbar';
import { Sidebar } from './components/layout/Sidebar';
import { BottomNav } from './components/layout/BottomNav';
import { DashboardTab } from './components/tabs/DashboardTab';
import { ChatTab } from './components/tabs/ChatTab';
import { ProfileTab } from './components/tabs/ProfileTab';
import { VerifyTab } from './components/tabs/VerifyTab';
import { NotificationPanel } from './components/NotificationPanel';

import { useAppState } from './hooks/useAppState';
import { useChat } from './hooks/useChat';
import { createEmptyProfile } from './services/storage';
import { GuideContext, markGuided, useGuideState, wasGuided } from './hooks/useGuide';
import { chatGuide, homeGuide, profileGuide, verifyGuide } from './utils/guideScripts';
import { loadReference } from './services/reference';
import { computeInsights } from './utils/insights';
import { rupees } from './components/InsightsPanel';
import { FormFillProvider } from './components/FormFillModal';
import { OFFLINE_TEXT, useOnline } from './utils/online';

export default function App() {
  const app = useAppState();
  const chat = useChat(app.profile, app.language);

  const [showQuestionnaire, setShowQuestionnaire] = useState(false);

  useEffect(() => {
    if (app.appStep === 'genie') {
      app.setAppStep('language');
    }
  }, [app.appStep, app]);

  useEffect(() => {
    chat.clearHistory();
  }, [app.language]);

  const guide = useGuideState(app.language, chat.isSpeaking);
  const online = useOnline();

  // First visit to each tab after the questionnaire: the avatar explains what to do there.
  useEffect(() => {
    if (!app.guideReady || app.appStep !== 'dashboard' || app.isLoadingSchemes) return;
    const tab = app.activeTab;
    if (wasGuided(tab)) return;
    markGuided(tab);
    if (tab === 'dashboard') {
      loadReference().then(reference => {
        const { yearly } = computeInsights(reference, app.profile);
        guide.run(homeGuide(app.schemes, app.profile, app.language, yearly ? rupees(yearly, app.language) : undefined));
      });
      return;
    }
    guide.run(
      tab === 'profile' ? profileGuide(app.schemes, app.language)
        : tab === 'chat' ? chatGuide(app.language)
        : verifyGuide(app.schemes, app.language),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.guideReady, app.appStep, app.activeTab, app.isLoadingSchemes]);

  if (app.appStep === 'genie') return null;
  if (app.appStep === 'language') return <LanguageSelect onSelect={(lang) => {
    if (app.hasSavedProfile()) {
      app.resumeSession(lang);
      return;
    }
    app.startFreshSession(lang);
    setShowQuestionnaire(true);
  }} />;

  return (
    <GuideContext.Provider value={guide}>
    <FormFillProvider language={app.language} profile={app.profile}>
    <div className="min-h-screen" style={{ background: '#FBF8F4', fontFamily: "'Inter', 'Noto Sans Devanagari', 'Noto Sans Gujarati', 'Noto Sans Gurmukhi', system-ui, sans-serif" }}>

      <AnimatePresence>
        {showQuestionnaire && (
          <QuestionnaireModal
            language={app.language}
            onComplete={(data) => {
              const next = { ...createEmptyProfile(), ...data };
              app.setProfile(next);
              setShowQuestionnaire(false);
              app.handleSaveProfile({ useWelcomeGreeting: true, profile: next });
            }}
            onClose={() => setShowQuestionnaire(false)}
          />
        )}
      </AnimatePresence>

      <Navbar
        language={app.language}
        setLanguage={app.setLanguage}
        profile={app.profile}
        unreadCount={app.unreadCount}
        showNotifications={app.showNotifications}
        setShowNotifications={app.setShowNotifications}
        setAppStep={app.setAppStep}
        onRestart={app.handleRestartIntro}
        renderNotificationPanel={
          <AnimatePresence>
            {app.showNotifications && (
              <NotificationPanel
                notifications={app.notifications}
                onClose={() => app.setShowNotifications(false)}
                onMarkRead={app.handleMarkRead}
                language={app.language}
              />
            )}
          </AnimatePresence>
        }
      />

      {app.showNotifications && (
        <div className="fixed inset-0 z-30" onClick={() => app.setShowNotifications(false)} />
      )}

      {!online && (
        <div role="status" className="bg-amber-100 border-b border-amber-300 text-amber-900 text-sm font-semibold px-4 py-2.5 text-center">
          📴 {OFFLINE_TEXT.banner[app.language]}
        </div>
      )}

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        <div className="flex gap-6">

          <Sidebar
            language={app.language}
            profile={app.profile}
            isSpeaking={chat.isSpeaking}
            isThinking={chat.isThinking}
            isRecording={chat.isRecording}
            notifications={app.notifications}
            unreadCount={app.unreadCount}
            setActiveTab={app.setActiveTab}
            setShowNotifications={app.setShowNotifications}
            handleMarkRead={app.handleMarkRead}
            onRestartIntro={() => { app.handleRestartIntro(); }}
          />

          <main className="flex-1 min-w-0">
            <BottomNav
              tabConfig={app.tabConfig}
              activeTab={app.activeTab}
              setActiveTab={app.setActiveTab}
              language={app.language}
              variant="top"
            />

            <AnimatePresence mode="wait">
              {app.activeTab === 'dashboard' && (
                <DashboardTab
                  key="dashboard"
                  language={app.language}
                  profile={app.profile}
                  schemes={app.schemes}
                  isLoadingSchemes={app.isLoadingSchemes}
                  unreadCount={app.unreadCount}
                  chat={chat}
                  setActiveTab={app.setActiveTab}
                  setProfile={app.setProfile}
                />
              )}

              {app.activeTab === 'profile' && (
                <ProfileTab
                  key="profile"
                  language={app.language}
                  profile={app.profile}
                  setProfile={app.setProfile}
                  onSave={app.handleSaveProfile}
                  isSaving={app.isLoadingSchemes}
                  onRestart={app.handleRestartIntro}
                />
              )}

              {app.activeTab === 'chat' && (
                <ChatTab
                  key="chat"
                  language={app.language}
                  profile={app.profile}
                  chat={chat}
                />
              )}

              {app.activeTab === 'verify' && (
                <VerifyTab
                  key="verify"
                  language={app.language}
                  profile={app.profile}
                  schemes={app.schemes}
                  setProfile={app.setProfile}
                  setActiveTab={app.setActiveTab}
                  isThinking={chat.isThinking}
                />
              )}
            </AnimatePresence>
          </main>
        </div>
      </div>

      <BottomNav
        tabConfig={app.tabConfig}
        activeTab={app.activeTab}
        setActiveTab={app.setActiveTab}
        language={app.language}
        variant="mobile"
      />

      <div className="lg:hidden h-24" />
    </div>
    </FormFillProvider>
    </GuideContext.Provider>
  );
}
