-- =====================================================================
-- Seed: Loan amortize demo — ให้เห็น "ชำระแล้วลดต้น-ลดดอก" (ตารางผ่อนลดหลั่น)
--   MA-DEMO-LOANAMZ → CA-DEMO-LOANAMZ (วง Loan) → LOAN-DEMO-AMZ
--   Loan: 1,200,000 · 6%/ปี · 12 งวด · Fix Installment (ค่างวดคงที่ ~103,279/เดือน)
--   → แต่ละงวด: เงินต้นตัดเพิ่มขึ้น · ดอกเบี้ยลดลง · ยอดคงเหลือลดลงเรื่อยๆ
--   มี Drawdown JE (Posted) → สัญญา Active · รองรับ Prepayment (Full + Partial)
--
-- ── วิธีดู "ลดต้น-ลดดอก" ───────────────────────────────────────────────
--   1) เปิด Loan → LOAN-DEMO-AMZ → แท็บ Schedule Calculate
--      เห็นตารางผ่อน: PRINCIPAL (ตัดต้น) เพิ่มขึ้นทุกงวด · INTEREST ลดลง · BALANCE ลดลง
--   2) ทดสอบโปะ: Actions → Prepayment → ใส่ยอดโปะ → เลือก "ลดค่างวด" หรือ "ลดจำนวนงวด"
--      → ระบบคำนวณตารางใหม่ (re-amortize) ดอกงวดหลังลดตามยอดต้นที่ลดลง
--
-- รันซ้ำได้ (ลบตาม business key + id)
-- =====================================================================

delete from je_lines where je_id in
  (select id from journal_entries where source_id in
     (select id from loans where loan_no = 'LOAN-DEMO-AMZ' or id = 'f2f20000-0000-0000-0000-0000000000f1')
   or id = 'f2f20000-0000-0000-0000-0000000000d1');
delete from journal_entries where source_id in
  (select id from loans where loan_no = 'LOAN-DEMO-AMZ' or id = 'f2f20000-0000-0000-0000-0000000000f1')
  or id = 'f2f20000-0000-0000-0000-0000000000d1';
delete from loans where loan_no = 'LOAN-DEMO-AMZ' or id = 'f2f20000-0000-0000-0000-0000000000f1';
delete from credit_agreements where contract_number = 'CA-DEMO-LOANAMZ'
  or id = 'f2f20000-0000-0000-0000-0000000000c1';
delete from ma_subsidiaries where ma_id in
  (select id from master_agreements where ma_name = 'MA-DEMO-LOANAMZ' or id = 'f2f20000-0000-0000-0000-0000000000a1');
delete from credit_agreements where ma_id in
  (select id from master_agreements where ma_name = 'MA-DEMO-LOANAMZ' or id = 'f2f20000-0000-0000-0000-0000000000a1');
delete from master_agreements where ma_name = 'MA-DEMO-LOANAMZ' or id = 'f2f20000-0000-0000-0000-0000000000a1';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('f2f20000-0000-0000-0000-0000000000a1','BBL','MA-DEMO-LOANAMZ','MGC','Approved',
   date '2026-01-01', date '2028-12-31', 50000000, 1200000);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('f2f20000-0000-0000-0000-0000000000a1','MGC',50000000,1200000,0);

-- ② CA (facility Loan)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('f2f20000-0000-0000-0000-0000000000c1','f2f20000-0000-0000-0000-0000000000a1',
   'CA-DEMO-LOANAMZ (วง Loan)', 'CA-DEMO-LOANAMZ', 'MGC',
   (select id from facility_types where code='LOAN' limit 1),
   50000000, 'THB', 'Term Loan', 'BBL', date '2026-01-01', date '2028-12-31', 'Approved',
   '[{"id":"rc-1","type":"Fixed","rate":6,"condition":0,"overlimit":0,"start_date":"2026-05-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512110 ดอกเบี้ยจ่าย-Short term loan from financial"},
     {"id":"ac-3","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"},
     {"id":"ac-4","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb);

-- ③ Loan · Fix Installment · 1,200,000 · 6% · 12 งวด · Active
insert into loans
  (id, loan_no, name, ca_id, finance_institution, principal, amount, annual_rate, effective_rate,
   term_months, start_date, transaction_date, installment_start_date, end_date, payment_freq,
   currency, payment_type, installment, pay_eom, residual_value, include_rv_in_installment,
   allow_prepayment, prepayment_fee_base, status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('f2f20000-0000-0000-0000-0000000000f1','LOAN-DEMO-AMZ','LOAN เดโม — ผ่อนลดต้นลดดอก',
   'f2f20000-0000-0000-0000-0000000000c1','BBL', 1200000, 1200000, 6, 6,
   12, date '2026-05-01', date '2026-05-01', date '2026-05-31', date '2027-05-01', 'monthly',
   'THB', 'Fix Installment / Fix Installment & Step payment', 103279.44, true, 0, true,
   'Yes — รองรับทั้ง Full + Partial', 'Outstanding Principal (หนี้คงเหลือ)',
   'Active', 'seed · ผ่อน Fix Installment 12 งวด → ดูตารางลดต้น-ลดดอก + ทดสอบ Prepayment',
   '[{"id":"rc-1","type":"Fixed","rate":6,"condition":0,"overlimit":0,"start_date":"2026-05-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512110 ดอกเบี้ยจ่าย-Short term loan from financial"},{"id":"ac-3","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"},{"id":"ac-4","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb,
   now(), now());

-- ④ Drawdown JE (LOAN_DRAWDOWN · Posted) — Dr 1001201 / Cr 2142101
insert into journal_entries
  (id, je_number, source_type, source_id, source_period, je_date, description, total_dr, total_cr,
   status, posted_by, posted_at, is_reversal, remark)
values
  ('f2f20000-0000-0000-0000-0000000000d1', next_je_number(), 'LOAN_DRAWDOWN',
   'f2f20000-0000-0000-0000-0000000000f1'::uuid, 0, date '2026-05-01',
   'LOAN-DEMO-AMZ — ลงบัญชีวันเบิกเงิน', 1200000, 1200000,
   'Posted', 'seed', now(), false, 'seed drawdown');
insert into je_lines (je_id, line_no, account_code, account_name, dr, cr, description)
values
  ('f2f20000-0000-0000-0000-0000000000d1', 1, '1001201', 'C/A - BBL#181-3-11063-0', 1200000, 0, 'เงินฝาก (รับเงินกู้)'),
  ('f2f20000-0000-0000-0000-0000000000d1', 2, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 0, 1200000, 'เงินกู้ — Loan drawdown');

-- ⑤ ตรวจผล
select l.loan_no, l.status, l.principal, l.annual_rate, l.term_months, l.payment_type, l.installment
from loans l where l.loan_no = 'LOAN-DEMO-AMZ';
-- คาดหวัง: LOAN-DEMO-AMZ · Active · 1,200,000 · 6 · 12 · Fix Installment · ~103,279.44
-- เปิดแล้วไปแท็บ Schedule Calculate → เห็นต้นตัดเพิ่ม/ดอกลด/คงเหลือลดทุกงวด
