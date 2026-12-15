-- =====================================================================
-- Seed (self-contained): MA + CA (10M) + LC ผูกกันครบ · ทดสอบ LC-40
--
--   MA-DEMO-10M : BBL · MGC · Approved · credit_line 10,000,000
--   CA-DEMO-10M : ใต้ MA · facility LC · Approved · credit_line 10,000,000
--   LC-DEMO-LC40: ใต้ CA · Active · 5,000,000 · แชร์วงเงิน · ลงค่าธรรมเนียมแล้ว
--
-- ── ทดสอบ LC-40 ─────────────────────────────────────────────────────
--   1. เปิด CA-DEMO-10M → UTILIZATION = 5,000,000 · REMAINING = 5,000,000 (แค่ LC)
--   2. เปิด LC-DEMO-LC40 → Convert → T/R (อนุมัติ) → LC = Converted · เกิด T/R
--   3. เปิด CA อีกครั้ง → UTILIZATION ยัง 5,000,000 (ไม่เป็น 10,000,000) ✅
--
-- รันไฟล์เดียวจบ · idempotent (รันซ้ำได้)
-- =====================================================================

-- ids คงที่
--   MA  eeee0040-...-a1   CA  eeee0040-...-c1   LC  eeee0040-...-l1 (hex)
-- cleanup (ลูกก่อนแม่)
delete from journal_entries where source_type in ('LC_FEE','LC_CONVERT','LC_SETTLE','LC_FEE_RECOG')
  and source_id = 'eeee0040-0000-0000-0000-0000000000f1'::uuid;
delete from lc_fx_links where lc_id = 'eeee0040-0000-0000-0000-0000000000f1'::uuid;
delete from letters_of_credit where lc_no = 'LC-DEMO-LC40';
delete from credit_agreements where contract_number = 'CA-DEMO-10M';
delete from master_agreements where ma_name = 'MA-DEMO-10M';

-- ① Master Agreement (10M)
insert into master_agreements
  (id, inactive, finance_institution, ma_name, subsidiary, status,
   start_date, end_date, credit_line, utilization, remark)
values
  ('eeee0040-0000-0000-0000-0000000000a1', false, 'BBL', 'MA-DEMO-10M', 'MGC', 'Approved',
   current_date - 30, current_date + 335, 10000000, 0, 'seed · MA 10M (LC-40)');

-- ② Credit Agreement (ใต้ MA · facility LC · 10M)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary,
   facility_type_id, credit_line, utilization,
   start_date, end_date, status,
   currency, credit_type, finance_institution,
   curtailment_option, loan_purpose, rollover_max_days, rollover_max_times,
   rate_cards, acct_cards, remark)
select
  'eeee0040-0000-0000-0000-0000000000c1',
  'eeee0040-0000-0000-0000-0000000000a1', 'CA-DEMO-10M', 'CA-DEMO-10M', 'MGC',
  coalesce((select id from facility_types where upper(code)='LC' limit 1),
           (select id from facility_types order by code limit 1)),
  10000000, 0,
  current_date - 30, current_date + 335, 'Approved',
  'THB', 'Revolving', 'BBL',
  false, 'ทดสอบ LC แชร์วงเงิน', 90, 3,
  '[]'::jsonb, '[]'::jsonb, 'seed · CA 10M · facility LC (LC-40)';

-- ③ L/C (ใต้ CA · Active · 5M · แชร์วงเงิน · ลงค่าธรรมเนียมแล้ว)
insert into letters_of_credit
  (id, lc_no, name, parent_lc_id, ca_id, finance_institution, lc_type,
   beneficiary, applicant, currency,
   amount_foreign, conversion_rate, conversion_date, amount,
   issue_date, transaction_date, expiry_date, term_days,
   estimated_arrival_date, actual_arrival_date, deal_of_lending_days,
   fee_mode, fee_rate, engagement_fee, fee_amount,
   shared_limit_with_tr, reference_contract, reference_fxf_id,
   status, rate_cards, acct_cards, remark, created_by, updated_by)
values
  ('eeee0040-0000-0000-0000-0000000000f1',
   'LC-DEMO-LC40', 'LC เดโม — แชร์วงเงินกับ T/R', null,
   'eeee0040-0000-0000-0000-0000000000c1', 'BBL', 'Sight',
   'ผู้รับประโยชน์ทดสอบ', 'บริษัท มิลเลนเนียม ออโต้ กรุ๊ป จำกัด', 'THB',
   5000000, 1, current_date - 10, 5000000,
   current_date - 30, current_date - 30, current_date + 60, 90,
   current_date - 8, current_date - 5, 60,
   'full_term', 1.50, 0, 75000,
   true, null, null,
   'Active', '[]'::jsonb, '[]'::jsonb,
   'seed · LC-40 · ใต้ CA-DEMO-10M · Convert แล้ววงเงินไม่นับซ้ำ', 'Seed', 'Seed');

-- ④ Upfront Fee JE (gate ของ Convert)
insert into journal_entries
  (id, je_number, source_type, source_id, source_period, je_date, description, total_dr, total_cr,
   status, posted_by, posted_at, is_reversal, remark)
values
  ('eeee0040-0000-0000-0000-00000040012a'::uuid, next_je_number(), 'LC_FEE',
   'eeee0040-0000-0000-0000-0000000000f1'::uuid, 0, current_date - 8,
   'LC-DEMO-LC40 — ค่าธรรมเนียม L/C (Upfront)', 75000, 75000,
   'Posted', 'seed', now(), false, 'seed upfront fee · LC-40');

-- ⑤ ตรวจผล
select m.ma_name, m.credit_line as ma_line,
       c.contract_number as ca,
       (select code from facility_types ft where ft.id = c.facility_type_id) as facility,
       c.credit_line as ca_line, c.utilization, c.remaining,
       l.lc_no, l.status as lc_status, l.amount as lc_amount, l.shared_limit_with_tr
from master_agreements m
join credit_agreements c on c.ma_id = m.id
join letters_of_credit l on l.ca_id = c.id
where m.ma_name = 'MA-DEMO-10M';
