-- =====================================================================
-- Seed: ทดสอบ Modify Loan Condition (Close & Reopen) + จัดการดอกเบี้ยค้าง 3 แบบ
--   LN-MODIFY-TEST : Loan 1,000,000 · 6.52%/ปี · 12 งวด · Fix Installment
--     เริ่ม 26/02/2026 · pay EOM · ไม่มีการชำระเลย → มีงวดค้าง ~9 งวด → เกิด "ดอกเบี้ยค้าง"
--
--   เปิดสัญญา → Actions → Modify Loan Condition จะเห็น:
--     เงินต้นคงเหลือ 1,000,000 · ดอกเบี้ยค้าง (ก่อน discount) ~5x,xxx · discount 50%
--     แล้วเลือกวิธีจัดการดอกค้าง 3 แบบ:
--
--   ┌ Option ────────────┬ ดอกค้าง (หลัง discount) ไปไหน ─────────────┬ principal ใบใหม่ ┐
--   │ 1 จ่าย Full         │ จ่ายเงินสด → ลง JE · ไม่ขึ้นใบใหม่          │ 1,000,000        │
--   │ 2 ผ่อนแยก           │ สร้างสัญญาใหม่แยก  LN-MODIFY-TEST-ACC      │ 1,000,000        │
--   │ 3 รวมเงินต้น        │ รวมเข้า principal ใบใหม่                    │ 1,000,000 + ดอกค้าง│
--   └────────────────────┴───────────────────────────────────────────┴──────────────────┘
--   (หลัง Proceed แบบ 2 → ไปหน้า Loan list เห็นใบ -ACC โผล่เพิ่ม)
--
-- รันซ้ำได้
-- =====================================================================

delete from je_lines where je_id in
  (select id from journal_entries where source_id in
     (select id from loans where loan_no like 'LN-MODIFY-TEST%')
   or id = 'c1c10000-0000-0000-0000-0000000000d1');
delete from journal_entries where source_id in
  (select id from loans where loan_no like 'LN-MODIFY-TEST%')
  or id = 'c1c10000-0000-0000-0000-0000000000d1';
delete from loans where loan_no like 'LN-MODIFY-TEST%';
delete from credit_agreements where contract_number = 'CA-MODIFY-TEST'
  or id = 'c1c10000-0000-0000-0000-0000000000c1';
delete from ma_subsidiaries where ma_id = 'c1c10000-0000-0000-0000-0000000000a1';
delete from master_agreements where ma_name = 'MA-MODIFY-TEST' or id = 'c1c10000-0000-0000-0000-0000000000a1';

-- ① MA + ② CA (วง Loan)
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('c1c10000-0000-0000-0000-0000000000a1','KBANK','MA-MODIFY-TEST','MGC','Approved',
   date '2026-01-01', date '2028-12-31', 50000000, 1000000);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('c1c10000-0000-0000-0000-0000000000a1','MGC',50000000,1000000,0);

insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('c1c10000-0000-0000-0000-0000000000c1','c1c10000-0000-0000-0000-0000000000a1',
   'CA-MODIFY-TEST (วง Loan · KBANK)','CA-MODIFY-TEST','MGC',
   (select id from facility_types where code='LOAN' limit 1),
   50000000,'THB','Non-Revolving','KBANK', date '2026-01-01', date '2028-12-31','Approved',
   '[{"id":"rc-1","type":"MLR","rate":6.52,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[]'::jsonb);

-- ③ Loan 1,000,000 · เริ่ม 9 เดือนก่อน · ไม่มีการชำระ → มีงวดค้าง → เกิดดอกเบี้ยค้าง
insert into loans
  (id, loan_no, name, ca_id, finance_institution, principal, amount, annual_rate, effective_rate,
   term_months, start_date, transaction_date, installment_start_date, end_date, payment_freq,
   currency, payment_type, installment, pay_eom, residual_value, include_rv_in_installment,
   allow_prepayment, prepayment_fee_base, status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('c1c10000-0000-0000-0000-0000000000f1','LN-MODIFY-TEST','LOAN ทดสอบ Modify + ดอกเบี้ยค้าง',
   'c1c10000-0000-0000-0000-0000000000c1','KBANK', 1000000, 1000000, 6.52, 6.52,
   12, date '2026-02-26', date '2026-02-26', date '2026-02-26', date '2027-02-26', 'monthly',
   'THB', 'Fix installment', 86305.62, true, 0, true,
   'Yes — รองรับทั้ง Full + Partial', 'Outstanding Principal (หนี้คงเหลือ)',
   'Active', 'seed · ไม่มีการชำระ → งวดค้าง ~9 งวด → ใช้ทดสอบ Modify จัดการดอกค้าง 3 แบบ',
   '[{"id":"rc-1","type":"MLR","rate":6.52,"condition":0,"overlimit":0,"start_date":"2026-02-26"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512110 ดอกเบี้ยจ่าย-Short term loan from financial"},
     {"id":"ac-3","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"},
     {"id":"ac-4","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb,
   now(), now());

-- ④ Drawdown JE (Posted) → สัญญา Active จริง
insert into journal_entries
  (id, je_number, source_type, source_id, source_period, je_date, description, total_dr, total_cr,
   status, posted_by, posted_at, is_reversal, remark)
values
  ('c1c10000-0000-0000-0000-0000000000d1', next_je_number(), 'LOAN_DRAWDOWN',
   'c1c10000-0000-0000-0000-0000000000f1'::uuid, 0, date '2026-02-26',
   'LN-MODIFY-TEST — ลงบัญชีวันเบิกเงิน', 1000000, 1000000,
   'Posted', 'seed', now(), false, 'seed drawdown');
insert into je_lines (je_id, line_no, account_code, account_name, dr, cr, description) values
  ('c1c10000-0000-0000-0000-0000000000d1', 1, '1001201', 'C/A - BBL#181-3-11063-0',       1000000, 0, 'รับเงินกู้ — LN-MODIFY-TEST'),
  ('c1c10000-0000-0000-0000-0000000000d1', 2, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน',       0, 1000000, 'ตั้งหนี้เงินกู้ — LN-MODIFY-TEST');

-- ⑤ ตรวจผล
select loan_no, status, principal, annual_rate, term_months, start_date, pay_eom
from loans where loan_no = 'LN-MODIFY-TEST';
-- คาดหวัง: Active · 1,000,000 · 6.52% · 12 งวด · เริ่ม 2026-02-26 · ไม่มีการชำระ → มีดอกค้างให้ Modify
