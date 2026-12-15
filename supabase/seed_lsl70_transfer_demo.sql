-- =====================================================================
-- Seed (self-contained): MA + CA (facility Lease) + Leasing (Active)
--   ทดสอบ LSL-70 — Asset Transfer
--
--   MA-DEMO-LSE · CA-DEMO-LSE (facility Lease · MGC · 5M) · LSE-DEMO-TRANSFER (Active)
--
-- ทดสอบ: เปิด LSE-DEMO-TRANSFER → ปุ่ม 📦 Asset Transfer → เลือก Scenario
--   + กรอก NBV → Post Transfer JE → ได้ใบโอน + การ์ด "โอนสินทรัพย์แล้ว" + ตารางประวัติ
--
-- robust: subquery FK + on conflict (name) · ไม่ลบ MA/CA · รันซ้ำได้
-- =====================================================================

delete from leases where lease_no = 'LSE-DEMO-TRANSFER';

-- ① Master Agreement
insert into master_agreements
  (id, inactive, finance_institution, ma_name, subsidiary, status,
   start_date, end_date, credit_line, utilization, remark)
values
  ('dddd0070-0000-0000-0000-0000000000a1', false, 'BBL', 'MA-DEMO-LSE', 'MGC', 'Approved',
   current_date - 30, current_date + 335, 5000000, 0, 'seed · MA สำหรับ LSL-70')
on conflict (ma_name) do nothing;

-- ② Credit Agreement (facility Lease)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary,
   facility_type_id, credit_line, utilization,
   start_date, end_date, status,
   currency, credit_type, finance_institution,
   curtailment_option, rollover_max_days, rollover_max_times,
   rate_cards, acct_cards, remark)
select
  'dddd0070-0000-0000-0000-0000000000c1',
  (select id from master_agreements where ma_name = 'MA-DEMO-LSE'),
  'CA-DEMO-LSE', 'CA-DEMO-LSE', 'MGC',
  coalesce((select id from facility_types where upper(code)='LEASE' limit 1),
           (select id from facility_types where upper(code) like 'LEAS%' limit 1),
           (select id from facility_types order by code limit 1)),
  5000000, 0,
  current_date - 30, current_date + 335, 'Approved',
  'THB', 'Installment', 'BBL',
  false, 90, 3,
  '[]'::jsonb, '[]'::jsonb, 'seed · CA facility Lease (LSL-70)'
on conflict (contract_number) do nothing;

-- ③ Leasing (mode=lease · Active · รถยนต์ · chassis กรอกแล้ว)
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
  'dddd0070-0000-0000-0000-0000000000f1', 'LSE-DEMO-TRANSFER',
  (select id from credit_agreements where contract_number = 'CA-DEMO-LSE'),
  'lease', true,
  'รถยนต์', 'รถเช่า LSL-70 (Toyota Fortuner)', 'บริษัท ให้เช่าทดสอบ จำกัด',
  1500000, 0, 1500000, 1500000,
  4.5, 36, current_date - 20,
  0, null, 0,
  0, 0, 4.5,
  7, 'Monthly', 'ชำระปลายงวด', true,
  current_date - 20, 'LSE00000000001',
  'Active', '[]'::jsonb, 'seed · LSL-70 · Active → ทดสอบ Asset Transfer';

-- ④ ตรวจผล
select m.ma_name, c.contract_number as ca, c.subsidiary,
       (select code from facility_types ft where ft.id = c.facility_type_id) as facility,
       l.lease_no, l.status, l.mode, l.asset_type, l.principal, l.chassis_no
from master_agreements m
join credit_agreements c on c.ma_id = m.id
join leases l on l.ca_id = c.id
where m.ma_name = 'MA-DEMO-LSE';
