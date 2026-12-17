// Credit-line enforcement: facility (CA) มี credit_line · transaction กิน utilization
// Available = credit_line − Σ outstanding ของทุก transaction ใต้ CA เดียวกัน
// เบิกเกิน Available ไม่ได้ — ระบบแจ้ง "วงเงินเต็ม / เกินวงเงิน"
// (Loan session §93/§420/§663/§1014, Lease §207)
import { supabase } from './supabase';

// Revolving: line replenishes when a transaction is repaid/closed → exclude these.
//
// สถานะที่แปลว่า "สัญญาจบแล้ว วงเงินคืนมา" ต้องครบทุกทางที่สัญญาจบได้ ไม่ใช่แค่บางทาง
// เดิมตกไป 4 ค่า: หนังสือค้ำประกันที่หมดอายุ (Expired) หรือยกเลิกก่อนกำหนด (Terminated)
// ยังกินวงเงินอยู่ตลอดไป · L/C ที่แปลงเป็นทรัสต์รีซีทแล้ว (Converted) และสัญญาซื้อขาย
// เงินตราที่ส่งมอบแล้ว (Settled) ก็เช่นกัน — ทำให้หน้าบันทึกฟ้องวงเงินเต็มทั้งที่รายงานบอกว่าเหลือ
export const CLOSED_STATUS_LIST = [
  'Repaid', 'Closed', 'Cancelled', 'Rejected', 'Roll Over', 'Voided',
  'Expired', 'Terminated', 'Converted', 'Settled',
] as const;
// Non-Revolving: a drawdown consumes the line permanently — even
// after repay/close it does NOT replenish. Only never-drawn statuses are excluded.
export const NEVER_DREW_STATUS_LIST = ['Cancelled', 'Rejected', 'Voided'] as const;

// ตารางธุรกรรมที่กินวงเงินของ CA + คอลัมน์ยอดเงิน
//
// นี่คือแหล่งเดียวของรายการนี้ — รายงานการใช้วงเงินก็ import ไปใช้ตัวนี้
// เดิมแยกกันคนละไฟล์แล้วค่อยๆ เพี้ยนออกจากกัน: หน้าบันทึกไม่นับ L/C กับสัญญาเช่า
// แต่รายงานนับ ทำให้สองหน้าจอบอกตัวเลขคนละอย่างบน CA เดียวกัน
export const DRAWDOWN_TABLES: { table: string; amountCol: string }[] = [
  { table: 'loans', amountCol: 'principal' },
  { table: 'promissory_notes', amountCol: 'amount' },
  { table: 'letter_guarantees', amountCol: 'amount' },
  { table: 'letters_of_credit', amountCol: 'amount' },
  { table: 'floor_plans', amountCol: 'amount' },
  { table: 'overdrafts', amountCol: 'amount' },
  { table: 'trust_receipts', amountCol: 'amount' },
  // สัญญาซื้อขายเงินตราล่วงหน้าผูกวงเงินเหมือนโมดูลอื่น แต่เดิมไม่เคยถูกนับเลย
  // ยอดที่กินวงเงินคือยอดบาท (amount_thb) ไม่ใช่ยอดสกุลต่างประเทศ
  { table: 'fx_forwards', amountCol: 'amount_thb' },
  // สัญญาเช่าแบบไม่ใช้สินเชื่อไม่ผูก CA (ca_id ว่าง) จึงถูกคัดออกเองตอนกรองด้วย ca_id
  { table: 'leases', amountCol: 'principal' },
];

// สถานะที่แปลว่าจบเฉพาะบางตาราง — เพราะคำเดียวกันหมายความคนละอย่างในแต่ละโมดูล
//
// "Modified" ในเงินกู้ยืม = แก้เงื่อนไขแล้วเปิดสัญญาใหม่แทน สัญญาเดิมจบไปแล้ว
//   ถ้าไม่คัดออก วงเงินจะถูกนับทั้งสัญญาเดิมและสัญญาใหม่พร้อมกัน = ใช้ซ้ำ 2 เท่า
// "Modified" ในสัญญาเช่า = ปรับปรุงมูลค่าในสัญญาฉบับเดิม สัญญายังมีผลบังคับใช้
//   จึงต้องยังกินวงเงินอยู่ — ห้ามคัดออก
export const EXTRA_CLOSED_BY_TABLE: Record<string, readonly string[]> = {
  loans: ['Modified'],
};

// L/C ที่แบ่งรับมอบเป็น lot จะสร้างสัญญาย่อยที่ผูก CA เดียวกัน
// ถ้านับทั้งสัญญาแม่และสัญญาย่อย วงเงินจะถูกนับซ้ำเป็นสองเท่า — นับเฉพาะสัญญาแม่
export const isSubContract = (table: string, row: any) =>
  table === 'letters_of_credit' && !!row?.parent_lc_id;

// ── หักเงินต้นที่จ่ายคืนแล้ว ────────────────────────────────────────────────
//
// ยอดใช้วงเงินคือ "ยอดคงเหลือ" ไม่ใช่ยอดตามสัญญา
//     ยอดคงเหลือ = ยอดตามสัญญา − เงินต้นที่จ่ายคืนแล้ว
// ตั๋วสัญญาใช้เงิน 10 ล้าน จ่ายคืนเงินต้น 4 ล้าน วงเงินคืนมา 4 ล้านทันที
// ไม่ต้องรอปิดสัญญา
//
// โมดูลที่ไม่หัก — ยอดตามสัญญาของ 3 ตัวนี้ไม่ใช่ยอดหนี้ที่ทยอยคืน
//   เบิกเกินบัญชี   ยอดที่บันทึกคือวงเงินที่กันไว้ ไม่ใช่ยอดที่เบิกไปแล้ว
//                   และเบิกคืนได้หลายรอบในวงเงินเดิม หักออกวงเงินจะโตขึ้นเรื่อยๆ
//   หนังสือค้ำประกัน ยังไม่เป็นหนี้จนกว่าธนาคารจะถูกเรียกให้จ่ายแทน
//   สัญญาซื้อขายเงินตราล่วงหน้า ยอดตามสัญญาเป็นยอดอ้างอิง ปิดทีเดียวตอนส่งมอบ
//
// รหัสประเภทวงเงินที่ใบตัดชำระใช้อ้างถึงแต่ละตาราง — บางตารางมีหลายรหัส
export const REPAY_CODES_BY_TABLE: Record<string, readonly string[]> = {
  loans: ['Loan'],
  promissory_notes: ['PN'],
  trust_receipts: ['TR'],
  floor_plans: ['FP'],
  letters_of_credit: ['LC'],
  leases: ['Lease', 'HP'],
};

/** เงินต้นที่จ่ายคืนแล้ว แยกตามรหัสสัญญา — นับเฉพาะใบตัดชำระที่ลงบัญชีแล้ว */
async function principalRepaidByFacility(
  codes: readonly string[],
  ids: string[],
): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  if (ids.length === 0) return out;
  const { data } = await supabase
    .from('repayment_lines')
    .select('facility_id, amount, repayments!inner(status)')
    .in('facility_id', ids)
    .in('facility_type', codes as string[])
    .eq('category', 'Principal')
    .eq('repayments.status', 'Posted');
  for (const r of (data ?? []) as any[]) {
    out[r.facility_id] = (out[r.facility_id] ?? 0) + Number(r.amount ?? 0);
  }
  return out;
}

/** เงินกู้ยืมมีอีกทาง — เมนูชำระก่อนกำหนดของตัวเอง ไม่ผ่านเมนูรับชำระ */
async function loanPrepaidByLoan(ids: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  if (ids.length === 0) return out;
  const { data } = await supabase.from('loan_prepayments').select('loan_id, amount').in('loan_id', ids);
  for (const r of (data ?? []) as any[]) {
    out[r.loan_id] = (out[r.loan_id] ?? 0) + Number(r.amount ?? 0);
  }
  return out;
}

/** สินเชื่อสต๊อกรถมีอีกทาง — ทยอยคืนเงินต้นตามขั้น บันทึกเป็นใบสำคัญอย่างเดียว */
async function fpCurtailedByFp(ids: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  if (ids.length === 0) return out;
  const { data } = await supabase
    .from('journal_entries')
    .select('source_id, total_dr')
    .eq('source_type', 'FP_CURTAIL')
    .eq('status', 'Posted')
    .eq('is_reversal', false)
    .in('source_id', ids);
  for (const r of (data ?? []) as any[]) {
    out[r.source_id] = (out[r.source_id] ?? 0) + Number(r.total_dr ?? 0);
  }
  return out;
}

export interface CreditAvailability {
  creditLine: number;
  used: number;
  available: number;
  creditType: string;
}

/**
 * Compute remaining available credit for a CA across all linked transactions.
 * `exclude` skips the current transaction (so editing doesn't double-count itself).
 * Returns null if the CA can't be loaded.
 */
export async function getCreditAvailability(
  caId: string,
  exclude?: { table: string; id: string | null | undefined },
): Promise<CreditAvailability | null> {
  const { data: ca } = await supabase
    .from('credit_agreements')
    .select('credit_line, credit_type')
    .eq('id', caId)
    .maybeSingle();
  if (!ca) return null;

  // Non-Revolving consumes the line permanently (cumulative drawdown); Revolving frees
  // up on repay/close. The exclusion set differs by credit type.
  const isNonRevolving = String(ca.credit_type ?? '').toLowerCase().includes('non');

  let used = 0;
  for (const t of DRAWDOWN_TABLES) {
    const cols = t.table === 'letters_of_credit'
      ? `id, status, parent_lc_id, ${t.amountCol}`
      : `id, status, ${t.amountCol}`;
    // คัดสถานะ "ปิดแล้ว" ด้วย JS แทน .not('status','in',...) — เดิมใช้ DB filter แล้วค่าที่มีช่องว่าง
    // ("Roll Over") + double-quote ทำให้ PostgREST ตอบ 400 ทั้ง query → ได้ data ว่าง → นับวงเงินเป็น 0 เงียบๆ
    const extra = EXTRA_CLOSED_BY_TABLE[t.table] ?? [];
    const excludeSet = new Set(
      [...(isNonRevolving ? NEVER_DREW_STATUS_LIST : CLOSED_STATUS_LIST), ...extra]
        .map((s) => s.trim().toLowerCase()),
    );
    const { data } = await supabase
      .from(t.table)
      .select(cols)
      .eq('ca_id', caId);

    const rows = ((data ?? []) as any[]).filter(
      (row) =>
        !excludeSet.has(String(row.status ?? '').trim().toLowerCase()) &&
        !(exclude && t.table === exclude.table && exclude.id && row.id === exclude.id) &&
        !isSubContract(t.table, row),
    );
    if (rows.length === 0) continue;

    // หักเงินต้นที่จ่ายคืนแล้ว เฉพาะโมดูลที่ยอดตามสัญญาเป็นยอดหนี้ที่ทยอยคืน
    const codes = REPAY_CODES_BY_TABLE[t.table];
    const ids = rows.map((r) => r.id);
    const repaid = codes ? await principalRepaidByFacility(codes, ids) : {};
    const extraPaid =
      t.table === 'loans' ? await loanPrepaidByLoan(ids)
      : t.table === 'floor_plans' ? await fpCurtailedByFp(ids)
      : {};

    for (const row of rows) {
      const amount = Number(row[t.amountCol] ?? 0);
      const paid = (repaid[row.id] ?? 0) + (extraPaid[row.id] ?? 0);
      used += Math.max(amount - paid, 0);   // จ่ายเกินยอดสัญญาแล้วต้องไม่ติดลบ
    }
  }

  const creditLine = Number(ca.credit_line ?? 0);
  return { creditLine, used, available: creditLine - used, creditType: ca.credit_type ?? '' };
}

/** baht formatter for messages (avoids importing format util into the lib) */
function thb(n: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ── วงเงินหลัก (Main / MA) — "วงเงินใช้ร่วม" ───────────────────────────────
//
// วงเงินย่อย (CA) ของแต่ละบริษัทจัดสรรรวมกันเกินวงเงินหลักได้ (ตั้งใจ — วงเงินใช้ร่วม)
// แต่ "ยอดเบิกจริง (Utilization) รวมทุกบริษัทใต้ MA เดียวกัน" ต้องไม่เกินวงเงินหลัก
// เพราะ utilization โตจากธุรกรรม จึงต้องเช็กตอนบันทึก/เบิกธุรกรรม (ไม่ใช่ตอนตั้ง CA ที่ util ยังเป็น 0)
export interface MainLimitInfo {
  mainLine: number;   // วงเงินหลักของ MA (credit_line)
  usedAll: number;    // Σ ยอดใช้จริงของทุก CA ใต้ MA เดียวกัน
  available: number;  // mainLine − usedAll
}

/**
 * ยอดวงเงินหลัก (Main) คงเหลือ รวมการใช้ของทุกบริษัทย่อยใต้ MA เดียวกัน
 * คืน null เมื่อ: CA ไม่ผูก MA · โหลด MA ไม่ได้ · ไม่ได้ตั้งวงเงินหลัก (≤ 0) → ไม่ต้องคุม
 */
export async function getMainAvailability(
  caId: string,
  exclude?: { table: string; id: string | null | undefined },
): Promise<MainLimitInfo | null> {
  const { data: ca } = await supabase
    .from('credit_agreements')
    .select('ma_id')
    .eq('id', caId)
    .maybeSingle();
  if (!ca?.ma_id) return null;

  const { data: ma } = await supabase
    .from('master_agreements')
    .select('credit_line')
    .eq('id', ca.ma_id)
    .maybeSingle();
  const mainLine = Number(ma?.credit_line ?? 0);
  if (mainLine <= 0) return null;

  // ยอดใช้จริงของทุก CA ใต้ MA — reuse getCreditAvailability ต่อ CA (exclude ตัดธุรกรรมที่กำลังแก้ออกเอง)
  const { data: cas } = await supabase
    .from('credit_agreements')
    .select('id')
    .eq('ma_id', ca.ma_id);

  let usedAll = 0;
  for (const c of (cas ?? []) as { id: string }[]) {
    const a = await getCreditAvailability(c.id, exclude);
    if (a) usedAll += a.used;
  }
  return { mainLine, usedAll, available: mainLine - usedAll };
}

/**
 * Throw เมื่อเบิกเกินวงเงิน — เช็ก 2 ชั้น:
 *   1) วงเงินย่อย (CA) — ยอดใช้ของธุรกรรมใต้ CA นี้ ≤ credit_line ของ CA
 *   2) วงเงินหลัก (Main/MA) — Σ ยอดใช้จริงทุกบริษัทใต้ MA ≤ วงเงินหลัก (วงเงินใช้ร่วม)
 * No-op when there's no CA linked. Call inside a save/activate mutation.
 */
export async function assertWithinCreditLine(
  caId: string | null | undefined,
  amount: number,
  exclude?: { table: string; id: string | null | undefined },
): Promise<void> {
  if (!caId || !amount) return;
  const a = await getCreditAvailability(caId, exclude);
  if (!a) return;
  if (amount > a.available + 0.005) {
    throw new Error(
      `วงเงินเต็มแล้ว — วงเงิน ${thb(a.creditLine)} · ใช้ไป ${thb(a.used)} · คงเหลือ ${thb(a.available)} ` +
        `· รายการนี้ ${thb(amount)} เกินวงเงิน ขอเพิ่มไม่ได้ (ต้องเพิ่มวงเงินที่ MA/CA ก่อน)`,
    );
  }

  // ชั้นวงเงินหลัก (Main) — ยอดเบิกรวมทุกบริษัทใต้ MA เดียวกันต้องไม่เกินวงเงินหลัก
  const m = await getMainAvailability(caId, exclude);
  if (m && amount > m.available + 0.005) {
    throw new Error(
      `เกินวงเงินหลัก (Main) — วงเงินหลัก ${thb(m.mainLine)} · ยอดเบิกรวมทุกบริษัท ${thb(m.usedAll)} · ` +
        `คงเหลือ ${thb(m.available)} · รายการนี้ ${thb(amount)} จะทำให้ยอดเบิกรวมเกินวงเงินหลัก ` +
        `(วงเงินใช้ร่วม — ต้องชำระคืน/ปิดรายการของบริษัทอื่นก่อน หรือเพิ่มวงเงินหลักที่ MA)`,
    );
  }
}

/**
 * ตรวจวงเงินตอน Roll Over / Modify — ใช้ร่วมกันทุกโมดูลที่มีการต่อสัญญา (PN/TR/FP/OD/Loan/Lease)
 *
 * เงินต้นใหม่ (เงินต้นเดิม + ดอกที่ทบเข้าต้น ถ้ามี) ต้องไม่เกินวงเงินคงเหลือของ CA
 *   • ต้อง exclude "ใบเดิม" ออกจากยอดใช้เสมอ เพราะ rollover = แทนที่ใบเดิมด้วยใบใหม่ (ไม่ใช่เบิกเพิ่มทับใบเดิม)
 *     ถ้าไม่ exclude จะนับทั้งใบเดิม+ใบใหม่ → วงเงินเต็มทันทีแม้กรณีปกติ
 *   • เต็มวงเงินแล้วทบดอกเข้าต้นไม่ได้ → ต้องจ่ายดอกเป็นเงินสด หรือเพิ่มวงเงินที่ MA/CA ก่อน
 *
 * เป็น wrapper ของ assertWithinCreditLine เพื่อให้ทุกจุด rollover เรียกแบบเดียวกัน
 * (ชื่อชัด + การันตีว่า exclude ใบเดิมเสมอ + ข้อความ error เดียวกันทั้งระบบ)
 */
export async function assertRolloverWithinCreditLine(
  caId: string | null | undefined,
  newPrincipal: number,
  oldFacility: { table: string; id: string | null | undefined },
): Promise<void> {
  await assertWithinCreditLine(caId, newPrincipal, oldFacility);
}
