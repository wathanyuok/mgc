-- =====================================================================
-- Seed: ตัดชำระ "ดอกเบี้ย" ของ TR-DEMO-PAY (b8b8...f1)
--   *** ต้องรัน seed_tr_repay_interest_demo.sql มาก่อน (มี TR-DEMO-PAY) ***
--   ใบนี้ตัดเฉพาะ "ดอกเบี้ย" เต็มจำนวน 24,657.54
--
--   ⚠️ หมายเหตุ (กฎใหม่ payoffBy='total'):
--      TR-DEMO-PAY จะ "ยังไม่ Repaid" ถ้าจ่ายแค่ดอก เพราะเงินต้น 3,000,000 ยังไม่จ่าย
--      ต้องจ่ายครบทั้งต้น+ดอก สัญญาถึงจะปิด Repaid
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1. เปิดเมนู Repayment → เปิดใบ "RP-TRPAY-INT" → กด "ลงบัญชี"
--      JE ดอกเบี้ย: Dr 5512110/2197109 / Cr เงินสด-ธนาคาร · 24,657.54
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

delete from repayment_lines where repayment_id = 'b8b80000-0000-0000-0000-0000000000f2';
delete from repayments      where id = 'b8b80000-0000-0000-0000-0000000000f2';

insert into repayments
  (id, repayment_no, facility_type_id, facility_id, pay_date, amount, principal, interest,
   fee, vat, wht, penalty, channel, payment_type, reference_no, remark, status, created_at, updated_at)
values
  ('b8b80000-0000-0000-0000-0000000000f2','RP-TRPAY-INT',
   (select id from facility_types where code='TR' limit 1),'b8b80000-0000-0000-0000-0000000000f1',
   current_date - 15, 24657.54, 0, 24657.54,
   0, 0, 0, 0, 'Bank Statement', null, 'INV-TRPAY-INT',
   'seed · ตัดเฉพาะดอกเบี้ย 24,657.54 ของ TR-DEMO-PAY',
   'Draft', now(), now());
insert into repayment_lines
  (id, repayment_id, facility_type, facility_type_id, facility_id, contract_label, category, amount, sort_order)
values
  ('b8b80000-0000-0000-0000-0000000000f3','b8b80000-0000-0000-0000-0000000000f2','TR',
   (select id from facility_types where code='TR' limit 1),
   'b8b80000-0000-0000-0000-0000000000f1','TR-DEMO-PAY','Interest', 24657.54, 0);

-- ตรวจผล
select r.repayment_no, r.status, r.principal, r.interest, r.amount
from repayments r where r.id = 'b8b80000-0000-0000-0000-0000000000f2';
-- คาดหวัง: RP-TRPAY-INT · Draft · 0 · 24,657.54 · 24,657.54
