-- ============================================================
-- 0124 — Multi-PO: po_ref ราย Chassis (MoM 30 ก.ย. 2026 ข้อ 4)
--
--   "รองรับการผูกหลาย PO ต่อ 1 ใบ (ปัจจุบันเลือกได้ใบเดียว)"
--   → เพิ่ม po_ref ในตาราง chassis เพื่อบอกว่ารถแต่ละคันมาจาก PO ใบไหน
--     (1 สัญญาเพิ่มรถจากหลาย PO ได้ · import แบบ append ใน Chassis tab)
--
--   ใช้ร่วม component กลาง ChassisSubTab (Loan / FP) · PN เก็บ chassis เป็น jsonb
--   (คอลัมน์ chassis_list) → po_ref อยู่ใน JSON อยู่แล้ว ไม่ต้อง migrate
--
--   รันซ้ำได้ (idempotent)
-- ============================================================

alter table loan_chassis add column if not exists po_ref text;
alter table fp_chassis   add column if not exists po_ref text;

-- MoM ข้อ 4: แยกมูลค่ารถ ไม่รวม VAT / VAT (รวม VAT = ex + vat คำนวณที่ UI)
alter table loan_chassis add column if not exists price_ex_vat numeric;
alter table loan_chassis add column if not exists vat_amount   numeric;
alter table fp_chassis   add column if not exists price_ex_vat numeric;
alter table fp_chassis   add column if not exists vat_amount   numeric;

comment on column loan_chassis.po_ref is 'PO ที่รถคันนี้มาจาก (Multi-PO · MoM ข้อ 4)';
comment on column fp_chassis.po_ref   is 'PO ที่รถคันนี้มาจาก (Multi-PO · MoM ข้อ 4)';
comment on column loan_chassis.price_ex_vat is 'ราคาไม่รวม VAT (MoM ข้อ 4)';
comment on column fp_chassis.price_ex_vat   is 'ราคาไม่รวม VAT (MoM ข้อ 4)';

-- ช่วยค้นรถตาม PO
create index if not exists idx_loan_chassis_po_ref on loan_chassis (po_ref);
create index if not exists idx_fp_chassis_po_ref   on fp_chassis   (po_ref);
