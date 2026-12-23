import { Save } from 'lucide-react';
import { Button } from './Button';

export interface SaveButtonProps {
  /** กดบันทึก */
  onClick: () => void;
  /** กำลังบันทึก (save.isPending) — ปิดปุ่ม + เปลี่ยน label */
  pending?: boolean;
  /** มีสิทธิ์แก้ไขไหม (permission) — false = ปิดปุ่ม */
  canEdit?: boolean;
  /** record ถูกล็อก (อนุมัติแล้ว/สถานะปิด · formLock) — true = ปิดปุ่ม (เทา) */
  locked?: boolean;
  /**
   * มีการแก้ไขหรือยัง (isDirty) — ส่งมาเฉพาะหน้าที่ track dirty
   * ถ้าส่งค่า false = ยังไม่แก้ → ปิดปุ่ม · ถ้าไม่ส่ง (undefined) = ไม่เช็ก dirty
   */
  dirty?: boolean;
  /** tooltip ตอนไม่มีสิทธิ์ */
  noPermLabel?: string;
  label?: string;
  pendingLabel?: string;
  className?: string;
}

/**
 * ปุ่ม Save กลางของทุกหน้า trx — รวม logic disabled ไว้ที่เดียว:
 *   ปิดปุ่ม เมื่อ กำลังบันทึก · ไม่มีสิทธิ์ · record ถูกล็อก (อนุมัติแล้ว) · หรือยังไม่แก้ (ถ้า track dirty)
 * ทำให้ "อนุมัติแล้ว = Save เทา" สม่ำเสมอทุกหน้า (ไม่ขึ้นกับ isDirty ที่อาจเพี้ยนตอนโหลด)
 */
export function SaveButton({
  onClick,
  pending = false,
  canEdit = true,
  locked = false,
  dirty,
  noPermLabel = 'ไม่มีสิทธิ์แก้ไข',
  label = 'Save',
  pendingLabel = 'กำลังบันทึก...',
  className,
}: SaveButtonProps) {
  const notDirty = dirty === false; // ปิดเฉพาะเมื่อส่ง dirty=false มาชัดเจน
  const disabled = pending || !canEdit || locked || notDirty;
  const title = !canEdit ? noPermLabel : locked ? 'อนุมัติแล้ว — ล็อกการแก้ไข (กด "ขอให้แก้ไข" ก่อน)' : '';
  return (
    <Button variant="primary" disabled={disabled} title={title} onClick={onClick} className={className}>
      <Save className="w-4 h-4" /> {pending ? pendingLabel : label}
    </Button>
  );
}
