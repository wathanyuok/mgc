// Payment Method Master (migration 0161) — ช่องทางชำระคืนหนี้
// เดิม hardcode ในโค้ด · ย้ายมาเป็น lookup table จัดการจากหน้า Master
// ไฟล์นี้ "เป็นเจ้าของ" ค่าคงที่ (type/constants) เพื่อเลี่ยง circular import
//   bank_statement = ตัดผ่านบัญชีธนาคาร (Direct Debit) · cheque = จ่ายด้วยเช็ค (NetSuite AP ออกเช็ค)
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

export type PaymentMethod = 'bank_statement' | 'cheque';

// fallback ค่าคงที่ถ้าอ่านตารางไม่ได้ (เช่น ยังไม่รัน migration 0161)
export const PAYMENT_METHOD_OPTIONS: [PaymentMethod, string][] = [
  ['bank_statement', 'Bank Statement (ตัดผ่านบัญชี / Direct Debit)'],
  ['cheque', 'Cheque (เช็ค)'],
];

export const DEFAULT_PAYMENT_METHOD: PaymentMethod = 'bank_statement';

export interface PaymentMethodRow {
  id: string;
  code: string;
  label: string;
  sort_order: number;
  active: boolean;
}

export async function fetchPaymentMethods(activeOnly = true): Promise<[string, string][]> {
  let q = supabase.from('payment_methods').select('code, label, active, sort_order').order('sort_order');
  if (activeOnly) q = q.eq('active', true);
  const { data, error } = await q;
  if (error || !data?.length) return PAYMENT_METHOD_OPTIONS;
  return (data as any[]).map((r) => [r.code as string, r.label as string]);
}

/** Hook — รายการช่องทางชำระที่เปิดใช้ (fallback ค่าคงที่ถ้าอ่านไม่ได้) */
export function usePaymentMethods(): { options: [string, string][]; loading: boolean } {
  const { data, isLoading } = useQuery({
    queryKey: ['payment-methods', 'active'],
    queryFn: () => fetchPaymentMethods(true),
    staleTime: 5 * 60 * 1000,
  });
  return { options: data ?? PAYMENT_METHOD_OPTIONS, loading: isLoading };
}
