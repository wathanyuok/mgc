-- =====================================================================
-- Seed: ตัดชำระ "ดอกเบี้ย" ของ TR-DEMO-PRIN (จ่ายเงินต้นไปแล้ว)
--   *** ต้องรัน seed_tr_repay_principal_demo.sql มาก่อน (มี TR-DEMO-PRIN) ***
--   facility = TR-DEMO-PRIN (c9c9...f1) · จ่ายต้น 3,000,000 ไปแล้ว
--   ใบนี้ตัดเฉพาะ "ดอกเบี้ย" 24,657.54 → ครบต้น+ดอก → T/R = Repaid (กฎใหม่)
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1. เปิดเมนู Repayment → เปิดใบ "RP-TRPRIN-INT"
--   2. กด "ลงบัญชี" → JE ดอกเบี้ย: Dr 5512110/2197109 / Cr เงินสด-ธนาคาร
--   3. ครบทั้งต้น+ดอก → T/R-DEMO-PRIN เปลี่ยนเป็น "Repaid"
--   * ดอกเบี้ยรวม 24,657.54 = 3,000,000 × 5% × 60/365
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

delete from repayment_lines where repayment_id = 'c9c90000-0000-0000-0000-0000000000e3';
delete from repayments      where id = 'c9c90000-0000-0000-0000-0000000000e3';

-- ใบ Repayment (Draft) ตัดเฉพาะ "ดอกเบี้ย" ของ TR-DEMO-PRIN
insert into repayments
  (id, repayment_no, facility_type_id, facility_id, pay_date, amount, principal, interest,
   fee, vat, wht, penalty, channel, payment_type, reference_no, remark, status, created_at, updated_at)
values
  ('c9c90000-0000-0000-0000-0000000000e3','RP-TRPRIN-INT',
   (select id from facility_types where code='TR' limit 1),'c9c90000-0000-0000-0000-0000000000f1',
   current_date - 15, 24657.54, 0, 24657.54,
   0, 0, 0, 0, 'Bank Statement', null, 'INV-TRPRIN-INT',
   'seed · ตัดเฉพาะดอกเบี้ย 24,657.54 (ต้นจ่ายไปแล้ว) → ครบต้น+ดอก → Repaid',
   'Draft', now(), now());
insert into repayment_lines
  (id, repayment_id, facility_type, facility_type_id, facility_id, contract_label, category, amount, sort_order)
values
  ('c9c90000-0000-0000-0000-0000000000e4','c9c90000-0000-0000-0000-0000000000e3','TR',
   (select id from facility_types where code='TR' limit 1),
   'c9c90000-0000-0000-0000-0000000000f1','TR-DEMO-PRIN','Interest', 24657.54, 0);

-- ตรวจผล
select r.repayment_no, r.status, r.principal, r.interest, r.amount
from repayments r where r.id = 'c9c90000-0000-0000-0000-0000000000e3';
-- คาดหวัง: RP-TRPRIN-INT · Draft · 0 · 24,657.54 · 24,657.54
-- หลังกด "ลงบัญชี": TR-DEMO-PRIN → Repaid (ครบต้น+ดอก)
