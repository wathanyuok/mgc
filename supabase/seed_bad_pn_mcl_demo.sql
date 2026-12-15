-- =====================================================================
-- Seed: จำลองปัญหา PN ที่เอา MCL ไปใส่ใน pn_number ผิด
--   เพื่อทดสอบสคริปต์ fix_pn_number_from_mcl.sql ว่าแก้แล้ว MCL หายจากช่องสัญญาไหม
--
--   ① PN "ตัวมีปัญหา": pn_number = 'MCL 99900011111 00099' · bank_ref ว่าง · name ว่าง
--   ② ใบตัดชำระ RP-DEMO-MCL ผูก PN นี้ · contract_label เก็บ 'MCL 99900011111 00099' ไว้
--
-- ── วิธีทดสอบ ─────────────────────────────────────────────────────
--   1. เปิดเมนู Repayment → แถว RP-DEMO-MCL คอลัมน์ CONTRACTS จะขึ้น "MCL 99900011111 00099"
--   2. รันสคริปต์ fix_pn_number_from_mcl.sql
--   3. รีเฟรช → CONTRACTS เปลี่ยนเป็น "PN-99900011111-00099" · MCL ย้ายไปช่อง BANK REFERENCE ของ PN
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- cleanup
delete from repayment_lines where repayment_id = 'dddd0099-0000-0000-0000-00000000r099';
delete from repayments      where id = 'dddd0099-0000-0000-0000-00000000r099' or repayment_no = 'RP-DEMO-MCL';
delete from promissory_notes where id = 'dddd0099-0000-0000-0000-0000000f0099'
   or pn_number in ('MCL 99900011111 00099','PN-99900011111-00099');
delete from credit_agreements where id = 'dddd0099-0000-0000-0000-0000000c0099' or contract_number = 'CA-BS-MCL';
delete from ma_subsidiaries   where ma_id = 'dddd0099-0000-0000-0000-0000000a0099';
delete from master_agreements where id = 'dddd0099-0000-0000-0000-0000000a0099' or ma_name = 'MA-BS-MCL';

-- ① MA + allocation
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('dddd0099-0000-0000-0000-0000000a0099','SCB','MA-BS-MCL','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('dddd0099-0000-0000-0000-0000000a0099','MGC',50000000,0,0);

-- ② CA (วง P/N)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('dddd0099-0000-0000-0000-0000000c0099','dddd0099-0000-0000-0000-0000000a0099',
   'CA-BS-MCL (วง P/N)', 'CA-BS-MCL', 'MGC',
   (select id from facility_types where code='PN' limit 1),
   50000000, 'THB', 'Revolving', 'SCB', date '2026-01-01', date '2027-12-31', 'Approved',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"}]'::jsonb);

-- ③ PN ตัวมีปัญหา — เอา MCL ไปใส่ใน pn_number · bank_ref ว่าง · name ว่าง
insert into promissory_notes
  (id, name, pn_number, ca_id, facility_type_id, finance_institution,
   transaction_date, maturity_date, term_days, amount, currency, effective_rate,
   status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('dddd0099-0000-0000-0000-0000000f0099','','MCL 99900011111 00099',
   'dddd0099-0000-0000-0000-0000000c0099',
   (select id from facility_types where code='PN' limit 1), 'SCB',
   current_date - 30, current_date + 60, 90, 3000000, 'THB', 8,
   'Active', 'seed · PN ที่ pn_number เป็น MCL (ไว้ทดสอบ fix)',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"}]'::jsonb,
   now(), now());

-- ④ ใบตัดชำระ + บรรทัด (contract_label เก็บ MCL ไว้ → หน้า list จะโชว์ MCL)
insert into repayments
  (id, repayment_no, facility_type_id, facility_id, pay_date, amount,
   principal, interest, fee, vat, wht, channel, status)
values
  ('dddd0099-0000-0000-0000-00000000r099', 'RP-DEMO-MCL',
   (select id from facility_types where code = 'PN' limit 1),
   'dddd0099-0000-0000-0000-0000000f0099', '2026-09-30', 100000,
   100000, 0, 0, 0, 0, 'Bank Statement', 'Draft');
insert into repayment_lines
  (repayment_id, facility_type, facility_id, contract_label, category, amount, sort_order)
values
  ('dddd0099-0000-0000-0000-00000000r099', 'PN', 'dddd0099-0000-0000-0000-0000000f0099',
   'MCL 99900011111 00099', 'Principal', 100000, 0);

-- ตรวจผล (ก่อนรัน fix): pn_number + contract_label ยังเป็น MCL
select pn_number, coalesce(bank_ref,'(ว่าง)') as bank_ref from promissory_notes where id = 'dddd0099-0000-0000-0000-0000000f0099';
select repayment_no, contract_label from repayment_lines rl
  join repayments r on r.id = rl.repayment_id where rl.repayment_id = 'dddd0099-0000-0000-0000-00000000r099';
