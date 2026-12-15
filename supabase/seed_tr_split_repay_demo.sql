-- =====================================================================
-- Seed: 1 TR + 2 ใบ Repayment แยก (จ่ายเงินต้น / จ่ายดอกเบี้ย คนละใบ)
--   MA-DEMO-SPLIT · CA-DEMO-SPLIT (facility T/R · 50M · rate 5%)
--   TR-DEMO-SPLIT : THB 3,000,000 · 60 วัน · Active · มี Drawdown JE posted
--   RP-SPLIT-PRIN : จ่ายเงินต้น 3,000,000      (Draft)
--   RP-SPLIT-INT  : จ่ายดอกเบี้ย 24,657.54     (Draft)
--
-- ── วิธีทดสอบ (กฎใหม่: ปิด Repaid เมื่อครบต้น+ดอก) ───────────────────
--   1. เมนู Repayment → เปิด "RP-SPLIT-PRIN" → กด "ลงบัญชี"
--        → TR ยัง "Active" (จ่ายแค่ต้น ยังไม่ครบ)
--   2. เปิด "RP-SPLIT-INT" → กด "ลงบัญชี"
--        → ครบต้น+ดอก → TR เปลี่ยนเป็น "Repaid"
--   * ดอก 24,657.54 = 3,000,000 × 5% × 60/365
--   *** ต้องกด "ลงบัญชี" ทั้งสองใบ — แค่รัน seed ยังไม่ปิดสัญญา ***
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

delete from repayment_lines where repayment_id in (
  'e1e10000-0000-0000-0000-0000000000b1', 'e1e10000-0000-0000-0000-0000000000b2');
delete from repayments where id in (
  'e1e10000-0000-0000-0000-0000000000b1', 'e1e10000-0000-0000-0000-0000000000b2');
delete from journal_entries where source_id = 'e1e10000-0000-0000-0000-0000000000f1'::uuid;
delete from installment_schedules where facility_id = 'e1e10000-0000-0000-0000-0000000000f1';
delete from trust_receipts  where tr_no = 'TR-DEMO-SPLIT';
delete from credit_agreements where contract_number = 'CA-DEMO-SPLIT';
delete from ma_subsidiaries  where ma_id = 'e1e10000-0000-0000-0000-0000000000a1';
delete from master_agreements where id   = 'e1e10000-0000-0000-0000-0000000000a1';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('e1e10000-0000-0000-0000-0000000000a1','BBL','MA-DEMO-SPLIT','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('e1e10000-0000-0000-0000-0000000000a1','MGC',50000000,0,0);

-- ② CA (facility T/R · rate 5%)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('e1e10000-0000-0000-0000-0000000000c1','e1e10000-0000-0000-0000-0000000000a1',
   'CA-DEMO-SPLIT (วง T/R)', 'CA-DEMO-SPLIT', 'MGC',
   (select id from facility_types where code='TR' limit 1),
   50000000, 'THB', 'Revolving', 'BBL', date '2026-01-01', date '2027-12-31', 'Approved',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY ACCOUNT","gl":"1151101 สินค้าคงเหลือ-ยานพาหนะ"},
     {"id":"ac-2","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512110 ดอกเบี้ยจ่าย-Short term loan from financial"},
     {"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"}]'::jsonb);

-- ③ T/R · Active · 3,000,000 · 60 วัน · มี Drawdown JE posted
insert into trust_receipts
  (id, tr_no, name, ca_id, finance_institution, supplier, invoice_no, invoice_date,
   due_date, transaction_date, maturity_date, term_days, amount, amount_foreign,
   currency, effective_rate, status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('e1e10000-0000-0000-0000-0000000000f1','TR-DEMO-SPLIT','TR เดโม — จ่ายต้น/ดอก แยกใบ',
   'e1e10000-0000-0000-0000-0000000000c1','BBL','ผู้ขายในประเทศ จำกัด','INV-SPLIT-001', current_date - 75,
   current_date - 15, current_date - 75, current_date - 15, 60, 3000000, null,
   'THB', 5, 'Active',
   'seed · จ่ายต้น (RP-SPLIT-PRIN) + ดอก (RP-SPLIT-INT) แยกใบ → ครบทั้งคู่ = Repaid',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY ACCOUNT","gl":"1151101 สินค้าคงเหลือ-ยานพาหนะ"},{"id":"ac-2","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512110 ดอกเบี้ยจ่าย-Short term loan from financial"},{"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"}]'::jsonb,
   now(), now());

-- ④ Drawdown JE (TR_DRAWDOWN · Posted)
insert into journal_entries
  (id, je_number, source_type, source_id, source_period, je_date, description, total_dr, total_cr,
   status, posted_by, posted_at, is_reversal, remark)
values
  ('e1e10000-0000-0000-0000-0000000000d1', next_je_number(), 'TR_DRAWDOWN',
   'e1e10000-0000-0000-0000-0000000000f1'::uuid, 0, current_date - 75,
   'TR-DEMO-SPLIT — ลงบัญชีวันเบิกเงิน', 3000000, 3000000,
   'Posted', 'seed', now(), false, 'seed drawdown');
insert into je_lines (je_id, line_no, account_code, account_name, dr, cr, description)
values
  ('e1e10000-0000-0000-0000-0000000000d1', 1, '1151101', 'สินค้าคงเหลือ-ยานพาหนะ', 3000000, 0, 'Inventory on T/R drawdown'),
  ('e1e10000-0000-0000-0000-0000000000d1', 2, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 0, 3000000, 'Short-term loan — T/R');

-- ⑤ ใบ Repayment A — เงินต้น 3,000,000 (Draft)
insert into repayments
  (id, repayment_no, facility_type_id, facility_id, pay_date, amount, principal, interest,
   fee, vat, wht, penalty, channel, payment_type, reference_no, remark, status, created_at, updated_at)
values
  ('e1e10000-0000-0000-0000-0000000000b1','RP-SPLIT-PRIN',
   (select id from facility_types where code='TR' limit 1),'e1e10000-0000-0000-0000-0000000000f1',
   current_date - 15, 3000000, 3000000, 0,
   0, 0, 0, 0, 'Bank Statement', null, 'INV-SPLIT-PRIN',
   'seed · ใบจ่ายเงินต้น 3,000,000',
   'Draft', now(), now());
insert into repayment_lines
  (id, repayment_id, facility_type, facility_type_id, facility_id, contract_label, category, amount, sort_order)
values
  ('e1e10000-0000-0000-0000-0000000000b3','e1e10000-0000-0000-0000-0000000000b1','TR',
   (select id from facility_types where code='TR' limit 1),
   'e1e10000-0000-0000-0000-0000000000f1','TR-DEMO-SPLIT','Principal', 3000000, 0);

-- ⑥ ใบ Repayment B — ดอกเบี้ย 24,657.54 (Draft)
insert into repayments
  (id, repayment_no, facility_type_id, facility_id, pay_date, amount, principal, interest,
   fee, vat, wht, penalty, channel, payment_type, reference_no, remark, status, created_at, updated_at)
values
  ('e1e10000-0000-0000-0000-0000000000b2','RP-SPLIT-INT',
   (select id from facility_types where code='TR' limit 1),'e1e10000-0000-0000-0000-0000000000f1',
   current_date - 15, 24657.54, 0, 24657.54,
   0, 0, 0, 0, 'Bank Statement', null, 'INV-SPLIT-INT',
   'seed · ใบจ่ายดอกเบี้ย 24,657.54',
   'Draft', now(), now());
insert into repayment_lines
  (id, repayment_id, facility_type, facility_type_id, facility_id, contract_label, category, amount, sort_order)
values
  ('e1e10000-0000-0000-0000-0000000000b4','e1e10000-0000-0000-0000-0000000000b2','TR',
   (select id from facility_types where code='TR' limit 1),
   'e1e10000-0000-0000-0000-0000000000f1','TR-DEMO-SPLIT','Interest', 24657.54, 0);

-- ⑦ ตรวจผล
select r.repayment_no, r.status, r.principal, r.interest, r.amount
from repayments r
where r.id in ('e1e10000-0000-0000-0000-0000000000b1','e1e10000-0000-0000-0000-0000000000b2')
order by r.repayment_no;
-- คาดหวัง: RP-SPLIT-INT · Draft · 0 · 24,657.54 · 24,657.54
--          RP-SPLIT-PRIN · Draft · 3,000,000 · 0 · 3,000,000
