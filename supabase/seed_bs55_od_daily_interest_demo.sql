-- ============================================================
-- Seed: BS-55 · O/D ดึงรายการจากใบแจ้งยอดมาคิดดอกเบี้ยรายวัน
--
--   OD-BS55 · BANK REFERENCE (Account No) = 1405500055 · วงเงิน 2,000,000 · อัตรา 7.25%
--   Bank Statement 2026-08 (account_no เดียวกัน) · 6 รายการ ยอดเปลี่ยนรายวัน
--
-- ── วิธีทดสอบ BS-55 ─────────────────────────────────────────────
--   1. เปิดสัญญา O/D "OD-BS55"
--   2. แท็บ Bank Transaction → แท็บย่อย Daily Transaction
--        → เห็นรายการจากใบแจ้งยอด เป็นยอดรายวัน + คอลัมน์ Interest Rate + ดอกเบี้ยรายวัน
--   3. แท็บย่อย Summary Transaction → ยอดดอกเบี้ยรวมรายเดือน
--      (อัตราดอกเบี้ยตั้งไว้แล้วที่แท็บ Interest — 7.25% · ไม่ต้องกรอกเพิ่ม)
--
-- รันซ้ำได้ (idempotent) · ใช้ตารางเดิมทั้งหมด (ไม่ต้อง migration)
-- ============================================================

-- cleanup
delete from bank_statement_lines where statement_id = 'eeee0855-0000-0000-0000-000000000f55';
delete from bank_statements  where id = 'eeee0855-0000-0000-0000-000000000f55'
   or (account_no = '1405500055' and statement_name like 'BBL OD BS55%');
delete from overdrafts          where id = 'eeee0855-0000-0000-0000-0000000a0055' or od_no = 'OD-BS55';
delete from credit_agreements   where id = 'eeee0855-0000-0000-0000-0000000000c5' or contract_number = 'CA-BS55-DEMO';
delete from ma_subsidiaries     where ma_id = 'eeee0855-0000-0000-0000-0000000000a5';
delete from master_agreements   where id = 'eeee0855-0000-0000-0000-0000000000a5' or ma_name = 'MA-BS55-DEMO';

-- ① MA + allocation
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('eeee0855-0000-0000-0000-0000000000a5','BBL','MA-BS55-DEMO','MGC','Approved',
   date '2026-06-01', date '2027-05-31', 2000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('eeee0855-0000-0000-0000-0000000000a5','MGC',2000000,0,0);

-- ② CA (OD)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('eeee0855-0000-0000-0000-0000000000c5','eeee0855-0000-0000-0000-0000000000a5',
   'CA-BS55-DEMO (วงเงิน OD 2 ล้าน)', 'CA-BS55-DEMO', 'MGC',
   (select id from facility_types where code='OD' limit 1),
   2000000, 'THB', 'Revolving', 'BBL',
   date '2026-06-01', date '2027-05-31', 'Approved',
   '[{"id":"rc-1","type":"Fixed","rate":7.25,"condition":0,"overlimit":7.25,"start_date":"2026-06-01"}]'::jsonb,
   '[{"id":"ac-1","type":"CASH / BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"},
     {"id":"ac-2","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512108 ดอกเบี้ยจ่าย-Bank Overdraft"}]'::jsonb);

-- ③ OD (Active) — account_no ตรงกับใบแจ้งยอด · อัตรา 7.25% (แท็บ Interest)
insert into overdrafts
  (id, od_no, name, ca_id, finance_institution, facility_limit, amount, used_amount,
   interest_rate_id, effective_rate, transaction_date, start_date, end_date, account_no,
   status, rate_cards, acct_cards, rollover_parent_id, remark, created_at, updated_at)
values
  ('eeee0855-0000-0000-0000-0000000a0055','OD-BS55','OD-BS55',
   'eeee0855-0000-0000-0000-0000000000c5','BBL', 2000000, 2000000, 0,
   null, 7.25, date '2026-08-01', date '2026-08-01', date '2027-07-31', '1405500055',
   'Active',
   '[{"id":"rc-1","type":"Fixed","rate":7.25,"condition":0,"overlimit":7.25,"start_date":"2026-06-01"}]'::jsonb,
   '[{"id":"ac-1","type":"CASH / BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"},
     {"id":"ac-2","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512108 ดอกเบี้ยจ่าย-Bank Overdraft"}]'::jsonb,
   null, 'seed · BS-55 · ดึงรายการใบแจ้งยอดมาคิดดอกเบี้ยรายวัน', now(), now());

-- ④ Bank Statement (Active) — account_no ตรงกับ O/D
insert into bank_statements
  (id, finance_institution, account_no, statement_name, statement_period, source, inactive, remark, created_at, updated_at)
values
  ('eeee0855-0000-0000-0000-000000000f55','BBL','1405500055','BBL OD BS55 Statement','2026-08','Manual', false,
   'seed · BS-55 · account ตรงกับ OD-BS55', now(), now());

-- ⑤ Bank Statement Lines — ยอดคงเหลือติดลบ (ใช้ OD) เปลี่ยนรายวัน
insert into bank_statement_lines
  (id, statement_id, tx_date, tx_time, txn_code, description, debit, credit, balance, source, remark, sort_order)
values
  ('eeee0855-0000-0000-0000-00000000e501','eeee0855-0000-0000-0000-000000000f55', date '2026-08-01','09:00','TRANSFER','เบิกใช้ OD', 600000, 0, -600000, 'Manual','', 0),
  ('eeee0855-0000-0000-0000-00000000e502','eeee0855-0000-0000-0000-000000000f55', date '2026-08-05','10:30','TRANSFER','เบิกใช้ OD', 400000, 0, -1000000, 'Manual','', 1),
  ('eeee0855-0000-0000-0000-00000000e503','eeee0855-0000-0000-0000-000000000f55', date '2026-08-10','14:00','ENET','รับเงินเข้า', 0, 300000, -700000, 'Manual','', 2),
  ('eeee0855-0000-0000-0000-00000000e504','eeee0855-0000-0000-0000-000000000f55', date '2026-08-18','09:20','TRANSFER','เบิกใช้ OD', 500000, 0, -1200000, 'Manual','', 3),
  ('eeee0855-0000-0000-0000-00000000e505','eeee0855-0000-0000-0000-000000000f55', date '2026-08-25','16:00','ENET','รับเงินเข้า', 0, 400000, -800000, 'Manual','', 4),
  ('eeee0855-0000-0000-0000-00000000e506','eeee0855-0000-0000-0000-000000000f55', date '2026-08-31','11:00','TRANSFER','เบิกใช้ OD', 200000, 0, -1000000, 'Manual','', 5);

-- ⑥ ตรวจผล
select bs.statement_name, bs.account_no,
       (select count(*) from bank_statement_lines l where l.statement_id = bs.id) as line_count,
       (select od_no from overdrafts o where o.account_no = bs.account_no limit 1) as matched_od
from bank_statements bs where bs.id = 'eeee0855-0000-0000-0000-000000000f55';
