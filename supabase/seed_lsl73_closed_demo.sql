-- =====================================================================
-- Seed: LSL-73 — Maturity Profile ของสัญญาเช่าที่ปิดแล้ว
--   MA + CA (facility Lease) + Leasing สถานะ Closed
--
--   LSE-DEMO-CLOSED : mode=lease · Closed · รถยนต์
--
-- ทดสอบ: เปิด LSE-DEMO-CLOSED → แท็บ Maturity Profile
--   → ข้อความ "✓ Lease ปิดสัญญาแล้ว — Outstanding = 0" · ยอดทุกช่วง = 0
--
-- robust: subquery FK + on conflict (name) · ไม่ลบ MA/CA · รันซ้ำได้
-- =====================================================================

delete from leases where lease_no = 'LSE-DEMO-CLOSED';

-- ① MA (คงไว้ถ้ามี)
insert into master_agreements
  (id, inactive, finance_institution, ma_name, subsidiary, status,
   start_date, end_date, credit_line, utilization, remark)
values
  ('dddd0073-0000-0000-0000-0000000000a1', false, 'BBL', 'MA-DEMO-LSE73', 'MGC', 'Approved',
   current_date - 400, current_date + 335, 5000000, 0, 'seed · MA สำหรับ LSL-73')
on conflict (ma_name) do nothing;

-- ② CA (facility Lease)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary,
   facility_type_id, credit_line, utilization,
   start_date, end_date, status,
   currency, credit_type, finance_institution,
   curtailment_option, rollover_max_days, rollover_max_times,
   rate_cards, acct_cards, remark)
select
  'dddd0073-0000-0000-0000-0000000000c1',
  (select id from master_agreements where ma_name = 'MA-DEMO-LSE73'),
  'CA-DEMO-LSE73', 'CA-DEMO-LSE73', 'MGC',
  coalesce((select id from facility_types where upper(code)='LEASE' limit 1),
           (select id from facility_types where upper(code) like 'LEAS%' limit 1),
           (select id from facility_types order by code limit 1)),
  5000000, 0,
  current_date - 400, current_date + 335, 'Approved',
  'THB', 'Installment', 'BBL',
  false, 90, 3,
  '[]'::jsonb, '[]'::jsonb, 'seed · CA facility Lease (LSL-73)'
on conflict (contract_number) do nothing;

-- ③ Leasing สถานะ Closed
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
  'dddd0073-0000-0000-0000-0000000000f1', 'LSE-DEMO-CLOSED',
  (select id from credit_agreements where contract_number = 'CA-DEMO-LSE73'),
  'lease', true,
  'รถยนต์', 'รถเช่า LSL-73 (ปิดสัญญาแล้ว)', 'บริษัท ให้เช่าทดสอบ จำกัด',
  1500000, 0, 1500000, 1500000,
  4.5, 36, current_date - 400,
  0, null, 0,
  0, 0, 4.5,
  7, 'Monthly', 'ชำระปลายงวด', true,
  current_date - 400, 'LSE00000000073',
  'Closed', '[]'::jsonb, 'seed · LSL-73 · Closed → Maturity Profile = 0';

-- ④ ตรวจผล
select l.lease_no, l.status, l.mode,
       (select ca_name from credit_agreements c where c.id = l.ca_id) as linked_ca
from leases l where l.lease_no = 'LSE-DEMO-CLOSED';
