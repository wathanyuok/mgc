-- ============================================================
-- ทดสอบ: ปุ่ม Roll Over ต้อง DISABLE เมื่อ CA MAXIMUM ROLL OVER (TIMES) = 0
--   MA-ROLL0 → CA-ROLL0 (rollover_max_times = 0, ยังไม่มี rollover) → PN-ROLL0 (Active)
--   เปิด PN-ROLL0 → ปุ่ม Roll Over จะกดไม่ได้ (disable) · hover เห็น tooltip
-- รันซ้ำได้
-- ============================================================
delete from promissory_notes where id = 'b0110000-0000-0000-0000-0000000f0001';
delete from credit_agreements where id = 'b0110000-0000-0000-0000-0000000c0001';
delete from ma_subsidiaries where ma_id = 'b0110000-0000-0000-0000-0000000a0001';
delete from master_agreements where id = 'b0110000-0000-0000-0000-0000000a0001';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('b0110000-0000-0000-0000-0000000a0001','BBL','MA-ROLL0-TEST','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('b0110000-0000-0000-0000-0000000a0001','MGC',50000000,0,0);

-- ② CA — MAXIMUM ROLL OVER (TIMES) = 0 (ห้าม roll over) · ยังไม่มี rollover
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status,
   rollover_max_days, rollover_max_times, rate_cards, acct_cards)
values
  ('b0110000-0000-0000-0000-0000000c0001','b0110000-0000-0000-0000-0000000a0001',
   'CA-ROLL0-TEST (วง P/N · max roll over = 0)', 'CA-ROLL0-TEST', 'MGC',
   (select id from facility_types where code='PN' limit 1),
   50000000, 'THB', 'Revolving', 'BBL', date '2026-01-01', date '2027-12-31', 'Approved',
   90, 0,
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"}]'::jsonb);

-- ③ PN (Active · ยังไม่เคย roll over) → ปุ่ม Roll Over ต้อง disable
insert into promissory_notes
  (id, name, pn_number, ca_id, facility_type_id, finance_institution,
   transaction_date, maturity_date, term_days, amount, currency, effective_rate,
   status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('b0110000-0000-0000-0000-0000000f0001','PN-ROLL0-TEST','PN-ROLL0-001',
   'b0110000-0000-0000-0000-0000000c0001',
   (select id from facility_types where code='PN' limit 1), 'BBL',
   current_date - 30, current_date + 60, 90, 3000000, 'THB', 8,
   'Active', 'seed · ทดสอบปุ่ม Roll Over disable (CA max roll over = 0)',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"}]'::jsonb,
   now(), now());

-- ตรวจผล
select p.pn_number, p.status, c.ca_name, c.rollover_max_times
from promissory_notes p join credit_agreements c on c.id = p.ca_id
where p.id = 'b0110000-0000-0000-0000-0000000f0001';
