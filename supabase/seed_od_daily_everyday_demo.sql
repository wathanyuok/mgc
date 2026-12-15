-- ============================================================
-- Seed: OD — Bank Statement มีรายการทุกวัน (ดู Daily ครบทั้ง 2 ตาราง)
--
--   OD-DEMO-DAILY · account_no 1403099999 · วงเงิน 2,000,000 · อัตรา 7.25%
--   Bank Statement 2026-08 · มีรายการ "ทุกวัน" 01/08–10/08 (10 วัน) · ยอดเปลี่ยนทุกวัน
--
--   ผลที่เห็น:
--     • แท็บ Bank Transaction → มีรายการครบทั้ง 10 วัน
--     • แท็บ Schedule Calculate → Daily → รายวัน (DAYS=1 ทุกแถว) · ดอกเดินทุกวันตามยอดคงเหลือ
--
-- รันซ้ำได้ · ใช้ตารางเดิมทั้งหมด (ไม่ต้อง migration)
-- ============================================================

delete from bank_statement_lines where statement_id = 'eeee0808-0000-0000-0000-000000000f01';
delete from bank_statements where id = 'eeee0808-0000-0000-0000-000000000f01'
   or (account_no = '1403099999' and statement_name like 'BBL OD Daily%');
delete from overdrafts where id = 'eeee0808-0000-0000-0000-00000000a001' or od_no = 'OD-DEMO-DAILY';
delete from credit_agreements where id = 'eeee0808-0000-0000-0000-0000000000c1' or contract_number = 'CA-ODDAILY-DEMO';
delete from ma_subsidiaries where ma_id = 'eeee0808-0000-0000-0000-0000000000a1';
delete from master_agreements where id = 'eeee0808-0000-0000-0000-0000000000a1' or ma_name = 'MA-ODDAILY-DEMO';

-- ① MA + allocation
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('eeee0808-0000-0000-0000-0000000000a1','BBL','MA-ODDAILY-DEMO','MGC','Approved',
   date '2026-06-01', date '2027-05-31', 2000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('eeee0808-0000-0000-0000-0000000000a1','MGC',2000000,0,0);

-- ② CA (OD)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('eeee0808-0000-0000-0000-0000000000c1','eeee0808-0000-0000-0000-0000000000a1',
   'CA-ODDAILY-DEMO (วงเงิน OD 2 ล้าน)', 'CA-ODDAILY-DEMO', 'MGC',
   (select id from facility_types where code='OD' limit 1),
   2000000, 'THB', 'Revolving', 'BBL',
   date '2026-06-01', date '2027-05-31', 'Approved',
   '[{"id":"rc-1","type":"Fixed","rate":7.25,"condition":0,"overlimit":7.25,"start_date":"2026-06-01"}]'::jsonb,
   '[{"id":"ac-1","type":"CASH / BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"},
     {"id":"ac-2","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512108 ดอกเบี้ยจ่าย-Bank Overdraft"}]'::jsonb);

-- ③ OD (Active)
insert into overdrafts
  (id, od_no, name, ca_id, finance_institution, facility_limit, amount, used_amount,
   interest_rate_id, effective_rate, transaction_date, start_date, end_date, account_no,
   status, rate_cards, acct_cards, rollover_parent_id, remark, created_at, updated_at)
values
  ('eeee0808-0000-0000-0000-00000000a001','OD-DEMO-DAILY','OD-DEMO-DAILY',
   'eeee0808-0000-0000-0000-0000000000c1','BBL', 2000000, 2000000, 0,
   null, 7.25, date '2026-08-01', date '2026-08-01', date '2027-07-31', '1403099999',
   'Active',
   '[{"id":"rc-1","type":"Fixed","rate":7.25,"condition":0,"overlimit":7.25,"start_date":"2026-06-01"}]'::jsonb,
   '[{"id":"ac-1","type":"CASH / BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"},
     {"id":"ac-2","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512108 ดอกเบี้ยจ่าย-Bank Overdraft"}]'::jsonb,
   null, 'seed OD รายการทุกวัน 01/08–10/08 · ดู Daily ครบ', now(), now());

-- ④ Bank Statement (Active)
insert into bank_statements
  (id, finance_institution, account_no, statement_name, statement_period, source, inactive, remark, created_at, updated_at)
values
  ('eeee0808-0000-0000-0000-000000000f01','BBL','1403099999','BBL OD Daily Statement','2026-08','Manual', false,
   'seed · มีรายการทุกวัน 01/08–10/08', now(), now());

-- ⑤ Bank Statement Lines — ทุกวัน 01/08–10/08 (ยอดคงเหลือเปลี่ยนทุกวัน)
insert into bank_statement_lines
  (id, statement_id, tx_date, tx_time, txn_code, description, debit, credit, balance, source, remark, sort_order)
values
  ('eeee0808-0000-0000-0000-00000000e001','eeee0808-0000-0000-0000-000000000f01', date '2026-08-01','09:00','TRANSFER','เบิกใช้ OD', 500000, 0, -500000, 'Manual','', 0),
  ('eeee0808-0000-0000-0000-00000000e002','eeee0808-0000-0000-0000-000000000f01', date '2026-08-02','09:10','TRANSFER','เบิกใช้ OD', 100000, 0, -600000, 'Manual','', 1),
  ('eeee0808-0000-0000-0000-00000000e003','eeee0808-0000-0000-0000-000000000f01', date '2026-08-03','09:20','TRANSFER','เบิกใช้ OD', 150000, 0, -750000, 'Manual','', 2),
  ('eeee0808-0000-0000-0000-00000000e004','eeee0808-0000-0000-0000-000000000f01', date '2026-08-04','14:00','ENET','รับเงินเข้า', 0, 50000, -700000, 'Manual','', 3),
  ('eeee0808-0000-0000-0000-00000000e005','eeee0808-0000-0000-0000-000000000f01', date '2026-08-05','10:30','TRANSFER','เบิกใช้ OD', 200000, 0, -900000, 'Manual','', 4),
  ('eeee0808-0000-0000-0000-00000000e006','eeee0808-0000-0000-0000-000000000f01', date '2026-08-06','11:00','TRANSFER','เบิกใช้ OD', 100000, 0, -1000000, 'Manual','', 5),
  ('eeee0808-0000-0000-0000-00000000e007','eeee0808-0000-0000-0000-000000000f01', date '2026-08-07','15:00','ENET','รับเงินเข้า', 0, 300000, -700000, 'Manual','', 6),
  ('eeee0808-0000-0000-0000-00000000e008','eeee0808-0000-0000-0000-000000000f01', date '2026-08-08','09:45','TRANSFER','เบิกใช้ OD', 250000, 0, -950000, 'Manual','', 7),
  ('eeee0808-0000-0000-0000-00000000e009','eeee0808-0000-0000-0000-000000000f01', date '2026-08-09','16:00','ENET','รับเงินเข้า', 0, 150000, -800000, 'Manual','', 8),
  ('eeee0808-0000-0000-0000-00000000e010','eeee0808-0000-0000-0000-000000000f01', date '2026-08-10','10:00','TRANSFER','เบิกใช้ OD', 200000, 0, -1000000, 'Manual','', 9);

-- ⑥ ตรวจผล — 10 รายการ ครบทุกวัน
select bs.statement_name,
       (select count(*) from bank_statement_lines l where l.statement_id = bs.id) as line_count,
       (select min(tx_date) from bank_statement_lines l where l.statement_id = bs.id) as first_day,
       (select max(tx_date) from bank_statement_lines l where l.statement_id = bs.id) as last_day
from bank_statements bs where bs.id = 'eeee0808-0000-0000-0000-000000000f01';
