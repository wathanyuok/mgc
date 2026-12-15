-- =====================================================================
-- Seed: ชำระดอกเบี้ยที่เหลือของ T/R ผ่าน Repayment (กดลงบัญชีเอง)
--   MA-DEMO-TRPAY · CA-DEMO-TRPAY (facility T/R · 50M · rate 5%)
--   TR-DEMO-PAY : THB 3,000,000 · Active · มี Drawdown JE posted แล้ว
--   RP-TRPAY-DEMO : ใบตัดชำระ "ดอกเบี้ย" 11,917.81 · status = Draft (รอกดลงบัญชี)
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1. เปิดเมนู Repayment → เปิดใบ "RP-TRPAY-DEMO"
--   2. กดปุ่ม "ลงบัญชี" (create journal) → ระบบออกใบสำคัญชำระดอกเบี้ย
--      JE: Dr 5512110 ดอกเบี้ยจ่าย (หรือ 2197109 ถ้ามีดอกค้างตั้งไว้) / Cr เงินสด-ธนาคาร
--   * ใบนี้ตัดเฉพาะ "ดอกเบี้ย" (ไม่มีเงินต้น) — ใช้เก็บดอกที่เหลือ
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

delete from repayment_lines where repayment_id = 'b8b80000-0000-0000-0000-0000000000e1';
delete from repayments      where id = 'b8b80000-0000-0000-0000-0000000000e1';
delete from journal_entries where source_id = 'b8b80000-0000-0000-0000-0000000000f1'::uuid;
delete from trust_receipts  where tr_no = 'TR-DEMO-PAY';
delete from credit_agreements where contract_number = 'CA-DEMO-TRPAY';
delete from ma_subsidiaries  where ma_id = 'b8b80000-0000-0000-0000-0000000000a1';
delete from master_agreements where id   = 'b8b80000-0000-0000-0000-0000000000a1';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('b8b80000-0000-0000-0000-0000000000a1','BBL','MA-DEMO-TRPAY','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('b8b80000-0000-0000-0000-0000000000a1','MGC',50000000,0,0);

-- ② CA (facility T/R)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('b8b80000-0000-0000-0000-0000000000c1','b8b80000-0000-0000-0000-0000000000a1',
   'CA-DEMO-TRPAY (วง T/R)', 'CA-DEMO-TRPAY', 'MGC',
   (select id from facility_types where code='TR' limit 1),
   50000000, 'THB', 'Revolving', 'BBL', date '2026-01-01', date '2027-12-31', 'Approved',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY ACCOUNT","gl":"1151101 สินค้าคงเหลือ-ยานพาหนะ"},
     {"id":"ac-2","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512110 ดอกเบี้ยจ่าย-Short term loan from financial"},
     {"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"}]'::jsonb);

-- ③ T/R · Active · มี Drawdown JE posted
insert into trust_receipts
  (id, tr_no, name, ca_id, finance_institution, supplier, invoice_no, invoice_date,
   due_date, transaction_date, maturity_date, term_days, amount, amount_foreign,
   currency, effective_rate, status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('b8b80000-0000-0000-0000-0000000000f1','TR-DEMO-PAY','TR เดโม — ชำระดอกเบี้ยที่เหลือ',
   'b8b80000-0000-0000-0000-0000000000c1','BBL','ผู้ขายในประเทศ จำกัด','INV-TRPAY-001', current_date - 75,
   current_date - 15, current_date - 75, current_date - 15, 60, 3000000, null,
   'THB', 5, 'Active',
   'seed · Active + drawdown posted → เปิดใบ RP-TRPAY-DEMO แล้วกดลงบัญชี ตัดดอกเบี้ย',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY ACCOUNT","gl":"1151101 สินค้าคงเหลือ-ยานพาหนะ"},{"id":"ac-2","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512110 ดอกเบี้ยจ่าย-Short term loan from financial"},{"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"}]'::jsonb,
   now(), now());

-- ④ Drawdown JE (TR_DRAWDOWN · Posted)
insert into journal_entries
  (id, je_number, source_type, source_id, source_period, je_date, description, total_dr, total_cr,
   status, posted_by, posted_at, is_reversal, remark)
values
  ('b8b80000-0000-0000-0000-0000000000d1', next_je_number(), 'TR_DRAWDOWN',
   'b8b80000-0000-0000-0000-0000000000f1'::uuid, 0, current_date - 75,
   'TR-DEMO-PAY — ลงบัญชีวันเบิกเงิน', 3000000, 3000000,
   'Posted', 'seed', now(), false, 'seed drawdown');
insert into je_lines (je_id, line_no, account_code, account_name, dr, cr, description)
values
  ('b8b80000-0000-0000-0000-0000000000d1', 1, '1151101', 'สินค้าคงเหลือ-ยานพาหนะ', 3000000, 0, 'Inventory on T/R drawdown'),
  ('b8b80000-0000-0000-0000-0000000000d1', 2, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 0, 3000000, 'Short-term loan — T/R');

-- ⑤ ใบ Repayment (Draft) ตัดเฉพาะ "ดอกเบี้ย" — รอกด "ลงบัญชี" เอง
insert into repayments
  (id, repayment_no, facility_type_id, facility_id, pay_date, amount, principal, interest,
   fee, vat, wht, penalty, channel, payment_type, reference_no, remark, status, created_at, updated_at)
values
  ('b8b80000-0000-0000-0000-0000000000e1','RP-TRPAY-DEMO',
   (select id from facility_types where code='TR' limit 1),'b8b80000-0000-0000-0000-0000000000f1',
   current_date - 15, 11917.81, 0, 11917.81,
   0, 0, 0, 0, 'Bank Statement', null, 'INV-TRPAY-001',
   'seed · ตัดเฉพาะดอกเบี้ย 11,917.81 → เปิดใบนี้แล้วกด "ลงบัญชี"',
   'Draft', now(), now());
insert into repayment_lines
  (id, repayment_id, facility_type, facility_type_id, facility_id, contract_label, category, amount, sort_order)
values
  ('b8b80000-0000-0000-0000-0000000000e2','b8b80000-0000-0000-0000-0000000000e1','TR',
   (select id from facility_types where code='TR' limit 1),
   'b8b80000-0000-0000-0000-0000000000f1','TR-DEMO-PAY','Interest', 11917.81, 0);

-- ⑥ ตรวจผล
select r.repayment_no, r.status, r.principal, r.interest, r.amount,
       (select count(*) from repayment_lines l where l.repayment_id = r.id) as lines
from repayments r where r.id = 'b8b80000-0000-0000-0000-0000000000e1';
-- คาดหวัง: RP-TRPAY-DEMO · Draft · 0 · 11,917.81 · 11,917.81 · 1 บรรทัด
