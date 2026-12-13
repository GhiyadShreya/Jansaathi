import React, { createContext, useContext, useMemo, useState } from 'react';
import { Download, FileText, Loader2, Lock, Mic, Printer, Square, X } from 'lucide-react';
import { Language, UserProfile } from '../types';
import { API_BASE_URL } from '../config/api';
import { speak } from '../services/tts';
import { useVoiceInput } from '../hooks/useVoiceInput';
import { OFFLINE_TEXT, useOnline } from '../utils/online';
import {
  AGE_LIMITS, FieldKey, fillOfficialForm, FormCode, FormValues, KYC_DOCS, latinOnly, nomineeIsMinor, Problem, validate,
} from '../utils/officialForms';

type L = Record<Language, string>;
const t = (en: string, hi: string, pa: string, gu: string): L => ({ en, hi, pa, gu });

const SCHEME_NAMES: Record<FormCode, L> = {
  PMJJBY: t('PM Jeevan Jyoti Bima Yojana', 'प्रधानमंत्री जीवन ज्योति बीमा योजना', 'ਪ੍ਰਧਾਨ ਮੰਤਰੀ ਜੀਵਨ ਜਯੋਤੀ ਬੀਮਾ ਯੋਜਨਾ', 'પ્રધાનમંત્રી જીવન જ્યોતિ વીમા યોજના'),
  PMSBY: t('PM Suraksha Bima Yojana', 'प्रधानमंत्री सुरक्षा बीमा योजना', 'ਪ੍ਰਧਾਨ ਮੰਤਰੀ ਸੁਰੱਖਿਆ ਬੀਮਾ ਯੋਜਨਾ', 'પ્રધાનમંત્રી સુરક્ષા વીમા યોજના'),
};

const LABELS: Record<FieldKey, L> = {
  name: t('Your full name', 'आपका पूरा नाम', 'ਤੁਹਾਡਾ ਪੂਰਾ ਨਾਮ', 'તમારું પૂરું નામ'),
  father_husband: t("Father's / husband's name", 'पिता / पति का नाम', 'ਪਿਤਾ / ਪਤੀ ਦਾ ਨਾਮ', 'પિતા / પતિનું નામ'),
  dob: t('Date of birth (DD/MM/YYYY)', 'जन्म तिथि (DD/MM/YYYY)', 'ਜਨਮ ਮਿਤੀ (DD/MM/YYYY)', 'જન્મ તારીખ (DD/MM/YYYY)'),
  mobile: t('Mobile number', 'मोबाइल नंबर', 'ਮੋਬਾਈਲ ਨੰਬਰ', 'મોબાઇલ નંબર'),
  email: t('Email (optional)', 'ईमेल (वैकल्पिक)', 'ਈਮੇਲ (ਵਿਕਲਪਿਕ)', 'ઇમેઇલ (વૈકલ્પિક)'),
  address: t('House, street, locality', 'मकान, गली, मोहल्ला', 'ਮਕਾਨ, ਗਲੀ, ਮੁਹੱਲਾ', 'મકાન, શેરી, વિસ્તાર'),
  city: t('City / town / village', 'शहर / कस्बा / गाँव', 'ਸ਼ਹਿਰ / ਕਸਬਾ / ਪਿੰਡ', 'શહેર / નગર / ગામ'),
  district: t('District', 'जिला', 'ਜ਼ਿਲ੍ਹਾ', 'જિલ્લો'),
  state: t('State', 'राज्य', 'ਰਾਜ', 'રાજ્ય'),
  pin: t('PIN code', 'पिन कोड', 'ਪਿੰਨ ਕੋਡ', 'પિન કોડ'),
  account_no: t('Bank / post office account number', 'बैंक / डाकघर खाता संख्या', 'ਬੈਂਕ / ਡਾਕਘਰ ਖਾਤਾ ਨੰਬਰ', 'બેંક / પોસ્ટ ઓફિસ ખાતા નંબર'),
  ifsc: t('IFSC code of the branch', 'शाखा का IFSC कोड', 'ਸ਼ਾਖਾ ਦਾ IFSC ਕੋਡ', 'શાખાનો IFSC કોડ'),
  kyc_doc: t('ID proof you will attach', 'जो पहचान पत्र लगाएँगे', 'ਜੋ ਪਛਾਣ ਪੱਤਰ ਲਗਾਓਗੇ', 'જે ઓળખપત્ર જોડશો'),
  kyc_id: t('Number on that ID', 'उस पहचान पत्र का नंबर', 'ਉਸ ਪਛਾਣ ਪੱਤਰ ਦਾ ਨੰਬਰ', 'તે ઓળખપત્રનો નંબર'),
  pan: t('PAN (optional)', 'पैन (वैकल्पिक)', 'ਪੈਨ (ਵਿਕਲਪਿਕ)', 'પાન (વૈકલ્પિક)'),
  aadhaar: t('Aadhaar number (optional)', 'आधार संख्या (वैकल्पिक)', 'ਆਧਾਰ ਨੰਬਰ (ਵਿਕਲਪਿਕ)', 'આધાર નંબર (વૈકલ્પિક)'),
  disability: t('Any disability?', 'कोई दिव्यांगता?', 'ਕੋਈ ਅਪਾਹਜਤਾ?', 'કોઈ દિવ્યાંગતા?'),
  disability_details: t('Disability details', 'दिव्यांगता का विवरण', 'ਅਪਾਹਜਤਾ ਦਾ ਵੇਰਵਾ', 'દિવ્યાંગતાની વિગત'),
  nominee_name: t("Nominee's name", 'नामांकित व्यक्ति का नाम', 'ਨਾਮਜ਼ਦ ਵਿਅਕਤੀ ਦਾ ਨਾਮ', 'નોમિનીનું નામ'),
  nominee_address: t("Nominee's address", 'नामांकित व्यक्ति का पता', 'ਨਾਮਜ਼ਦ ਵਿਅਕਤੀ ਦਾ ਪਤਾ', 'નોમિનીનું સરનામું'),
  nominee_dob: t("Nominee's date of birth", 'नामांकित व्यक्ति की जन्म तिथि', 'ਨਾਮਜ਼ਦ ਵਿਅਕਤੀ ਦੀ ਜਨਮ ਮਿਤੀ', 'નોમિનીની જન્મ તારીખ'),
  nominee_relation: t('Relation to you', 'आपसे रिश्ता', 'ਤੁਹਾਡੇ ਨਾਲ ਰਿਸ਼ਤਾ', 'તમારી સાથે સંબંધ'),
  nominee_mobile: t("Nominee's mobile (optional)", 'नामांकित का मोबाइल (वैकल्पिक)', 'ਨਾਮਜ਼ਦ ਦਾ ਮੋਬਾਈਲ (ਵਿਕਲਪਿਕ)', 'નોમિનીનો મોબાઇલ (વૈકલ્પિક)'),
  nominee_email: t("Nominee's email (optional)", 'नामांकित का ईमेल (वैकल्पिक)', 'ਨਾਮਜ਼ਦ ਦਾ ਈਮੇਲ (ਵਿਕਲਪਿਕ)', 'નોમિનીનો ઇમેઇલ (વૈકલ્પિક)'),
  guardian_name: t("Guardian's name (nominee is a child)", 'अभिभावक का नाम (नामांकित बच्चा है)', 'ਸਰਪ੍ਰਸਤ ਦਾ ਨਾਮ (ਨਾਮਜ਼ਦ ਬੱਚਾ ਹੈ)', 'વાલીનું નામ (નોમિની બાળક છે)'),
  guardian_address: t("Guardian's address", 'अभिभावक का पता', 'ਸਰਪ੍ਰਸਤ ਦਾ ਪਤਾ', 'વાલીનું સરનામું'),
  guardian_relation: t("Guardian's relation to the nominee", 'नामांकित से अभिभावक का रिश्ता', 'ਨਾਮਜ਼ਦ ਨਾਲ ਸਰਪ੍ਰਸਤ ਦਾ ਰਿਸ਼ਤਾ', 'નોમિની સાથે વાલીનો સંબંધ'),
  guardian_mobile: t("Guardian's mobile (optional)", 'अभिभावक का मोबाइल (वैकल्पिक)', 'ਸਰਪ੍ਰਸਤ ਦਾ ਮੋਬਾਈਲ (ਵਿਕਲਪਿਕ)', 'વાલીનો મોબાઇલ (વૈકલ્પિક)'),
  guardian_email: t("Guardian's email (optional)", 'अभिभावक का ईमेल (वैकल्पिक)', 'ਸਰਪ੍ਰਸਤ ਦਾ ਈਮੇਲ (ਵਿਕਲਪਿਕ)', 'વાલીનો ઇમેઇલ (વૈકલ્પિક)'),
};

const PROBLEMS: Record<Problem, L> = {
  required: t('Please fill this in.', 'कृपया यह भरें।', 'ਕਿਰਪਾ ਕਰਕੇ ਇਹ ਭਰੋ।', 'કૃપા કરીને આ ભરો.'),
  english: t('Write this in English letters.', 'इसे अंग्रेज़ी अक्षरों में लिखें।', 'ਇਸ ਨੂੰ ਅੰਗਰੇਜ਼ੀ ਅੱਖਰਾਂ ਵਿੱਚ ਲਿਖੋ।', 'આ અંગ્રેજી અક્ષરોમાં લખો.'),
  aadhaar: t('This is not a valid Aadhaar number.', 'यह मान्य आधार संख्या नहीं है।', 'ਇਹ ਸਹੀ ਆਧਾਰ ਨੰਬਰ ਨਹੀਂ ਹੈ।', 'આ માન્ય આધાર નંબર નથી.'),
  pan: t('PAN looks like ABCDE1234F.', 'पैन ऐसा होता है: ABCDE1234F', 'ਪੈਨ ਇਸ ਤਰ੍ਹਾਂ ਹੁੰਦਾ ਹੈ: ABCDE1234F', 'પાન આવો હોય છે: ABCDE1234F'),
  ifsc: t('IFSC looks like SBIN0001234 (on your passbook or cheque).', 'IFSC ऐसा होता है: SBIN0001234 (पासबुक या चेक पर)', 'IFSC ਇਸ ਤਰ੍ਹਾਂ ਹੁੰਦਾ ਹੈ: SBIN0001234 (ਪਾਸਬੁੱਕ ਜਾਂ ਚੈੱਕ ’ਤੇ)', 'IFSC આવો હોય છે: SBIN0001234 (પાસબુક કે ચેક પર)'),
  pin: t('PIN code has 6 digits.', 'पिन कोड 6 अंकों का होता है।', 'ਪਿੰਨ ਕੋਡ 6 ਅੰਕਾਂ ਦਾ ਹੁੰਦਾ ਹੈ।', 'પિન કોડ 6 અંકનો હોય છે.'),
  mobile: t('Mobile number has 10 digits.', 'मोबाइल नंबर 10 अंकों का होता है।', 'ਮੋਬਾਈਲ ਨੰਬਰ 10 ਅੰਕਾਂ ਦਾ ਹੁੰਦਾ ਹੈ।', 'મોબાઇલ નંબર 10 અંકનો હોય છે.'),
  email: t('This email does not look right.', 'यह ईमेल सही नहीं लगता।', 'ਇਹ ਈਮੇਲ ਸਹੀ ਨਹੀਂ ਲੱਗਦਾ।', 'આ ઇમેઇલ સાચો લાગતો નથી.'),
  date: t('Write the date as DD/MM/YYYY.', 'तारीख DD/MM/YYYY में लिखें।', 'ਮਿਤੀ DD/MM/YYYY ਵਿੱਚ ਲਿਖੋ।', 'તારીખ DD/MM/YYYY માં લખો.'),
  account: t('Account number has 9 to 18 digits.', 'खाता संख्या 9 से 18 अंकों की होती है।', 'ਖਾਤਾ ਨੰਬਰ 9 ਤੋਂ 18 ਅੰਕਾਂ ਦਾ ਹੁੰਦਾ ਹੈ।', 'ખાતા નંબર 9 થી 18 અંકનો હોય છે.'),
  age: t('This scheme is for ages {min} to {max}.', 'यह योजना {min} से {max} वर्ष की आयु के लिए है।', 'ਇਹ ਯੋਜਨਾ {min} ਤੋਂ {max} ਸਾਲ ਦੀ ਉਮਰ ਲਈ ਹੈ।', 'આ યોજના {min} થી {max} વર્ષની ઉંમર માટે છે.'),
};

const TXT = {
  title: t('Fill the official form', 'सरकारी फ़ॉर्म भरें', 'ਸਰਕਾਰੀ ਫ਼ਾਰਮ ਭਰੋ', 'સરકારી ફોર્મ ભરો'),
  source: t('Official consent-cum-declaration form from jansuraksha.gov.in, filled in English as banks require.', 'jansuraksha.gov.in का आधिकारिक फ़ॉर्म, बैंक की ज़रूरत के अनुसार अंग्रेज़ी में भरा जाएगा।', 'jansuraksha.gov.in ਦਾ ਸਰਕਾਰੀ ਫ਼ਾਰਮ, ਬੈਂਕ ਦੀ ਲੋੜ ਅਨੁਸਾਰ ਅੰਗਰੇਜ਼ੀ ਵਿੱਚ ਭਰਿਆ ਜਾਵੇਗਾ।', 'jansuraksha.gov.in નું સત્તાવાર ફોર્મ, બેંકની જરૂરિયાત મુજબ અંગ્રેજીમાં ભરાશે.'),
  about: t('About you', 'आपके बारे में', 'ਤੁਹਾਡੇ ਬਾਰੇ', 'તમારા વિશે'),
  addressH: t('Address', 'पता', 'ਪਤਾ', 'સરનામું'),
  bank: t('Bank and ID', 'बैंक और पहचान', 'ਬੈਂਕ ਅਤੇ ਪਛਾਣ', 'બેંક અને ઓળખ'),
  nominee: t('Nominee', 'नामांकित व्यक्ति', 'ਨਾਮਜ਼ਦ ਵਿਅਕਤੀ', 'નોમિની'),
  sayIt: t('Say it', 'बोलकर भरें', 'ਬੋਲ ਕੇ ਭਰੋ', 'બોલીને ભરો'),
  stop: t('Stop', 'रोकें', 'ਰੋਕੋ', 'રોકો'),
  filling: t('Filling…', 'भर रही हूँ…', 'ਭਰ ਰਹੀ ਹਾਂ…', 'ભરી રહી છું…'),
  typed: t('Type these numbers yourself. For your safety they are never spoken or sent anywhere: the form is made on this phone.', 'ये नंबर खुद टाइप करें। आपकी सुरक्षा के लिए ये न बोले जाते हैं, न कहीं भेजे जाते हैं: फ़ॉर्म इसी फ़ोन पर बनता है।', 'ਇਹ ਨੰਬਰ ਖੁਦ ਟਾਈਪ ਕਰੋ। ਤੁਹਾਡੀ ਸੁਰੱਖਿਆ ਲਈ ਇਹ ਨਾ ਬੋਲੇ ਜਾਂਦੇ ਹਨ, ਨਾ ਕਿਤੇ ਭੇਜੇ ਜਾਂਦੇ ਹਨ: ਫ਼ਾਰਮ ਇਸੇ ਫ਼ੋਨ ’ਤੇ ਬਣਦਾ ਹੈ।', 'આ નંબર જાતે ટાઇપ કરો. તમારી સલામતી માટે તે ન બોલાય છે, ન ક્યાંય મોકલાય છે: ફોર્મ આ જ ફોન પર બને છે.'),
  sameAddress: t('Same as my address', 'मेरे पते जैसा', 'ਮੇਰੇ ਪਤੇ ਵਾਂਗ', 'મારા સરનામા જેવું'),
  yes: t('Yes', 'हाँ', 'ਹਾਂ', 'હા'), no: t('No', 'नहीं', 'ਨਹੀਂ', 'ના'),
  make: t('Make my filled form', 'मेरा भरा हुआ फ़ॉर्म बनाएँ', 'ਮੇਰਾ ਭਰਿਆ ਫ਼ਾਰਮ ਬਣਾਓ', 'મારું ભરેલું ફોર્મ બનાવો'),
  fix: t('Please fix the highlighted fields.', 'कृपया लाल निशान वाले खाने ठीक करें।', 'ਕਿਰਪਾ ਕਰਕੇ ਲਾਲ ਨਿਸ਼ਾਨ ਵਾਲੇ ਖਾਨੇ ਠੀਕ ਕਰੋ।', 'કૃપા કરીને લાલ નિશાનવાળા ખાના સુધારો.'),
  ready: t('Your form is ready', 'आपका फ़ॉर्म तैयार है', 'ਤੁਹਾਡਾ ਫ਼ਾਰਮ ਤਿਆਰ ਹੈ', 'તમારું ફોર્મ તૈયાર છે'),
  download: t('Download PDF', 'PDF डाउनलोड करें', 'PDF ਡਾਊਨਲੋਡ ਕਰੋ', 'PDF ડાઉનલોડ કરો'),
  print: t('Print', 'प्रिंट करें', 'ਪ੍ਰਿੰਟ ਕਰੋ', 'પ્રિન્ટ કરો'),
  edit: t('Change something', 'कुछ बदलें', 'ਕੁਝ ਬਦਲੋ', 'કંઈક બદલો'),
  next: t('Print it, sign on page 2, attach a copy of your {kyc}, and hand it in at your bank or post office branch, or at a CSC centre. The premium is taken from your account.',
    'इसे प्रिंट करें, पेज 2 पर हस्ताक्षर करें, अपने {kyc} की कॉपी लगाएँ और अपनी बैंक या डाकघर शाखा या CSC केंद्र पर जमा करें। प्रीमियम आपके खाते से कटेगा।',
    'ਇਸ ਨੂੰ ਪ੍ਰਿੰਟ ਕਰੋ, ਪੰਨਾ 2 ’ਤੇ ਦਸਤਖ਼ਤ ਕਰੋ, ਆਪਣੇ {kyc} ਦੀ ਕਾਪੀ ਲਗਾਓ ਅਤੇ ਆਪਣੀ ਬੈਂਕ ਜਾਂ ਡਾਕਘਰ ਸ਼ਾਖਾ ਜਾਂ CSC ਕੇਂਦਰ ’ਤੇ ਜਮ੍ਹਾਂ ਕਰੋ। ਪ੍ਰੀਮੀਅਮ ਤੁਹਾਡੇ ਖਾਤੇ ਵਿੱਚੋਂ ਕੱਟਿਆ ਜਾਵੇਗਾ।',
    'તેને પ્રિન્ટ કરો, પાના 2 પર સહી કરો, તમારા {kyc} ની નકલ જોડો અને તમારી બેંક કે પોસ્ટ ઓફિસ શાખા અથવા CSC કેન્દ્રમાં જમા કરો. પ્રીમિયમ તમારા ખાતામાંથી કપાશે.'),
  failed: t('Could not make the form. Please try again.', 'फ़ॉर्म नहीं बन सका। कृपया दोबारा कोशिश करें।', 'ਫ਼ਾਰਮ ਨਹੀਂ ਬਣ ਸਕਿਆ। ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।', 'ફોર્મ બની શક્યું નહીં. કૃપા કરીને ફરી પ્રયાસ કરો.'),
};

const ASK: Record<'about' | 'address' | 'nominee', L> = {
  about: t("Tell me your full name, and your father's or husband's name.", 'अपना पूरा नाम और अपने पिता या पति का नाम बताइए।', 'ਆਪਣਾ ਪੂਰਾ ਨਾਮ ਅਤੇ ਆਪਣੇ ਪਿਤਾ ਜਾਂ ਪਤੀ ਦਾ ਨਾਮ ਦੱਸੋ।', 'તમારું પૂરું નામ અને તમારા પિતા કે પતિનું નામ કહો.'),
  address: t('Tell me your house address, your village or city, district and state.', 'अपना मकान का पता, गाँव या शहर, जिला और राज्य बताइए।', 'ਆਪਣਾ ਮਕਾਨ ਦਾ ਪਤਾ, ਪਿੰਡ ਜਾਂ ਸ਼ਹਿਰ, ਜ਼ਿਲ੍ਹਾ ਅਤੇ ਰਾਜ ਦੱਸੋ।', 'તમારું ઘરનું સરનામું, ગામ કે શહેર, જિલ્લો અને રાજ્ય કહો.'),
  nominee: t('Who should get the money if something happens to you? Tell me their name, where they live, and how they are related to you.', 'आपके साथ कुछ हो जाए तो पैसा किसे मिले? उनका नाम, पता और आपसे रिश्ता बताइए।', 'ਤੁਹਾਡੇ ਨਾਲ ਕੁਝ ਹੋ ਜਾਵੇ ਤਾਂ ਪੈਸਾ ਕਿਸ ਨੂੰ ਮਿਲੇ? ਉਹਨਾਂ ਦਾ ਨਾਮ, ਪਤਾ ਅਤੇ ਤੁਹਾਡੇ ਨਾਲ ਰਿਸ਼ਤਾ ਦੱਸੋ।', 'તમને કંઈ થાય તો પૈસા કોને મળે? તેમનું નામ, સરનામું અને તમારી સાથેનો સંબંધ કહો.'),
};

const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));

const FormFillContext = createContext<(code: FormCode) => void>(() => {});
export const useFormFill = () => useContext(FormFillContext);

export const FormFillProvider: React.FC<{ language: Language; profile: UserProfile; children: React.ReactNode }> = ({ language, profile, children }) => {
  const [code, setCode] = useState<FormCode | null>(null);
  return (
    <FormFillContext.Provider value={setCode}>
      {children}
      {code && <FormFillModal code={code} language={language} profile={profile} onClose={() => setCode(null)} />}
    </FormFillContext.Provider>
  );
};

function initialValues(profile: UserProfile): FormValues {
  const extra = profile as UserProfile & Record<string, string>;
  const latin = (v?: string) => (v && latinOnly(v) ? v : '');
  return {
    name: latin(profile.name), state: latin(profile.state), mobile: latin(profile.phone),
    disability: extra.isDisability === 'Yes' ? 'Yes' : 'No', kyc_doc: 'Aadhaar card',
  };
}

const FormFillModal: React.FC<{ code: FormCode; language: Language; profile: UserProfile; onClose: () => void }> = ({ code, language: lang, profile, onClose }) => {
  const [values, setValues] = useState<FormValues>(() => initialValues(profile));
  const [showProblems, setShowProblems] = useState(false);
  const [busy, setBusy] = useState(false);
  const [voiceSection, setVoiceSection] = useState<keyof typeof ASK | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  const voice = useVoiceInput(lang);
  const online = useOnline();

  const problems = useMemo(() => validate(code, values), [code, values]);
  const minor = nomineeIsMinor(values);
  const set = (k: FieldKey, v: string) => setValues(prev => ({ ...prev, [k]: v }));

  const problemText = (k: FieldKey) => {
    const p = problems[k];
    if (!p || !showProblems) return null;
    const [min, max] = AGE_LIMITS[code];
    return fill(PROBLEMS[p][lang], { min, max });
  };

  const sayFor = (section: keyof typeof ASK) => {
    if (voice.listening) { voice.stop(); return; }
    setVoiceSection(section);
    speak(ASK[section][lang], lang, () => voice.start(async text => {
      setBusy(true);
      try {
        const res = await fetch(`${API_BASE_URL}/forms/extract`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ section, text }),
        });
        if (res.ok) {
          const { updates } = (await res.json()) as { updates: FormValues };
          setValues(prev => ({ ...prev, ...updates }));
        }
      } finally { setBusy(false); setVoiceSection(null); }
    }, { silenceMs: 3500, question: ASK[section][lang] })); // each section asks for several things: allow pauses between them
  };

  const make = async () => {
    setShowProblems(true);
    if (Object.keys(problems).length) { speak(TXT.fix[lang], lang); return; }
    setBusy(true); setError('');
    try {
      const bytes = await fillOfficialForm(code, values);
      setPdfUrl(URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })));
      speak(fill(TXT.next[lang], { kyc: values.kyc_doc ?? '' }), lang);
    } catch (e) {
      console.error('[Form] fill failed', e);
      setError(TXT.failed[lang]);
    } finally { setBusy(false); }
  };

  const print = () => {
    if (!pdfUrl) return;
    const frame = document.createElement('iframe');
    frame.style.display = 'none';
    frame.src = pdfUrl;
    frame.onload = () => frame.contentWindow?.print();
    document.body.appendChild(frame);
  };

  const input = (k: FieldKey, opts: { placeholder?: string; numeric?: boolean; upper?: boolean } = {}) => (
    <div>
      <label htmlFor={`form-${k}`} className="text-xs font-bold text-gray-600">{LABELS[k][lang]}</label>
      <input id={`form-${k}`} value={values[k] ?? ''} placeholder={opts.placeholder} inputMode={opts.numeric ? 'numeric' : undefined}
        aria-invalid={Boolean(problemText(k))} aria-describedby={problemText(k) ? `form-${k}-problem` : undefined}
        onChange={e => set(k, opts.upper ? e.target.value.toUpperCase() : e.target.value)}
        className={`mt-1 w-full px-3 py-2 rounded-xl border-2 text-sm bg-white outline-none focus:border-green-500 ${problemText(k) ? 'border-red-300' : 'border-gray-200'}`} />
      {problemText(k) && <span id={`form-${k}-problem`} className="text-xs font-semibold text-red-600">{problemText(k)}</span>}
    </div>
  );

  const section = (title: string, children: React.ReactNode, voiceKey?: keyof typeof ASK) => (
    <section className="rounded-2xl border border-[#F0EDE8] bg-[#FBF8F4] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-black text-gray-800">{title}</h3>
        {voiceKey && (
          <button onClick={() => sayFor(voiceKey)} disabled={!online || (busy && voiceSection !== voiceKey)}
            title={online ? undefined : OFFLINE_TEXT.needsInternet[lang]}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold text-white disabled:opacity-50"
            style={{ background: voice.listening && voiceSection === voiceKey ? '#DC2626' : 'linear-gradient(135deg, #FF6B35, #F59E0B)' }}>
            {busy && voiceSection === voiceKey ? <><Loader2 size={13} className="animate-spin" /> {TXT.filling[lang]}</>
              : voice.listening && voiceSection === voiceKey ? <><Square size={12} /> {TXT.stop[lang]}</>
              : <><Mic size={13} /> {TXT.sayIt[lang]}</>}
          </button>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{children}</div>
    </section>
  );

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-6">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-3xl max-h-full overflow-y-auto rounded-3xl bg-white shadow-2xl p-5 sm:p-7 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-black text-gray-900 flex items-center gap-2"><FileText size={22} className="text-green-600" /> {TXT.title[lang]}</h2>
            <p className="font-bold text-gray-700">{SCHEME_NAMES[code][lang]} ({code})</p>
            <p className="text-xs text-gray-500 mt-1">{TXT.source[lang]}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl hover:bg-gray-100"><X size={20} /></button>
        </div>

        {pdfUrl ? (
          <div className="space-y-4">
            <div className="rounded-2xl p-5 bg-green-50 border-2 border-green-300 space-y-2">
              <p className="text-lg font-black text-green-900">✅ {TXT.ready[lang]}</p>
              <p className="text-sm text-green-900">{fill(TXT.next[lang], { kyc: values.kyc_doc ?? '' })}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <a href={pdfUrl} download={`${code}-application-form.pdf`}
                className="flex items-center gap-2 px-5 py-3 rounded-2xl font-black text-white" style={{ background: 'linear-gradient(135deg, #059669, #10B981)' }}>
                <Download size={18} /> {TXT.download[lang]}
              </a>
              <button onClick={print} className="flex items-center gap-2 px-5 py-3 rounded-2xl font-black text-green-800 bg-green-100">
                <Printer size={18} /> {TXT.print[lang]}
              </button>
              <button onClick={() => setPdfUrl(null)} className="px-5 py-3 rounded-2xl font-bold text-gray-600 bg-gray-100">{TXT.edit[lang]}</button>
            </div>
            <iframe title={code} src={pdfUrl} className="hidden sm:block w-full h-[60vh] rounded-2xl border border-gray-200" />
          </div>
        ) : (
          <>
            {section(TXT.about[lang], <>
              {input('name')}{input('father_husband')}
              {input('dob', { placeholder: 'DD/MM/YYYY' })}{input('mobile', { numeric: true })}
              {input('email')}
              {code === 'PMSBY' && (
                <label className="block">
                  <span className="text-xs font-bold text-gray-600">{LABELS.disability[lang]}</span>
                  <div className="mt-1 flex gap-2">
                    {(['Yes', 'No'] as const).map(o => (
                      <button key={o} onClick={() => set('disability', o)}
                        className={`flex-1 py-2 rounded-xl border-2 text-sm font-bold ${values.disability === o ? 'border-green-500 bg-green-50 text-green-700' : 'border-gray-200 bg-white text-gray-500'}`}>
                        {o === 'Yes' ? TXT.yes[lang] : TXT.no[lang]}
                      </button>
                    ))}
                  </div>
                </label>
              )}
              {code === 'PMSBY' && values.disability === 'Yes' && input('disability_details')}
            </>, 'about')}

            {section(TXT.addressH[lang], <>
              {input('address')}{input('city')}{input('district')}{input('state')}{input('pin', { numeric: true })}
            </>, 'address')}

            {section(TXT.bank[lang], <>
              <p className="sm:col-span-2 flex items-start gap-2 text-xs text-gray-600"><Lock size={14} className="shrink-0 mt-0.5" /> {TXT.typed[lang]}</p>
              {input('account_no', { numeric: true })}{input('ifsc', { upper: true, placeholder: 'SBIN0001234' })}
              <label className="block">
                <span className="text-xs font-bold text-gray-600">{LABELS.kyc_doc[lang]}</span>
                <select value={values.kyc_doc} onChange={e => set('kyc_doc', e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-xl border-2 border-gray-200 text-sm bg-white">
                  {KYC_DOCS.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              </label>
              {input('kyc_id', { upper: true })}
              {input('aadhaar', { numeric: true })}{input('pan', { upper: true, placeholder: 'ABCDE1234F' })}
            </>)}

            {section(TXT.nominee[lang], <>
              {input('nominee_name')}{input('nominee_relation')}
              <div>
                {input('nominee_address')}
                <button onClick={() => set('nominee_address', 'Same as account holder')} className="mt-1 text-xs font-bold text-green-700">↺ {TXT.sameAddress[lang]}</button>
              </div>
              {input('nominee_dob', { placeholder: 'DD/MM/YYYY' })}
              {input('nominee_mobile', { numeric: true })}{input('nominee_email')}
              {minor && <>{input('guardian_name')}{input('guardian_relation')}{input('guardian_address')}{input('guardian_mobile', { numeric: true })}</>}
            </>, 'nominee')}

            {showProblems && Object.keys(problems).length > 0 && <p className="text-sm font-bold text-red-600">{TXT.fix[lang]}</p>}
            {error && <p className="text-sm font-bold text-red-600">{error}</p>}
            <button onClick={make} disabled={busy}
              className="w-full py-4 rounded-2xl font-black text-white text-lg flex items-center justify-center gap-2 disabled:opacity-60"
              style={{ background: 'linear-gradient(135deg, #059669, #10B981)' }}>
              {busy && !voiceSection ? <Loader2 className="animate-spin" size={20} /> : <FileText size={20} />} {TXT.make[lang]}
            </button>
          </>
        )}
      </div>
    </div>
  );
};
