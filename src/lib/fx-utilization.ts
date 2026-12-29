// FX Forward utilization — notional vs ยอดที่ L/C ต่าง ๆ ผูกไว้ (lc_fx_links)
//
// MoM 30Sep2026 (ไฟล์ 52 บรรทัด ~1323/1455) — ลูกค้าขอให้โชว์ว่า FX เหลือให้ผูกอีกเท่าไหร่
// เดิมระบบเตือนแค่ตอน "เกิน/หมด" ไม่โชว์ยอดคงเหลือเชิงรุก
//
// หลักการ: lc_fx_links เป็น single source of truth · คำนวณสดทุกครั้ง
//   ใช้ไปแล้ว = Σ allocated_amount ของ L/C ที่ยัง "เปิดอยู่" (ไม่นับใบที่ปิด/ยกเลิก/หมดอายุ)
//   เหลือ     = notional − ใช้ไปแล้ว
// นับรวมทุก L/C ที่ผูก FX ตัวนั้น (ตามหลัก hedge) · แยกยอด Active vs Draft ให้เห็น

import { supabase } from './supabase';

// สถานะ L/C ที่ถือว่า "ปิดแล้ว" → ไม่ถือครองวงเงิน FX อีก (ปล่อยคืน)
const LC_CLOSED = ['closed', 'cancelled', 'expired', 'rejected', 'converted'];
// สถานะ "ยังไม่ผูกพัน" (จองไว้) — ยังนับใช้วงเงิน แต่แยกให้เห็นว่าเป็น Draft
const LC_PRECOMMIT = ['draft', 'pending approval', 'pending conversion'];

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
const isLcOpen = (status: string | null | undefined) => !LC_CLOSED.includes(norm(status));
const isLcPreCommit = (status: string | null | undefined) => LC_PRECOMMIT.includes(norm(status));

export interface FxLinkUse {
  lc_id: string;
  lc_no: string;
  status: string;
  allocated: number;
  committed: boolean;   // true = Active/Approved · false = Draft/รออนุมัติ
}

export interface FxUtilization {
  fxf_id: string;
  notional: number;
  usedCommitted: number;  // ยอดจาก L/C ที่ผูกพันแล้ว (Active/Approved)
  usedDraft: number;      // ยอดจาก L/C ที่ยัง Draft/รออนุมัติ
  used: number;           // รวม
  remaining: number;      // notional − used
  currency: string | null;
  links: FxLinkUse[];     // รายการ L/C ที่ผูก FX ตัวนี้ (เฉพาะใบที่เปิดอยู่)
}

/** ดึง utilization ของ FX สัญญาเดียว — ใช้ในหน้า FX Forward (section การใช้) */
export async function getFxUtilization(fxfId: string): Promise<FxUtilization> {
  const { data: fxf } = await supabase
    .from('fx_forwards')
    .select('notional_amount_foreign, currency')
    .eq('id', fxfId)
    .maybeSingle();
  const notional = Number((fxf as any)?.notional_amount_foreign ?? 0);
  const currency = (fxf as any)?.currency ?? null;

  const { data: links } = await supabase
    .from('lc_fx_links')
    .select('lc_id, allocated_amount, letters_of_credit(lc_no, status)')
    .eq('fxf_id', fxfId);

  const uses: FxLinkUse[] = [];
  for (const row of (links ?? []) as any[]) {
    const lc = row.letters_of_credit;
    const status = lc?.status ?? '';
    if (!isLcOpen(status)) continue;   // ใบที่ปิด/ยกเลิก → ปล่อยวงเงินคืน
    uses.push({
      lc_id: row.lc_id,
      lc_no: lc?.lc_no ?? '—',
      status,
      allocated: Number(row.allocated_amount ?? 0),
      committed: !isLcPreCommit(status),
    });
  }

  const usedCommitted = uses.filter((u) => u.committed).reduce((s, u) => s + u.allocated, 0);
  const usedDraft = uses.filter((u) => !u.committed).reduce((s, u) => s + u.allocated, 0);
  const used = usedCommitted + usedDraft;

  return {
    fxf_id: fxfId,
    notional,
    usedCommitted,
    usedDraft,
    used,
    remaining: notional - used,
    currency,
    links: uses,
  };
}

/** ยอดที่ "L/C อื่น" ผูก FX แต่ละตัวไว้ (ไม่รวมใบ L/C ปัจจุบัน) — ใช้ในหน้า L/C
 *  คืน Map<fxf_id, usedByOthers> เพื่อคำนวณ remaining ร่วมกับยอดในฟอร์มปัจจุบัน */
export async function getFxUsedByOtherLCs(
  fxfIds: string[],
  excludeLcId?: string | null,
): Promise<Record<string, number>> {
  const ids = [...new Set(fxfIds.filter(Boolean))];
  if (ids.length === 0) return {};
  const { data: links } = await supabase
    .from('lc_fx_links')
    .select('fxf_id, lc_id, allocated_amount, letters_of_credit(status)')
    .in('fxf_id', ids);

  const out: Record<string, number> = {};
  for (const row of (links ?? []) as any[]) {
    if (excludeLcId && row.lc_id === excludeLcId) continue;   // ไม่นับใบปัจจุบัน (นับจากฟอร์มแทน)
    if (!isLcOpen(row.letters_of_credit?.status)) continue;
    out[row.fxf_id] = (out[row.fxf_id] ?? 0) + Number(row.allocated_amount ?? 0);
  }
  return out;
}
