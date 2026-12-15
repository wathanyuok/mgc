-- =====================================================================
-- Seed: จำลอง PN ที่ "ไม่มี pn_number" → หน้า Repayment โชว์เป็น UUID
--   ไว้ทดสอบสคริปต์ fix_pn_number_empty.sql ว่าแก้แล้ว UUID หายไหม
--
--   ① PN id = dddd0098-0000-0000-0000-0000000f0098 · pn_number ว่าง · name ว่าง · bank_ref ว่าง
--   ② ใบตัดชำระ RP-DEMO-UUID ผูก PN นี้ · contract_label เก็บเป็น UUID (เท่ากับ facility_id)
--
-- ── วิธีทดสอบ ─────────────────────────────────────────────────────
--   1. เปิดเมนู Repayment → แถว RP-DEMO-UUID คอลัมน์ CONTRACTS จะขึ้น UUID
--        "dddd0098-0000-0000-0000-0000000f0098"
--   2. รันสคริปต์ fix_pn_number_empty.sql
--   3. รีเฟรช → CONTRACTS เปลี่ยนเป็น "PN-DDDD0098" (ไม่เป็น UUID แล้ว)
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- cleanup
delete from repayment_lines where repayment_id = 'dddd0098-0000-0000-0000-00000000r098';
delete from repayments      where id = 'dddd0098-0000-0000-0000-00000000r098' or repayment_no = 'RP-DEMO-UUID';
delete from promissory_notes where id = 'dddd0098-0000-0000-0000-0000000f0098';
delete from credit_agreements where id = 'dddd0098-0000-0000-0000-0000000c0098' or contract_number = 'CA-UUID-DEMO';
delete from ma_subsidiaries   where ma_id = 'dddd0098-0000-0000-0000-0000000a0098';
delete from master_agreements where id = 'dddd0098-0000-0000-0000-0000000a0098' or ma_name = 'MA-UUID-DEMO';

-- ① MA + allocation
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('dddd0098-0000-0000-0000-0000000a0098','SCB','MA-UUID-DEMO','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('dddd0098-0000-0000-0000-0000000a0098','MGC',50000000,0,0);

-- ② CA (วง P/N)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('dddd0098-0000-0000-0000-0000000c0098','dddd0098-0000-0000-0000-0000000a0098',
   'CA-UUID-DEMO (วง P/N)', 'CA-UUID-DEMO', 'MGC',
   (select id from facility_types where code='PN' limit 1),
   50000000, 'THB', 'Revolving', 'SCB', date '2026-01-01', date '2027-12-31', 'Approved',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"}]'::jsonb);

-- ③ PN ตัวมีปัญหา — pn_number ว่าง · name ว่าง · bank_ref ว่าง → หน้า list จะโชว์ UUID
insert into promissory_notes
  (id, name, pn_number, ca_id, facility_type_id, finance_institution,
   transaction_date, maturity_date, term_days, amount, currency, effective_rate,
   status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('dddd0098-0000-0000-0000-0000000f0098','','',
   'dddd0098-0000-0000-0000-0000000c0098',
   (select id from facility_types where code='PN' limit 1), 'SCB',
   current_date - 30, current_date + 60, 90, 3000000, 'THB', 8,
   'Active', 'seed · PN ที่ไม่มี pn_number (ไว้ทดสอบ fix UUID)',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"}]'::jsonb,
   now(), now());

-- ④ ใบตัดชำระ + บรรทัด (contract_label = UUID → หน้า list จะโชว์ UUID)
insert into repayments
  (id, repayment_no, facility_type_id, facility_id, pay_date, amount,
   principal, interest, fee, vat, wht, channel, status)
values
  ('dddd0098-0000-0000-0000-00000000r098', 'RP-DEMO-UUID',
   (select id from facility_types where code = 'PN' limit 1),
   'dddd0098-0000-0000-0000-0000000f0098', '2026-09-30', 100000,
   100000, 0, 0, 0, 0, 'Bank Statement', 'Draft');
insert into repayment_lines
  (repayment_id, facility_type, facility_id, contract_label, category, amount, sort_order)
values
  ('dddd0098-0000-0000-0000-00000000r098', 'PN', 'dddd0098-0000-0000-0000-0000000f0098',
   'dddd0098-0000-0000-0000-0000000f0098', 'Principal', 100000, 0);

-- ตรวจผล (ก่อนรัน fix): pn_number ว่าง · contract_label = UUID
select coalesce(nullif(pn_number,''),'(ว่าง)') as pn_number, id from promissory_notes where id = 'dddd0098-0000-0000-0000-0000000f0098';
select repayment_no, contract_label from repayment_lines rl
  join repayments r on r.id = rl.repayment_id where rl.repayment_id = 'dddd0098-0000-0000-0000-00000000r098';
