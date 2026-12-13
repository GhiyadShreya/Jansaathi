import { useEffect, useState } from 'react';
import { API_BASE_URL } from '../config/api';
import type { DocType } from './api';

export interface SchemeRule {
  min_age: number | null;
  max_age: number | null;
  female_only: boolean;
  no_govt_employee: boolean;
  guardian_ok: boolean;
  occupations: string[];
  max_monthly_income: number | null;
  open_from_age: number | null;
  checkable: boolean;
}

export interface Benefit {
  kind: 'yearly' | 'one_time' | 'cover' | 'pension';
  amount: number;
  max_amount?: number;
  premium?: number;
}

export interface ReferenceScheme {
  code: string;
  name: string;
  hindi_name: string;
  facts: string;
  url: string;
  doc_types: DocType[];
  rule: SchemeRule;
  benefit: Benefit | null;
}

const CACHE_KEY = 'jansaathi:reference';
let memory: ReferenceScheme[] | null = null;
let pending: Promise<ReferenceScheme[]> | null = null;

function cached(): ReferenceScheme[] | null {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch { return null; }
}

/** Verified scheme facts and rules: fetched once, kept in localStorage so they work offline. */
export function loadReference(): Promise<ReferenceScheme[]> {
  if (memory) return Promise.resolve(memory);
  pending ??= fetch(`${API_BASE_URL}/schemes/reference`)
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((d: { schemes: ReferenceScheme[] }) => {
      memory = d.schemes;
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(memory)); } catch { /* storage full or blocked */ }
      return memory;
    })
    .catch(() => (memory = cached() ?? []))
    .finally(() => { pending = null; });
  return pending;
}

export function useReference(): ReferenceScheme[] {
  const [schemes, setSchemes] = useState<ReferenceScheme[]>(() => memory ?? cached() ?? []);
  useEffect(() => { loadReference().then(s => { if (s.length) setSchemes(s); }); }, []);
  return schemes;
}
