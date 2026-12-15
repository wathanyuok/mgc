-- =====================================================================
-- Seed: ตัดชำระเต็ม (ต้น+ดอก) ของ TR-DEMO-PAY → Repaid · ใบเดียวจบ
--   *** ต้องมี TR-DEMO-PAY (b8b8...f1) อยู่ก่อน (จาก seed_tr_repay_interest_demo.sql) ***
--   ลบใบ "ดอก" เก่าทิ้ง (RP-TRPAY-DEMO / RP-TRPAY-INT) กันนับซ้ำ
--   สร้างใบเดียว: Principal 3,000,000 + Interest 24,657.54 = 3,024,657.54
--
-- ── วิธีทดสอบ (สำคัญ: ต้องกดลงบัญชี ไม่ใช่แค่รัน seed) ─────────────────
--   1. เปิดเมนู Repayment → เปิดใบ "RP-TRPAY-FULL"
--   2. กดปุ่ม "ลงบัญชี" (create journal)   ← auto-close ทำงานตรงนี้
--   3. ครบต้น+ดอก → TR-DEMO-PAY เปลี่ยนเป็น "Repaid"
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- ลบใบดอกเก่าของ TR-DEMO-PAY (กันนับซ้ำ) + ใบเต็มของรอบก่อน
delete from repayment_lines where repayment_id in (
  'b8b80000-0000-0000-0000-0000000000e1',  -- RP-TRPAY-DEMO (ดอก 11,917.81)
  'b8b80000-0000-0000-0000-0000000000f2',  -- RP-TRPAY-INT  (ดอก 24,657.54)
  'b8b80000-0000-0000-0000-0000000000f4'); -- RP-TRPAY-FULL (ใบนี้)
delete from repayments where id in (
  'b8b80000-0000-0000-0000-0000000000e1',
  'b8b80000-0000-0000-0000-0000000000f2',
  'b8b80000-0000-0000-0000-0000000000f4');

-- ใบ Repayment (Draft) — ต้น + ดอก เต็มจำนวน
insert into repayments
  (id, repayment_no, facility_type_id, facility_id, pay_date, amount, principal, interest,
   fee, vat, wht, penalty, channel, payment_type, reference_no, remark, status, created_at, updated_at)
values
  ('b8b80000-0000-0000-0000-0000000000f4','RP-TRPAY-FULL',
   (select id from facility_types where code='TR' limit 1),'b8b80000-0000-0000-0000-0000000000f1',
   current_date - 15, 3024657.54, 3000000, 24657.54,
   0, 0, 0, 0, 'Bank Statement', null, 'INV-TRPAY-FULL',
   'seed · ตัดเต็ม ต้น 3,000,000 + ดอก 24,657.54 → กดลงบัญชี → Repaid',
   'Draft', now(), now());
insert into repayment_lines
  (id, repayment_id, facility_type, facility_type_id, facility_id, contract_label, category, amount, sort_order)
values
  ('b8b80000-0000-0000-0000-0000000000f5','b8b80000-0000-0000-0000-0000000000f4','TR',
   (select id from facility_types where code='TR' limit 1),
   'b8b80000-0000-0000-0000-0000000000f1','TR-DEMO-PAY','Principal', 3000000, 0),
  ('b8b80000-0000-0000-0000-0000000000f6','b8b80000-0000-0000-0000-0000000000f4','TR',
   (select id from facility_types where code='TR' limit 1),
   'b8b80000-0000-0000-0000-0000000000f1','TR-DEMO-PAY','Interest', 24657.54, 1);

-- ตรวจผล
select r.repayment_no, r.status, r.principal, r.interest, r.amount
from repayments r where r.id = 'b8b80000-0000-0000-0000-0000000000f4';
-- คาดหวัง: RP-TRPAY-FULL · Draft · 3,000,000 · 24,657.54 · 3,024,657.54
-- หลังกด "ลงบัญชี": TR-DEMO-PAY → Repaid
