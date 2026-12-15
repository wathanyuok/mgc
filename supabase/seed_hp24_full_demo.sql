-- =====================================================================
-- Seed (self-contained): MA + CA (facility HP) + HP · ทดสอบ HP-24
--
--   MA-DEMO-HP · CA-DEMO-HP (facility HP · MGC · 5M) · HP-DEMO-CHASSIS (Draft)
--   SUBSIDIARY ในฟอร์ม HP จะดึง "MGC" จาก CA
--
-- ทดสอบ: เปิด HP-DEMO-CHASSIS → Save (chassis ว่าง) → ระบบเติม 000 + toast
--
-- robust: อ้าง FK ด้วย subquery (by name) · on conflict ที่ชื่อ → ไม่ลบ MA/CA
--         (กัน FK on-delete-set-null ไปทำ HP ตัวอื่นพัง) · รันซ้ำได้
-- =====================================================================

delete from leases where lease_no = 'HP-DEMO-CHASSIS';

-- ① Master Agreement (คงไว้ถ้ามี · ชนที่ ma_name)
insert into master_agreements
  (id, inactive, finance_institution, ma_name, subsidiary, status,
   start_date, end_date, credit_line, utilization, remark)
values
  ('cccc0024-0000-0000-0000-0000000000a1', false, 'BBL', 'MA-DEMO-HP', 'MGC', 'Approved',
   current_date - 30, current_date + 335, 5000000, 0, 'seed · MA สำหรับ HP-24')
on conflict (ma_name) do nothing;

-- ② Credit Agreement (ma_id ดึง by name · ชนที่ contract_number)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary,
   facility_type_id, credit_line, utilization,
   start_date, end_date, status,
   currency, credit_type, finance_institution,
   curtailment_option, rollover_max_days, rollover_max_times,
   rate_cards, acct_cards, remark)
select
  'cccc0024-0000-0000-0000-0000000000c1',
  (select id from master_agreements where ma_name = 'MA-DEMO-HP'),
  'CA-DEMO-HP', 'CA-DEMO-HP', 'MGC',
  coalesce((select id from facility_types where upper(code)='HP' limit 1),
           (select id from facility_types where upper(code) like '%HIRE%' limit 1),
           (select id from facility_types order by code limit 1)),
  5000000, 0,
  current_date - 30, current_date + 335, 'Approved',
  'THB', 'Installment', 'BBL',
  false, 90, 3,
  '[]'::jsonb, '[]'::jsonb, 'seed · CA facility HP (HP-24)'
on conflict (contract_number) do nothing;

-- ③ HP (ca_id ดึง by contract_number → ได้ id จริงไม่ว่าสร้างใหม่หรือมีอยู่)
insert into leases (
  id, lease_no, ca_id, mode, use_bank_loan,
  asset_type, asset_name, vendor,
  vehicle_price, down_payment, net_vehicle_cost, principal,
  annual_rate, term_months, start_date,
  balloon_amount, balloon_pattern, upfront_payment,
  grace_periods, prepaid_periods, discount_rate,
  vat_rate, payment_frequency, payment_type, pay_eom,
  contract_date, chassis_no,
  status, acct_cards, remark
)
select
  'cccc0024-0000-0000-0000-0000000000f1', 'HP-DEMO-CHASSIS',
  (select id from credit_agreements where contract_number = 'CA-DEMO-HP'),
  'hp', true,
  'รถยนต์', 'รถทดสอบ HP-24 (Toyota Vios)', 'บริษัท โตโยต้าทดสอบ จำกัด',
  1200000, 200000, 1000000, 1000000,
  5.5, 12, current_date - 5,
  0, null, 0,
  0, 0, 5.5,
  7, 'Monthly', 'ชำระปลายงวด', true,
  current_date - 5, null,
  'Draft', '[]'::jsonb, 'seed · HP-24 · chassis เว้นว่าง → Save เพื่อดู 000';

-- ④ ตรวจผล
select m.ma_name, c.contract_number as ca, c.subsidiary as ca_sub,
       (select code from facility_types ft where ft.id = c.facility_type_id) as facility,
       l.lease_no, l.status, l.asset_type, l.chassis_no
from master_agreements m
join credit_agreements c on c.ma_id = m.id
join leases l on l.ca_id = c.id
where m.ma_name = 'MA-DEMO-HP';
