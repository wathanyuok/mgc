import { Select, FieldLabel } from '@/components/ui';

// ช่องทางการชำระคืนหนี้ (MoM: NGC มี 2 แบบ) — ระบุตั้งแต่ตอนทำสัญญา/เบิกเงินกู้
//   bank_statement = ตัดผ่านบัญชีธนาคาร (Direct Debit) · คำเดียวกัน
//   cheque         = จ่ายด้วยเช็ค (NetSuite AP เป็นคนออกเช็ค)
// ใช้ตอนสร้าง AP Vendor Bill เพื่อระบุว่าแต่ละรายการจ่ายด้วยวิธีไหน
export type PaymentMethod = 'bank_statement' | 'cheque';

export const PAYMENT_METHOD_OPTIONS: [PaymentMethod, string][] = [
  ['bank_statement', 'Bank Statement (ตัดผ่านบัญชี / Direct Debit)'],
  ['cheque', 'Cheque (เช็ค)'],
];

export const DEFAULT_PAYMENT_METHOD: PaymentMethod = 'bank_statement';

export function PaymentMethodSelect({
  value,
  onChange,
  label = 'PAYMENT METHOD',
  className,
}: {
  value: string | null | undefined;
  onChange: (v: PaymentMethod) => void;
  label?: string;
  className?: string;
}) {
  return (
    <div className={className}>
      <FieldLabel>{label}</FieldLabel>
      <Select
        value={value ?? DEFAULT_PAYMENT_METHOD}
        onChange={(e) => onChange(e.target.value as PaymentMethod)}
      >
        {PAYMENT_METHOD_OPTIONS.map(([k, labelText]) => (
          <option key={k} value={k}>{labelText}</option>
        ))}
      </Select>
      <p className="text-[10px] text-muted mt-0.5 italic">
        ช่องทางชำระคืนของสัญญานี้ · ใช้ตอนตั้งหนี้ AP (แก้ภายหลังได้ · มีผลกับงวดถัดไป)
      </p>
    </div>
  );
}
