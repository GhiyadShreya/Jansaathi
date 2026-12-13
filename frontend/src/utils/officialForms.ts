import { PDFDocument, PDFFont, StandardFonts, rgb } from 'pdf-lib';

export const FILLABLE_FORMS = ['PMJJBY', 'PMSBY'] as const;
export type FormCode = (typeof FILLABLE_FORMS)[number];
export const isFillable = (code?: string | null): code is FormCode => FILLABLE_FORMS.includes(code as FormCode);

export type FieldKey =
  | 'name' | 'father_husband' | 'dob' | 'mobile' | 'email'
  | 'address' | 'city' | 'district' | 'state' | 'pin'
  | 'account_no' | 'ifsc' | 'kyc_doc' | 'kyc_id' | 'pan' | 'aadhaar'
  | 'disability' | 'disability_details'
  | 'nominee_name' | 'nominee_address' | 'nominee_dob' | 'nominee_relation' | 'nominee_mobile' | 'nominee_email'
  | 'guardian_name' | 'guardian_address' | 'guardian_relation' | 'guardian_mobile' | 'guardian_email';

export type FormValues = Partial<Record<FieldKey, string>>;

export const KYC_DOCS = ['Aadhaar card', 'Voter ID (EPIC)', 'MGNREGA card', 'Driving licence', 'PAN card', 'Passport'] as const;

const D = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],
  [5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const P = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],
  [4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];

export function validAadhaar(value: string): boolean {
  const d = value.replace(/\s/g, '');
  if (!/^[2-9]\d{11}$/.test(d)) return false;
  let c = 0;
  [...d].reverse().forEach((ch, i) => { c = D[c][P[i % 8][Number(ch)]]; });
  return c === 0;
}

/** dd/mm/yyyy, a real date in the past. */
export function parseDate(value: string): Date | null {
  const m = value.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  return date.getDate() === d && date.getMonth() === mo - 1 && date < new Date() && y > 1900 ? date : null;
}

export function ageOn(dob: Date, on = new Date()): number {
  let age = on.getFullYear() - dob.getFullYear();
  if (on < new Date(on.getFullYear(), dob.getMonth(), dob.getDate())) age--;
  return age;
}

/** Bank forms are filled in English letters; the PDF's standard font has nothing else. */
export const latinOnly = (v: string) => /^[\x20-\x7E]*$/.test(v);

export type Problem = 'required' | 'english' | 'aadhaar' | 'pan' | 'ifsc' | 'pin' | 'mobile' | 'email' | 'date' | 'account' | 'age';

export const AGE_LIMITS: Record<FormCode, [number, number]> = { PMJJBY: [18, 50], PMSBY: [18, 70] };

export function nomineeIsMinor(v: FormValues): boolean {
  const dob = parseDate(v.nominee_dob ?? '');
  return dob !== null && ageOn(dob) < 18;
}

/** Problems per field; an empty object means the form can be generated. */
export function validate(code: FormCode, v: FormValues): Partial<Record<FieldKey, Problem>> {
  const out: Partial<Record<FieldKey, Problem>> = {};
  const required: FieldKey[] = ['name', 'father_husband', 'dob', 'mobile', 'address', 'city', 'district', 'state', 'pin',
    'account_no', 'ifsc', 'kyc_doc', 'kyc_id', 'nominee_name', 'nominee_address', 'nominee_dob', 'nominee_relation'];
  if (nomineeIsMinor(v)) required.push('guardian_name', 'guardian_address', 'guardian_relation');
  for (const [k, value] of Object.entries(v) as [FieldKey, string][]) {
    if (value && !latinOnly(value)) out[k] = 'english';
  }
  for (const k of required) if (!v[k]?.trim()) out[k] ??= 'required';
  const check = (k: FieldKey, ok: (s: string) => boolean, problem: Problem) => {
    const s = v[k]?.trim();
    if (s && !out[k] && !ok(s)) out[k] = problem;
  };
  check('aadhaar', validAadhaar, 'aadhaar');
  check('pan', s => /^[A-Z]{5}\d{4}[A-Z]$/i.test(s), 'pan');
  check('ifsc', s => /^[A-Z]{4}0[A-Z0-9]{6}$/i.test(s), 'ifsc');
  check('pin', s => /^[1-9]\d{5}$/.test(s), 'pin');
  for (const k of ['mobile', 'nominee_mobile', 'guardian_mobile'] as FieldKey[]) check(k, s => /^[6-9]\d{9}$/.test(s), 'mobile');
  for (const k of ['email', 'nominee_email', 'guardian_email'] as FieldKey[]) check(k, s => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s), 'email');
  check('account_no', s => /^\d{9,18}$/.test(s), 'account');
  check('nominee_dob', s => parseDate(s) !== null, 'date');
  check('dob', s => parseDate(s) !== null, 'date');
  const dob = parseDate(v.dob ?? '');
  if (dob && !out.dob) {
    const [min, max] = AGE_LIMITS[code];
    const age = ageOn(dob);
    if (age < min || age > max) out.dob = 'age';
  }
  if (v.kyc_doc === 'Aadhaar card' && v.kyc_id && !out.kyc_id && !validAadhaar(v.kyc_id)) out.kyc_id = 'aadhaar';
  return out;
}

/** PMJJBY premium for joining this month, from the schedule printed on the form itself. */
export function pmjjbyPremium(on = new Date()): number {
  const m = on.getMonth() + 1;
  if (m >= 6 && m <= 8) return 436;
  if (m >= 9 && m <= 11) return 342;
  if (m === 12 || m <= 2) return 228;
  return 114;
}

interface Cell { page: number; x: number; y: number; w: number; h: number }
interface Layout { cells: Record<string, Cell> }

function drawFitted(page: ReturnType<PDFDocument['getPages']>[number], font: PDFFont, text: string, cell: Cell) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return;
  for (let size = 9; size >= 5.5; size -= 0.5) {
    const lineHeight = size * 1.15;
    const maxLines = Math.max(1, Math.floor(cell.h / lineHeight));
    const lines: string[] = [];
    for (const word of clean.split(' ')) {
      const last = lines[lines.length - 1];
      if (last !== undefined && font.widthOfTextAtSize(`${last} ${word}`, size) <= cell.w) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    }
    if (lines.length <= maxLines && lines.every(l => font.widthOfTextAtSize(l, size) <= cell.w)) {
      const top = cell.y + cell.h - (cell.h - lines.length * lineHeight) / 2 - size * 0.85;
      lines.forEach((l, i) => page.drawText(l, { x: cell.x, y: top - i * lineHeight, size, font, color: rgb(0.05, 0.1, 0.45) }));
      return;
    }
  }
  throw new Error(`Text does not fit: ${clean.slice(0, 40)}`);
}

const today = () => {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};

/** The official consent form with the applicant's answers written in, as PDF bytes. Runs fully in the browser. */
export async function fillOfficialForm(code: FormCode, v: FormValues): Promise<Uint8Array> {
  const [pdfBytes, layout] = await Promise.all([
    fetch(`/forms/${code}-en.pdf`).then(r => r.arrayBuffer()),
    fetch(`/forms/${code}-en.layout.json`).then(r => r.json() as Promise<Layout>),
  ]);
  const doc = await PDFDocument.load(pdfBytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const put = (cellName: string, text: string | undefined, upper = true) => {
    const cell = layout.cells[cellName];
    if (cell && text) drawFitted(pages[cell.page], font, upper ? text.toUpperCase() : text, cell);
  };
  const withAddress = (name?: string, address?: string) => [name, address].filter(Boolean).join(', ');
  const minor = nomineeIsMinor(v);

  put('name', v.name); put('father_husband', v.father_husband);
  put('address', v.address); put('city', v.city); put('district', v.district); put('state', v.state);
  put('pin', v.pin); put('mobile', v.mobile);
  put('account_no', v.account_no); put('ifsc', v.ifsc);
  put('kyc_doc', v.kyc_doc); put('kyc_id', v.kyc_id); put('kyc_doc_line', v.kyc_doc);
  put('pan', v.pan); put('aadhaar', v.aadhaar?.replace(/\s/g, '').replace(/(\d{4})(?=\d)/g, '$1 '));
  put('dob', v.dob); put('email', v.email, false);
  put('disability', v.disability); put('disability_details', v.disability === 'Yes' ? v.disability_details : '');
  put('nominee', withAddress(v.nominee_name, v.nominee_address));
  put('nominee_dob', v.nominee_dob); put('nominee_relation', v.nominee_relation);
  put('nominee_mobile', v.nominee_mobile); put('nominee_email', v.nominee_email, false);
  if (minor) {
    put('guardian', withAddress(v.guardian_name, v.guardian_address));
    put('guardian_relation', v.guardian_relation);
    put('guardian_mobile', v.guardian_mobile); put('guardian_email', v.guardian_email, false);
  }
  put('date', today());
  if (code === 'PMJJBY') put('premium', String(pmjjbyPremium()));
  return doc.save();
}
