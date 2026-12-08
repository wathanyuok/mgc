import { Select, FieldLabel } from '@/components/ui';
import {
  usePaymentMethods, PAYMENT_METHOD_OPTIONS, DEFAULT_PAYMENT_METHOD, type PaymentMethod,
} from '@/lib/payment-methods';

// re-export เพื่อ backward-compat (ไฟล์เดิมหลายที่ import จากที่นี่)
export { PAYMENT_METHOD_OPTIONS, DEFAULT_PAYMENT_METHOD };
export type { PaymentMethod };

// ช่องทางการชำระคืนหนี้ (MoM: NGC มี 2 แบบ) — ระบุตั้งแต่ตอนทำสัญญา/เบิกเงินกู้
// ตัวเลือกดึงจาก Payment Method master (migration 0161) · fallback เป็นค่าคงที่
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
  const { options } = usePaymentMethods();   // จาก master (fallback ค่าคงที่)
  return (
    <div className={className}>
      <FieldLabel>{label}</FieldLabel>
      <Select
        value={value ?? DEFAULT_PAYMENT_METHOD}
        onChange={(e) => onChange(e.target.value as PaymentMethod)}
      >
        {options.map(([k, labelText]) => (
          <option key={k} value={k}>{labelText}</option>
        ))}
      </Select>
      <p className="text-[10px] text-muted mt-0.5 italic">
        ช่องทางชำระคืนของสัญญานี้ · ใช้ตอนตั้งหนี้ AP (แก้ภายหลังได้ · มีผลกับงวดถัดไป)
      </p>
    </div>
  );
}
