-- =====================================================================
-- Seed: MA + CA ใหม่ วงเงิน 10,000,000 (ครบทุก field) · ผูก LC-DEMO-LC40
--
--   MA-DEMO-10M : BBL · MGC · Approved · credit_line 10,000,000
--   CA-DEMO-10M : ใต้ MA · facility_type = LC · Approved · credit_line 10,000,000
--   แล้ว update LC-DEMO-LC40.ca_id → CA ใหม่นี้ (วงเงินสะอาด ไม่มี tx อื่น)
--
--   ทดสอบ LC-40: utilization ของ CA-DEMO-10M = 5,000,000 (แค่ LC)
--     → Convert → T/R → ยังเท่าเดิม 5,000,000 (LC Converted ถูกยกเว้น)
--
-- รันลำดับ: seed_lc40_sharedlimit_demo.sql ก่อน (สร้าง LC) → แล้วรันไฟล์นี้
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- cleanup (ลบ CA ก่อน MA เพราะ FK)
delete from credit_agreements where contract_number = 'CA-DEMO-10M';
delete from master_agreements where ma_name = 'MA-DEMO-10M';

-- ① Master Agreement (10M · ครบ field)
insert into master_agreements
  (id, inactive, finance_institution, ma_name, subsidiary, status,
   start_date, end_date, credit_line, utilization, remark)
values
  ('eeee0040-0000-0000-0000-0000000000a1', false, 'BBL', 'MA-DEMO-10M', 'MGC', 'Approved',
   current_date - 30, current_date + 335, 10000000, 0, 'seed · MA 10M สำหรับทดสอบ LC-40');

-- ② Credit Agreement (ใต้ MA · facility LC · 10M · ครบ field)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary,
   facility_type, facility_type_id, credit_line, utilization,
   start_date, end_date, status,
   currency, credit_type, finance_institution,
   conversion_date, conversion_rate, fx_rate, fx_rate_date,
   curtailment_option, loan_purpose, reference_contract,
   rollover_max_days, rollover_max_times,
   rate_cards, acct_cards, remark)
select
  'eeee0040-0000-0000-0000-0000000000c1',
  'eeee0040-0000-0000-0000-0000000000a1', 'CA-DEMO-10M', 'CA-DEMO-10M', 'MGC',
  'LC',
  coalesce((select id from facility_types where upper(code)='LC' limit 1),
           (select id from facility_types order by code limit 1)),
  10000000, 0,
  current_date - 30, current_date + 335, 'Approved',
  'THB', 'Revolving', 'BBL',
  null, null, null, null,
  false, 'ทดสอบ LC แชร์วงเงิน', null,
  90, 3,
  '[]'::jsonb, '[]'::jsonb, 'seed · CA 10M · facility LC · ไว้ผูก LC-DEMO-LC40';

-- ③ ผูก LC-DEMO-LC40 เข้ากับ CA ใหม่ (ถ้ามี LC อยู่แล้ว)
update letters_of_credit
set ca_id = 'eeee0040-0000-0000-0000-0000000000c1', updated_at = now()
where lc_no = 'LC-DEMO-LC40';

-- ④ ตรวจผล
select m.ma_name, m.credit_line as ma_line, m.status as ma_status,
       c.contract_number as ca, c.facility_type, c.credit_line as ca_line, c.utilization, c.status as ca_status,
       (select lc_no from letters_of_credit l where l.ca_id = c.id limit 1) as linked_lc
from master_agreements m
join credit_agreements c on c.ma_id = m.id
where m.ma_name = 'MA-DEMO-10M';
