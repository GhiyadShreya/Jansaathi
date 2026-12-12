import type { DocType } from '../services/api';
import type { ReferenceScheme, SchemeRule } from '../services/reference';
import type { UserProfile } from '../types';

const OCCUPATION_PATTERNS: Record<string, RegExp> = {
  farmer: /farm|kisan|agri|cultivat|किसान|खेती|कृषक|ਕਿਸਾਨ|ਖੇਤੀ|ખેડૂત|ખેતી/i,
  worker: /labou?r|worker|daily|wage|mazdoor|construction|domestic|unorgani[sz]ed|मज़दूर|मजदूर|श्रमिक|ਮਜ਼ਦੂਰ|ਕਾਮਾ|મજૂર|શ્રમિક/i,
  vendor: /vendor|hawker|thela|rehri|रेहड़ी|ठेला|फेरीवाला|ਰੇਹੜੀ|ਫੇਰੀ|ફેરિયો|લારી/i,
  artisan: /artisan|carpenter|potter|weaver|tailor|blacksmith|cobbler|goldsmith|barber|कारीगर|बढ़ई|कुम्हार|बुनकर|दर्जी|लोहार|ਕਾਰੀਗਰ|ਦਰਜ਼ੀ|ਤਰਖਾਣ|કારીગર|દરજી|સુથાર/i,
  business: /self[- ]?employed|entrepreneur|business|shop|trader|दुकान|व्यवसाय|व्यापार|ਦੁਕਾਨ|ਕਾਰੋਬਾਰ|દુકાન|વ્યવસાય|ધંધો/i,
};

export function occupationGroups(occupation: string): Set<string> {
  return new Set(Object.entries(OCCUPATION_PATTERNS).filter(([, re]) => re.test(occupation || '')).map(([g]) => g));
}

interface Facts {
  age: number | null;
  female: boolean | null;
  govtEmployee: boolean;
  groups: Set<string>;
  ownYearlyIncome: number | null;
}

const num = (v: unknown) => {
  const n = parseInt(String(v ?? '').replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) ? n : null;
};

function facts(p: UserProfile): Facts {
  const extra = p as UserProfile & Record<string, unknown>;
  const gender = String(p.gender ?? '').toLowerCase();
  return {
    age: num(p.age),
    female: gender ? ['female', 'f', 'woman'].includes(gender) : null,
    govtEmployee: String(extra.isGovtEmployee ?? extra.govt_employee ?? '').toLowerCase() === 'yes',
    groups: occupationGroups(p.occupation),
    ownYearlyIncome: num(p.income),
  };
}

type Gap = 'age_low' | 'age_high' | 'age_unknown' | 'gender' | 'govt' | 'occupation' | 'income';

function gaps(rule: SchemeRule, f: Facts): Gap[] {
  const out: Gap[] = [];
  if (rule.min_age !== null || rule.max_age !== null) {
    if (f.age === null) out.push('age_unknown');
    else {
      if (rule.min_age !== null && f.age < rule.min_age && !rule.guardian_ok) out.push('age_low');
      if (rule.max_age !== null && f.age > rule.max_age) out.push('age_high');
    }
  }
  if (rule.female_only && f.female !== true) out.push('gender');
  if (rule.no_govt_employee && f.govtEmployee) out.push('govt');
  if (rule.occupations.length && !rule.occupations.some(o => f.groups.has(o))) out.push('occupation');
  if (rule.max_monthly_income !== null && f.ownYearlyIncome !== null && f.ownYearlyIncome > rule.max_monthly_income * 12) out.push('income');
  return out;
}

export type WhatIf =
  | { kind: 'closing'; schemes: ReferenceScheme[]; maxAge: number }
  | { kind: 'documents'; schemes: ReferenceScheme[]; docs: DocType[] }
  | { kind: 'age_soon'; schemes: ReferenceScheme[]; atAge: number };

export interface Insights {
  eligible: ReferenceScheme[];
  unclaimed: ReferenceScheme[];
  yearly: number;
  oneTime: number;
  covers: ReferenceScheme[];
  pensions: ReferenceScheme[];
  whatIfs: WhatIf[];
}

/**
 * Schemes the profile clearly qualifies for (rules the app can check), the money in the ones
 * not yet claimed (verified amounts only), and the smallest change that gets the user into
 * the ones they nearly qualify for.
 */
export function computeInsights(reference: ReferenceScheme[], profile: UserProfile): Insights {
  const f = facts(profile);
  const verified = new Set(profile.verified_docs ?? []);
  const claimed = new Set(profile.claimed ?? []);
  const eligible: ReferenceScheme[] = [];
  const byDocs = new Map<string, { docs: DocType[]; schemes: ReferenceScheme[] }>();
  const closing = new Map<number, ReferenceScheme[]>();
  const soon = new Map<number, ReferenceScheme[]>();
  const add = <K>(m: Map<K, ReferenceScheme[]>, k: K, s: ReferenceScheme) => m.set(k, [...(m.get(k) ?? []), s]);

  for (const s of reference) {
    const g = gaps(s.rule, f);
    const openByAge = s.rule.open_from_age !== null && f.age !== null && f.age >= s.rule.open_from_age;
    if (openByAge || (s.rule.checkable && g.length === 0)) {
      eligible.push(s);
      if (claimed.has(s.code)) continue;
      if (s.rule.max_age !== null && f.age !== null && f.age >= s.rule.max_age - 1) {
        add(closing, s.rule.max_age, s);
      }
      const missing = s.doc_types.filter(d => !verified.has(d));
      if (missing.length) {
        const key = [...missing].sort().join('+');
        if (!byDocs.has(key)) byDocs.set(key, { docs: missing, schemes: [] });
        byDocs.get(key)!.schemes.push(s);
      }
    } else if (s.rule.checkable && g.length === 1 && g[0] === 'age_low' && f.age !== null
      && s.rule.min_age !== null && s.rule.min_age - f.age <= 1) {
      add(soon, s.rule.min_age, s);
    }
  }

  const whatIfs: WhatIf[] = [
    ...[...closing].map(([maxAge, schemes]) => ({ kind: 'closing' as const, schemes, maxAge })),
    ...[...byDocs.values()].map(g => ({ kind: 'documents' as const, ...g })),
    ...[...soon].map(([atAge, schemes]) => ({ kind: 'age_soon' as const, schemes, atAge })),
  ];

  const unclaimed = eligible.filter(s => !claimed.has(s.code));
  const sum = (kind: string) => unclaimed.filter(s => s.benefit?.kind === kind).reduce((t, s) => t + (s.benefit?.amount ?? 0), 0);
  const yearlyOf = (s: ReferenceScheme) => (s.benefit?.kind === 'yearly' ? s.benefit.amount : 0);
  const value = (w: WhatIf) => w.schemes.reduce((t, s) => t + yearlyOf(s), 0);
  const order = { closing: 0, documents: 1, age_soon: 2 };
  // Deadlines first, then whatever unlocks the most money, then the fewest documents to fetch.
  whatIfs.sort((a, b) => order[a.kind] - order[b.kind]
    || value(b) - value(a)
    || (a.kind === 'documents' && b.kind === 'documents' ? a.docs.length - b.docs.length : 0));

  return {
    eligible,
    unclaimed,
    yearly: sum('yearly'),
    oneTime: sum('one_time'),
    covers: unclaimed.filter(s => s.benefit?.kind === 'cover'),
    pensions: unclaimed.filter(s => s.benefit?.kind === 'pension'),
    whatIfs,
  };
}
