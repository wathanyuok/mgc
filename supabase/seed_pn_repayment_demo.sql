-- =====================================================================
-- Seed: PN + ตารางงวด (installment_schedules) — ทดสอบ Repayment ดึงยอดจาก Schedule
--        (MoM 30 ก.ย. บ.351/367/383: Repayment ดึง Default รายงวด + แก้ได้)
-- =====================================================================
-- PN 300,000 · 5% · 3 งวด (ดอกรายเดือน · เงินต้นคืนงวดสุดท้าย)
--   งวด 1: ดอก 1,250 · ต้น 0
--   งวด 2: ดอก 1,250 · ต้น 0
--   งวด 3: ดอก 1,250 · ต้น 300,000
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1) เมนู Repayment → Facility Type = PN → Manual
--   2) Payment Allocation → เลือกสัญญา = PN-REPAY-DEMO
--   3) คอลัมน์ "งวด (ดึงจากตาราง)" → เลือกงวด 1 (โชว์ ต้น 0 · ดอก 1,250)
--        → ช่อง Amount เด้งเป็น 1,250 อัตโนมัติ (ตาม category = Interest)
--   4) เปลี่ยน Category เป็น Principal → Amount เด้งเป็น 0 (ต้นงวด 1)
--        เลือกงวด 3 + Principal → Amount = 300,000
--   5) พิมพ์ทับ Amount ได้ (แก้ได้) · หรือเลือก "— กรอกเอง —" เพื่อกรอกเอง
--
-- รันซ้ำได้ (ลบ PN → CA → MA)
-- =====================================================================

delete from installment_schedules where facility_id = 'bbbb0000-0000-0000-0000-0000000000b1'::uuid;
delete from promissory_notes  where pn_number = 'PN-REPAY-DEMO';
delete from credit_agreements where contract_number = 'CA-DEMO-PNREPAY';
delete from ma_subsidiaries   where ma_id = 'bbbb0000-0000-0000-0000-0000000000a0';
delete from master_agreements where id    = 'bbbb0000-0000-0000-0000-0000000000a0';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('bbbb0000-0000-0000-0000-0000000000a0', 'BBL', 'MA-DEMO-PNREPAY', 'MGC', 'Approved',
   current_date - 60, current_date + 365, 10000000, 0);

insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('bbbb0000-0000-0000-0000-0000000000a0', 'MGC', 10000000, 0, 0);

-- ② CA · ประเภท PN
insert into credit_agreements
  (id, ca_name, contract_number, ma_id, subsidiary, facility_type_id,
   credit_line, utilization, currency, credit_type, finance_institution, start_date, end_date, status)
values
  ('bbbb0000-0000-0000-0000-0000000000ca', 'CA เดโม — PN Repayment', 'CA-DEMO-PNREPAY',
   'bbbb0000-0000-0000-0000-0000000000a0', 'MGC',
   (select id from facility_types where code = 'PN' limit 1),
   5000000, 300000, 'THB', 'Revolving', 'BBL',
   current_date - 60, current_date + 365, 'Approved');

-- ③ PN · Active · 300,000 · 5% · 3 งวด
insert into promissory_notes
  (id, name, pn_number, ca_id, facility_type_id, finance_institution,
   transaction_date, maturity_date, term_days, amount, currency, status, rate_cards)
values
  ('bbbb0000-0000-0000-0000-0000000000b1',
   'PN-REPAY-DEMO', 'PN-REPAY-DEMO',
   'bbbb0000-0000-0000-0000-0000000000ca',
   (select id from facility_types where code = 'PN' limit 1), 'BBL',
   current_date - 30, current_date + 60, 90, 300000, 'THB', 'Active',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":null}]'::jsonb);

-- ④ ตารางงวด (installment_schedules) — ให้ Repayment ดึงยอด Default รายงวด
insert into installment_schedules
  (facility_type_id, facility_id, contract_no, period, due_date,
   begin_balance, principal, interest, fee, vat, payment, end_balance, paid, paid_amount)
values
  ((select id from facility_types where code='PN' limit 1),
   'bbbb0000-0000-0000-0000-0000000000b1','PN-REPAY-DEMO', 1, current_date,
   300000, 0, 1250, 0, 0, 1250, 300000, false, 0),
  ((select id from facility_types where code='PN' limit 1),
   'bbbb0000-0000-0000-0000-0000000000b1','PN-REPAY-DEMO', 2, current_date + 30,
   300000, 0, 1250, 0, 0, 1250, 300000, false, 0),
  ((select id from facility_types where code='PN' limit 1),
   'bbbb0000-0000-0000-0000-0000000000b1','PN-REPAY-DEMO', 3, current_date + 60,
   300000, 300000, 1250, 0, 0, 301250, 0, false, 0);
