// กัน NetSuite บวม: ถ้าใบเดิม (source_type นี้) "เคยส่ง NS แล้ว (synced)" ถูกกลับรายการ
// แต่ใบกลับรายการ "ยังไม่ push NS" → ห้ามลงบัญชีใบใหม่ จนกว่าจะ push ใบกลับก่อน
//
// เหตุผล (F5 Reverse JE): การ Reverse = สร้างใบกลับฝั่งเรา ไม่ได้ยิง NS อัตโนมัติ · ต้อง push ใบกลับ
// แยกเป็นอีก record เอง · ถ้าข้ามไปลงใบใหม่เลย NS จะค้างใบเดิม + ใบใหม่ = ยอดซ้ำ 2 เท่า
import { supabase } from '@/lib/supabase';

/**
 * โยน error ถ้ามีใบเดิม (source_type, source_id) ที่ synced แล้วถูกกลับรายการ
 * แต่ใบกลับยังไม่ synced — ใช้ก่อนลงบัญชีใบใหม่ (drawdown / day-1 / upfront fee)
 * @param actionLabel ชื่อการกระทำสำหรับข้อความ เช่น "ลงบัญชีวันเบิกเงินใหม่"
 */
export async function assertReversalPushed(
  sourceType: string,
  sourceId: string,
  actionLabel = 'ลงบัญชีใบนี้',
  period?: number | null,
): Promise<void> {
  let q = supabase
    .from('journal_entries')
    .select('reversed_by_je_id')
    .eq('source_type', sourceType)
    .eq('source_id', sourceId)
    .eq('status', 'Reversed')
    .eq('is_reversal', false)
    .eq('sync_status', 'synced')
    .not('reversed_by_je_id', 'is', null);
  // ถ้าระบุงวด → บล็อกเฉพาะงวดเดียวกัน (โพสต์งวดอื่นไม่ติด) · ไม่ระบุ = ทุกงวด
  if (period === null) q = q.is('source_period', null);
  else if (period !== undefined) q = q.eq('source_period', period);
  const { data: reversedOrigs } = await q;

  const revIds = (reversedOrigs ?? []).map((r: any) => r.reversed_by_je_id).filter(Boolean);
  if (revIds.length === 0) return;

  const { data: revs } = await supabase
    .from('journal_entries')
    .select('je_number, sync_status')
    .in('id', revIds);

  const pending = (revs ?? []).filter((r: any) => r.sync_status !== 'synced');
  if (pending.length > 0) {
    throw new Error(
      `ไม่สามารถ${actionLabel}ได้ เนื่องจากใบกลับรายการ ${pending.map((r: any) => r.je_number).join(', ')} ยังไม่ได้ส่งเข้า NetSuite — กรุณากด “Push to NetSuite” ก่อน`,
    );
  }
}
