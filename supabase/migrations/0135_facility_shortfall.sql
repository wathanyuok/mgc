-- =====================================================================
-- 0135: Facility Reconcile — รองรับกรณี "ตัดขาด" (Bank ตัดน้อยกว่าตาราง / ลืมตัด)
--
-- เดิมตาราง facility_adjustments รองรับแค่ "ตัดเกิน" (refund_pending/refund_amount)
-- MoM 30 ก.ย. 2026: ต้องเห็นทั้งตัดขาดและตัดเกิน · ตัดขาดให้บันทึกยอดส่วนต่าง + Note
--   แล้วโชว์ค้างไว้ (pending) จนกว่าจะกดปิดสถานะ (Complete) — ยังไม่ลง JE / ยังไม่ส่ง NetSuite
--
--   shortfall_pending      = TRUE เมื่อธนาคารตัดขาด · ติดตามว่ายังต้องทำจ่ายเพิ่ม
--   shortfall_amount       = ยอดที่ขาด (origTotal − bankAmount)
--   shortfall_cleared_date = วันที่กดปิดสถานะ (ทำจ่าย/เคลียร์แล้ว)
-- =====================================================================
alter table facility_adjustments add column if not exists shortfall_pending      boolean      not null default false;
alter table facility_adjustments add column if not exists shortfall_amount       numeric(18,2) not null default 0;
alter table facility_adjustments add column if not exists shortfall_cleared_date date;

create index if not exists idx_facility_adjustments_shortfall
  on facility_adjustments(shortfall_pending) where shortfall_pending = true;

comment on column facility_adjustments.shortfall_pending is
  'TRUE when bank under-cut (ตัดขาด) — tracks top-up still owed. Cleared when shortfall_cleared_date is filled. Record only — no JE at this step (MoM 30Sep2026).';
