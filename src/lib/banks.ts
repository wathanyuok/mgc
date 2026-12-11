// Bank Master — สถาบันการเงินจาก Vendor Master (vendor_type = 'bank', Migration 0046/0048)
// ใช้ชื่อย่อ (code ตัด prefix "BANK-") ทุกที่ · เพิ่มธนาคารใหม่ = เพิ่มใน vendors ไม่ต้องแก้โค้ด
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { FINANCE_INSTITUTIONS } from '@/types/database';

export async function fetchBankCodes(): Promise<string[]> {
  const { data, error } = await supabase
    .from('vendors')
    .select('code, name, tax_id')
    .eq('vendor_type', 'bank')
    .eq('active', true)
    .order('code');
  if (error || !data?.length) return [...FINANCE_INSTITUTIONS];
  // Dedupe — NetSuite maintain vendor per-subsidiary (KBANK มี 4 ชุดตาม sub) → แสดงธนาคารละตัว
  //   key: tax_id (ธนาคารเดียว = tax id เดียวทุก sub) · ไม่งั้นตัด suffix " (sub)"/"-sub" จากชื่อ
  //   ⚠️ TODO(NetSuite): รอยืนยัน format vendor จาก NS (code=logical/entityid · ชื่อมี suffix sub ไหม)
  //   ตอนนี้ธนาคารละ 1 row (code=ชื่อย่อ) → dedupe เป็น no-op · เตรียมรองรับตอน sync 4 ชุด
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of data as any[]) {
    const label = String(r.code).replace(/^BANK-/, '');
    const baseName = String(r.name ?? label).replace(/\s*[\(\-].*$/, '').trim();
    const key = (r.tax_id && String(r.tax_id).trim()) || baseName.toUpperCase() || label.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}

/** Hook — ชื่อย่อธนาคารจาก Vendor Master (fallback เป็น list เดิมถ้าอ่านไม่ได้) */
export function useBankCodes(): { codes: string[]; loading: boolean } {
  const { data, isLoading } = useQuery({
    queryKey: ['bank-codes'],
    queryFn: fetchBankCodes,
    staleTime: 5 * 60 * 1000,
  });
  return { codes: data ?? [...FINANCE_INSTITUTIONS], loading: isLoading };
}
