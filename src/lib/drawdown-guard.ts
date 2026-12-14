// =====================================================================
//  Drawdown guard — กันตัดชำระ (Repayment) สัญญาที่ยังไม่ได้ลงบัญชีวันเบิกเงิน
//
//  เหตุผล: repayment ฝั่งเงินต้น Dr ล้างบัญชีหนี้สิน "ตัวเดียวกับที่ตั้งตอนเบิก"
//  (RepaymentDetail.buildJELines) · ถ้ายังไม่ลง drawdown JE หนี้สินไม่เคยถูกตั้ง
//  → ล้างแล้วติดลบ GL เพี้ยน
//
//  ฝั่งดอกเบี้ยไม่ผูกเงื่อนไขนี้ (ถ้ายังไม่ตั้งค้างจ่าย → รับรู้เป็นดอกเบี้ยจ่าย
//  ตอนจ่ายแทน) จึง "ไม่ต้อง" guard การลงบัญชีรายงวด (accrual)
//
//  ใช้เฉพาะชนิดที่มี drawdown ตั้งหนี้สิน:
//    Loan / PN / FP / TR  → *_DRAWDOWN
//    Lease / HP           → LEASE_DAY1 (ลงบัญชีวันแรก · HP อยู่ในโมดูล Lease)
//  ชนิดที่ไม่มี drawdown (ข้าม guard):
//    OD  — วงเงินหมุนเวียน เบิก/คืนหลายรอบ ไม่มี drawdown ก้อนเดียว
//    LG/BG/LC — นอกงบ (off-balance) ไม่ได้ตั้งหนี้สินให้ล้าง
//    FXF — ไม่มีเงินต้นชำระคืน
// =====================================================================
import { supabase } from '@/lib/supabase';

/** facility_type → source_type ของ drawdown/day-1 JE (เฉพาะชนิดที่ตั้งหนี้สินตอนเบิก) */
export const DRAWDOWN_SOURCE_BY_FACILITY: Record<string, string> = {
  Loan:  'LOAN_DRAWDOWN',
  PN:    'PN_DRAWDOWN',
  FP:    'FP_DRAWDOWN',
  TR:    'TR_DRAWDOWN',
  Lease: 'LEASE_DAY1',
  HP:    'LEASE_DAY1',
};

/** ชนิดนี้ต้องมี drawdown JE ก่อนตัดชำระไหม */
export function requiresDrawdown(facilityType: string): boolean {
  return facilityType in DRAWDOWN_SOURCE_BY_FACILITY;
}

/**
 * คืน facility_id ที่ "ยังไม่มี drawdown JE (Posted)" จากรายการที่ส่งเข้ามา
 * - ชนิดที่ไม่มี drawdown (OD/LG/LC/FXF) หรือ list ว่าง → คืน [] เสมอ (ไม่บล็อก)
 * - ชนิดที่ต้องมี → เช็ค journal_entries (source_type=drawdown, status=Posted)
 */
export async function facilitiesMissingDrawdown(
  facilityType: string,
  facilityIds: string[],
): Promise<string[]> {
  const src = DRAWDOWN_SOURCE_BY_FACILITY[facilityType];
  if (!src || facilityIds.length === 0) return [];
  const { data } = await supabase
    .from('journal_entries')
    .select('source_id')
    .eq('source_type', src)
    .eq('status', 'Posted')
    .in('source_id', facilityIds);
  const posted = new Set((data ?? []).map((r: any) => r.source_id as string));
  return facilityIds.filter((id) => !posted.has(id));
}
