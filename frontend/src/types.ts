export interface UserProfile {
  name: string;
  age: string;
  occupation: string;
  state: string;
  income: string;
  category: string;
  documents: string[];
  gender?: string;
  phone?: string;
  /** Document types that passed the check in the Verify tab. */
  verified_docs?: string[];
  /** Scheme codes the user already receives (left out of the money totals). */
  claimed?: string[];
}

export interface Scheme {
  id: string;
  title: string;
  description: string;
  eligibility: string;
  benefits: string;
  category: string;
  required_documents: string[];
  code?: string | null;
  doc_types?: string[];
  /** Official page (verified schemes) or its myScheme page. */
  url?: string;
  /** true: one of our hand-checked schemes; false: from a copy of myScheme, to be confirmed. */
  verified?: boolean;
  /** eligible: every checkable condition is met; maybe: some conditions to confirm. */
  status?: 'eligible' | 'maybe';
  reasons?: string[];
  to_confirm?: string[];
  level?: string;
  states?: string[];
}

export interface Notification {
  id: string;
  title: string;
  body: string;
  type: 'scheme' | 'reminder' | 'alert';
  timestamp: string;
  read: boolean;
}

export type Language = 'en' | 'hi' | 'pa' | 'gu';

export type AppStep = 'genie' | 'language' | 'auth' | 'action' | 'dashboard';

export const LANGUAGES: Record<Language, { name: string; native: string; ttsLang: string; greeting: string; tagline: string }> = {
  en: { name: 'English', native: 'English', ttsLang: 'en-IN', greeting: 'Hello! How can I help you today?', tagline: 'Your Government Companion' },
  hi: { name: 'Hindi', native: 'हिंदी', ttsLang: 'hi-IN', greeting: 'नमस्ते! मैं आपकी कैसे मदद कर सकती हूँ?', tagline: 'आपका सरकारी साथी' },
  pa: { name: 'Punjabi', native: 'ਪੰਜਾਬੀ', ttsLang: 'pa-IN', greeting: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ! ਮੈਂ ਤੁਹਾਡੀ ਕਿਵੇਂ ਮਦਦ ਕਰ ਸਕਦੀ ਹਾਂ?', tagline: 'ਤੁਹਾਡਾ ਸਰਕਾਰੀ ਸਾਥੀ' },
  gu: { name: 'Gujarati', native: 'ગુજરાતી', ttsLang: 'gu-IN', greeting: 'નમસ્તે! હું આજે તમારી કેવી રીતે મદદ કરી શકું?', tagline: 'તમારો સરકારી સાથી' },
};

export const STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh",
  "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka",
  "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram",
  "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu",
  "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
  "Delhi", "Jammu and Kashmir", "Chandigarh", "Puducherry"
];


export const DEMO_NOTIFICATIONS: Notification[] = [
  {
    id: "n1",
    title: "PM-Kisan Installment Released!",
    body: "The 16th installment of PM-Kisan has been released. Check your bank account.",
    type: "scheme",
    timestamp: "2 hours ago",
    read: false
  },
  {
    id: "n2",
    title: "New Scholarship for Students",
    body: "Post-Matric scholarship applications open for 2024-25. Apply before March 31.",
    type: "reminder",
    timestamp: "1 day ago",
    read: false
  },
  {
    id: "n3",
    title: "Ayushman Card Drive",
    body: "Free Ayushman Bharat card registration camp in your area this weekend.",
    type: "alert",
    timestamp: "2 days ago",
    read: true
  },
  {
    id: "n4",
    title: "Ration Card Update Reminder",
    body: "Update your ration card details before end of month to avoid disruption.",
    type: "reminder",
    timestamp: "3 days ago",
    read: true
  }
];
