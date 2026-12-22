-- 0177 — AP Vendor Bill: อนุญาตตั้งหนี้งวดเดิมใหม่ได้ หลังใบเดิมถูกยกเลิก (cancelled)
--
-- เดิม: uk_ap_vendor_bills_period UNIQUE (facility_type_id, facility_id, period)
--   เป็น unique ธรรมดา → แถว cancelled ยังจองคีย์ (สัญญา, งวด) อยู่ → กวาดตั้งใหม่ไม่ได้
-- ใหม่: partial unique index ยกเว้น cancelled → มีใบ active ได้ใบเดียวต่องวด
--   แต่เก็บใบ cancelled เป็นประวัติได้หลายใบ (reverse → ตั้งใหม่ ได้เรื่อย ๆ)

ALTER TABLE ap_vendor_bills DROP CONSTRAINT IF EXISTS uk_ap_vendor_bills_period;

CREATE UNIQUE INDEX IF NOT EXISTS uq_avb_period_active
  ON ap_vendor_bills (facility_type_id, facility_id, period)
  WHERE status <> 'cancelled';

COMMENT ON INDEX uq_avb_period_active IS
  'หนึ่ง (สัญญา, งวด) มีใบตั้งหนี้ที่ยังไม่ยกเลิกได้ใบเดียว · ใบ cancelled ไม่กันซ้ำ (ตั้งใหม่ได้)';
