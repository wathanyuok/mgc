import { supabase } from '@/lib/supabase';
import { evalCovenant } from '@/lib/covenant';

/**
 * เตือนเมื่อบริษัท/วงเงินที่ธุรกรรมผูกอยู่ "ผิดเกณฑ์ covenant" (D/E · DSCR) — เตือนเฉยๆ ไม่บล็อก
 * (CR MA ข้อ 4: Warning ตอนสร้าง/บันทึก Transaction ถ้าบริษัทนั้นอัตราส่วนผิดเกณฑ์อยู่)
 * เทียบ "ค่าจริงล่าสุด" (de_actual/dscr_actual · ดึงจาก NetSuite เก็บไว้) กับเกณฑ์ ทั้งระดับ CA และ MA
 */
export async function covenantBreachWarnings(caId: string | null | undefined): Promise<string[]> {
  if (!caId) return [];
  try {
    const { data: ca } = await supabase.from('credit_agreements').select('ma_id').eq('id', caId).maybeSingle();
    const cols = 'de_op, de_value, de_actual, dscr_op, dscr_value, dscr_actual';
    const [caRes, maRes] = await Promise.all([
      supabase.from('ca_conditions').select(cols).eq('ca_id', caId).maybeSingle(),
      (ca as any)?.ma_id
        ? supabase.from('ma_conditions').select(cols).eq('ma_id', (ca as any).ma_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    const out: string[] = [];
    const levels: [string, any][] = [['วงเงิน (CA)', caRes.data], ['สัญญาหลัก (MA)', maRes.data]];
    for (const [label, c] of levels) {
      if (!c) continue;
      if (evalCovenant(c.de_op, c.de_value, c.de_actual) === 'breach')
        out.push(`⚠ ${label} ผิดเกณฑ์ D/E — ค่าจริง ${c.de_actual} (เกณฑ์ ${c.de_op ?? '<='} ${c.de_value}) · บันทึกต่อได้`);
      if (evalCovenant(c.dscr_op, c.dscr_value, c.dscr_actual) === 'breach')
        out.push(`⚠ ${label} ผิดเกณฑ์ DSCR — ค่าจริง ${c.dscr_actual} (เกณฑ์ ${c.dscr_op ?? '>='} ${c.dscr_value}) · บันทึกต่อได้`);
    }
    return out;
  } catch {
    return [];   // best-effort — ถ้าตาราง conditions ยังไม่มี/อ่านไม่ได้ ก็ไม่ขัดการบันทึก
  }
}

/**
 * Fetch a Credit Agreement's default Rate Cards + Accounting Cards.
 * Used so that a transaction created under a CA inherits the CA's
 * Interest Rate (rate_cards) and Accounting (acct_cards) as editable defaults
 *.
 */
export async function fetchCaCards(
  caId: string,
): Promise<{ rate_cards: any[]; acct_cards: any[]; fi: string; currency: string }> {
  const { data } = await supabase
    .from('credit_agreements')
    .select('rate_cards, acct_cards, finance_institution, currency')
    .eq('id', caId)
    .maybeSingle();
  return {
    rate_cards: ((data as any)?.rate_cards as any[]) ?? [],
    acct_cards: ((data as any)?.acct_cards as any[]) ?? [],
    // สถาบันการเงินของวงเงิน — รายการธุรกรรมต้องใช้ธนาคารเดียวกับวงเงินเสมอ
    fi: ((data as any)?.finance_institution as string) ?? '',
    // สกุลเงินของวงเงิน — ใช้ default ให้รายการธุรกรรม (แก้ได้ · เตือนถ้าไม่ตรง)
    currency: ((data as any)?.currency as string) ?? '',
  };
}

export type CaCards = { rate_cards: any[]; acct_cards: any[]; fi: string; currency: string };

/** วงเงิน (CA) อย่างน้อยที่ตัวกรองตามธนาคารต้องรู้ */
export interface CaBankItem { id: string; finance_institution?: string | null }

/**
 * กรองรายการวงเงิน (CA) ให้เหลือเฉพาะของธนาคารที่เลือก — helper กลางใช้ทุกโมดูลธุรกรรม
 *   (Finance Institution ↔ CA ต้องสัมพันธ์กัน · MoM ย่อหน้า 25)
 *   • ยังไม่เลือกธนาคาร → คืนทั้งหมด
 *   • เลือกธนาคารแล้ว → เฉพาะ CA ของธนาคารนั้น + คง CA ที่เลือกไว้เสมอ (กันหายตอนเปิดมาแก้)
 */
export function filterCaByBank<T extends CaBankItem>(
  list: T[],
  financeInstitution: string | null | undefined,
  currentCaId: string | null | undefined,
): T[] {
  if (!financeInstitution) return list;
  return list.filter((c) => c.finance_institution === financeInstitution || c.id === currentCaId);
}

/** วงเงิน (CA) + ช่วงวันที่ของตัวมันเองและของสัญญาแม่ (MA) สำหรับเช็ก "ครอบคลุม" วันทำรายการ */
export interface CaDateItem {
  id: string;
  start_date?: string | null;
  end_date?: string | null;
  ma_start_date?: string | null;
  ma_end_date?: string | null;
}

// วันที่ (ISO yyyy-mm-dd) อยู่ในช่วง [start, end] ไหม · เทียบสตริงได้เพราะ ISO เรียงตามเวลา · end ว่าง = เปิดปลาย
function dateWithin(d: string, start?: string | null, end?: string | null): boolean {
  if (!d) return true;
  if (start && d < start) return false;
  if (end && d > end) return false;
  return true;
}

/** วันทำรายการอยู่ในช่วงที่ทั้ง CA และ MA ครอบคลุมไหม (ไม่มีวันที่ = ถือว่าผ่าน ไม่กรองทิ้ง) */
export function caCoversDate(ca: CaDateItem, txDate: string | null | undefined): boolean {
  if (!txDate) return true;
  return dateWithin(txDate, ca.start_date, ca.end_date) && dateWithin(txDate, ca.ma_start_date, ca.ma_end_date);
}

/**
 * กรองรายการ CA ให้เหลือเฉพาะใบที่ "ครอบคลุม" วันทำรายการ — ใช้ต่อจาก filterCaByBank
 *   • ยังไม่กรอกวันทำรายการ → คืนทั้งหมด
 *   • คง CA ที่เลือกไว้เสมอ (กันหายตอนเปิดรายการเก่าที่ CA หมดอายุไปแล้ว)
 */
export function filterCaByDate<T extends CaDateItem>(
  list: T[],
  txDate: string | null | undefined,
  currentCaId: string | null | undefined,
): T[] {
  if (!txDate) return list;
  return list.filter((c) => c.id === currentCaId || caCoversDate(c, txDate));
}

/** ข้อความเตือนตอน Save/ส่งอนุมัติ ถ้าวันทำรายการอยู่นอกช่วง CA หรือ MA · null = ผ่าน */
export function caDateCoverageWarning(
  ca: CaDateItem | null | undefined,
  txDate: string | null | undefined,
): string | null {
  if (!ca || !txDate) return null;
  const f = (s?: string | null) => (s ? s.split('-').reverse().join('/') : '—');
  if (!dateWithin(txDate, ca.start_date, ca.end_date))
    return `วันที่ทำรายการ (${f(txDate)}) อยู่นอกช่วงวงเงิน CA (${f(ca.start_date)} – ${f(ca.end_date)})`;
  if (!dateWithin(txDate, ca.ma_start_date, ca.ma_end_date))
    return `วันที่ทำรายการ (${f(txDate)}) อยู่นอกช่วงสัญญาแม่ MA (${f(ca.ma_start_date)} – ${f(ca.ma_end_date)})`;
  return null;
}

/** เตือน (soft · ไม่บล็อก) เมื่อวันครบกำหนดของธุรกรรมเกินวันสิ้นสุดของ CA — ต้อง roll over หรือขยาย CA */
export function caMaturityWarning(
  ca: CaDateItem | null | undefined,
  maturity: string | null | undefined,
): string | null {
  if (!ca || !maturity || !ca.end_date) return null;
  const f = (x?: string | null) => (x ? x.split('-').reverse().join('/') : '—');
  if (maturity > ca.end_date)
    return `วันครบกำหนด (${f(maturity)}) เกินวันสิ้นสุดวงเงิน CA (${f(ca.end_date)}) — ตรวจสอบว่าต้อง Roll Over หรือขยาย CA`;
  return null;
}

/**
 * ดึงช่วงวันที่ของ CA + MA (ของสัญญาแม่) จากฐานข้อมูล — ใช้ตอน Save/ส่งอนุมัติ
 * แยก 2 query (ไม่ใช้ embed) เพื่อไม่ให้พังถ้าชื่อ FK ไม่ตรง
 */
export async function fetchCaDateItem(caId: string): Promise<CaDateItem | null> {
  const { data: caRow } = await supabase
    .from('credit_agreements')
    .select('start_date, end_date, ma_id')
    .eq('id', caId).maybeSingle();
  if (!caRow) return null;
  let ma_start_date: string | null = null, ma_end_date: string | null = null;
  if ((caRow as any).ma_id) {
    const { data: maRow } = await supabase
      .from('master_agreements')
      .select('start_date, end_date')
      .eq('id', (caRow as any).ma_id).maybeSingle();
    ma_start_date = (maRow as any)?.start_date ?? null;
    ma_end_date = (maRow as any)?.end_date ?? null;
  }
  return {
    id: caId,
    start_date: (caRow as any).start_date ?? null,
    end_date: (caRow as any).end_date ?? null,
    ma_start_date,
    ma_end_date,
  };
}

/**
 * บล็อกตอน Save/ส่งอนุมัติ ถ้าวันทำรายการอยู่นอกช่วงที่ CA/MA ครอบคลุม — โยน Error พร้อมข้อความ
 * ใช้ร่วมทุกโมดูลธุรกรรม:  await assertCaDateCoverage(form.ca_id, txDate)
 */
export async function assertCaDateCoverage(
  caId: string | null | undefined,
  txDate: string | null | undefined,
): Promise<void> {
  if (!caId || !txDate) return;
  const item = await fetchCaDateItem(caId);
  const msg = caDateCoverageWarning(item, txDate);
  if (msg) throw new Error(msg);
}

/**
 * ca_id ที่ควรเป็นหลัง "เปลี่ยนธนาคาร" — เคลียร์ถ้า CA เดิมไม่ใช่ของธนาคารใหม่
 * ใช้:  ca_id: caIdAfterBankChange(caList, newBank, f.ca_id)
 */
export function caIdAfterBankChange<T extends CaBankItem>(
  list: T[],
  newBank: string,
  currentCaId: string | null | undefined,
): string | null {
  const sel = list.find((c) => c.id === currentCaId);
  return (newBank && sel && sel.finance_institution && sel.finance_institution !== newBank) ? null : (currentCaId ?? null);
}

/**
 * ดึงหลักประกัน (Collateral) + ผู้ค้ำประกัน (Guarantor) ของวงเงิน (CA)
 * แปลงกลับเป็นรูปทรงที่ CollateralCards / GuarantorCards ใช้ (column-based → {id,type,fields} / flat)
 * ใช้ให้ธุรกรรม (เช่น Loan) สืบทอดหลักประกัน/ผู้ค้ำจากวงเงินเป็นค่าตั้งต้น (แก้ได้ · ไม่กระทบ CA)
 * id สร้างใหม่ทุกครั้ง — ทำให้เป็นสำเนาอิสระของธุรกรรม ไม่ผูกกับ record ของ CA
 */
export async function fetchCaCollateralsGuarantors(
  caId: string,
): Promise<{ collaterals: any[]; guarantors: any[] }> {
  const [cols, guars] = await Promise.all([
    supabase.from('ca_collaterals').select('*').eq('ca_id', caId).order('sort_order'),
    supabase.from('ca_guarantors').select('*').eq('ca_id', caId).order('sort_order'),
  ]);
  const newId = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `col-${Date.now()}-${Math.random()}`);
  const collaterals = ((cols.data as any[]) ?? []).map((c: any) => ({
    id: newId(),
    type: c.type,
    fields: {
      ...(c.fields ?? {}),
      ...(c.asset_no       != null && { asset_no: c.asset_no }),
      ...(c.doc_no         != null && { doc_no: c.doc_no }),
      ...(c.location       != null && { location: c.location }),
      ...(c.value          != null && { value: c.value }),
      ...(c.appraisal      != null && { appraisal: c.appraisal }),
      ...(c.appr_date      != null && { appr_date: c.appr_date }),
      ...(c.mortgage_limit != null && { mortgage_limit: c.mortgage_limit }),
      ...(c.chassis_no     != null && { chassis_no: c.chassis_no }),
      ...(c.vreg           != null && { vreg: c.vreg }),
      ...(c.vmodel         != null && { vmodel: c.vmodel }),
      ...(c.pledge         != null && { pledge: c.pledge }),
      ...(c.bank           != null && { bank: c.bank }),
      ...(c.acct_no        != null && { acct_no: c.acct_no }),
      ...(c.acct_name      != null && { acct_name: c.acct_name }),
      ...(c.deposit_amt    != null && { deposit_amt: c.deposit_amt }),
      ...(c.pledge_amt     != null && { pledge_amt: c.pledge_amt }),
      ...(c.reg_no         != null && { reg_no: c.reg_no }),
      ...(c.reg_limit      != null && { reg_limit: c.reg_limit }),
      ...(c.desc_          != null && { desc: c.desc_ }),
      ...(c.secured_limit  != null && { secured_limit: c.secured_limit }),
    },
  }));
  const guarantors = ((guars.data as any[]) ?? []).map((g: any) => ({
    id: newId(),
    type: g.type,
    name: g.name ?? g.fields?.name,
    company_name: g.company_name ?? g.fields?.company,
    id_card_or_tax_id: g.id_card_or_tax_id ?? g.fields?.tax_id,
    position: g.position ?? g.fields?.position,
    amount: g.amount ?? g.fields?.amount,
    expiry_date: g.expiry_date ?? g.fields?.expiry_date,
    phone: g.phone ?? g.fields?.phone,
    address: g.address ?? g.fields?.address,
    remark: g.remark ?? g.fields?.remark,
  }));
  return { collaterals, guarantors };
}

/**
 * รวมค่าที่ธุรกรรมควร "สืบทอด" จากวงเงิน (CA) เมื่อผู้ใช้เลือกวงเงิน — helper กลางใช้ทุกโมดูล
 * (แทนโค้ด merge ที่เดิมก็อปวางซ้ำในทุกหน้า)
 *
 * กติกา:
 *   • finance_institution — ตามวงเงินเสมอ (ธุรกรรมต้องใช้ธนาคารเดียวกับวงเงิน)
 *   • currency            — ตั้ง default ตามวงเงิน (CA ชนะถ้ามี) · เฉพาะฟอร์มที่มีช่อง currency
 *   • rate_cards / acct_cards — ดึงให้เฉพาะตอนที่ยัง "ว่าง" เท่านั้น (ไม่ทับค่าที่ผู้ใช้แก้เอง)
 *
 * ใช้:  setForm((f) => ({ ...f, ...caInheritPatch(f, cc) }))
 */
export function caInheritPatch<T extends Record<string, any>>(form: T, cc: CaCards): Partial<T> {
  const patch: Record<string, any> = {
    finance_institution: cc.fi || (form as any).finance_institution,
    rate_cards: ((form as any).rate_cards && (form as any).rate_cards.length) ? (form as any).rate_cards : cc.rate_cards,
    acct_cards: ((form as any).acct_cards && (form as any).acct_cards.length) ? (form as any).acct_cards : cc.acct_cards,
  };
  // ตั้ง default สกุลเงินตามวงเงิน — เฉพาะฟอร์มที่มีช่อง currency (TR/PN/LC/… ที่รองรับสกุลต่างประเทศ)
  if ('currency' in form) patch.currency = cc.currency || (form as any).currency;
  return patch as Partial<T>;
}

/** สกุลเงินธุรกรรมไม่ตรงกับวงเงินไหม — ใช้โชว์คำเตือน (soft) */
export function caCurrencyMismatch(txCurrency: string | null | undefined, caCurrency: string | null | undefined): boolean {
  if (!txCurrency || !caCurrency) return false;
  return txCurrency.trim().toUpperCase() !== caCurrency.trim().toUpperCase();
}

/**
 * ตรวจ ธนาคาร + สกุลเงิน ของธุรกรรม ว่าตรงกับวงเงิน (CA) ที่เลือกไหม — helper กลางใช้ตอน save ทุกโมดูลธุรกรรม
 * คืน array ข้อความเตือน (soft · ไม่ block · "บันทึกต่อได้") · ว่าง = ตรงหมด / ยังไม่เลือกวงเงิน
 *
 * MoM 30 ก.ย. 2026 §4: โดยทั่วไปสกุลเงินของ transaction อิงสกุลของ CA
 *   (LC / FX Forward เปิดต่างสกุลจาก CA ได้ · การเช็ควงเงินค่อยแปลงกลับเป็นสกุลของ CA)
 *   ส่วนธนาคาร (Finance Institution) ต้องตรงกับวงเงินเสมอ (ย่อหน้า 25)
 *
 * ใช้:  for (const w of await caMismatchWarnings(form)) toast.warning(w, { duration: 6000 });
 */
export async function caMismatchWarnings(
  form: {
    ca_id?: string | null;
    finance_institution?: string | null;
    currency?: string | null;
  },
  // LC / FX Forward เปิดต่างสกุลจาก CA ได้ตาม MoM §4 → ส่ง skipCurrency เพื่อไม่เตือนเรื่องสกุล
  opts?: { skipCurrency?: boolean },
): Promise<string[]> {
  if (!form.ca_id) return [];
  const out: string[] = [];
  // ธนาคาร/สกุลเงิน ไม่ตรงวงเงิน — เช็กเฉพาะเมื่อมีค่าให้เทียบ
  if (form.finance_institution || form.currency) {
    const { data: ca } = await supabase
      .from('credit_agreements')
      .select('finance_institution, currency')
      .eq('id', form.ca_id)
      .maybeSingle();
    const caFi = (ca as any)?.finance_institution as string | undefined;
    const caCcy = (ca as any)?.currency as string | undefined;
    if (caFi && form.finance_institution && caFi !== form.finance_institution) {
      out.push(`ธนาคาร (${form.finance_institution}) ไม่ตรงกับวงเงินที่เลือก (วงเงินเป็นของ ${caFi}) — บันทึกต่อได้`);
    }
    if (!opts?.skipCurrency && caCcy && form.currency && caCurrencyMismatch(form.currency, caCcy)) {
      out.push(`สกุลเงิน (${form.currency}) ไม่ตรงกับวงเงินที่เลือก (วงเงินเป็น ${caCcy}) — บันทึกต่อได้`);
    }
  }
  // CR MA ข้อ 4 — เตือน covenant (D/E · DSCR) ถ้าบริษัท/วงเงินผิดเกณฑ์อยู่
  out.push(...await covenantBreachWarnings(form.ca_id));
  return out;
}
