-- =====================================================================
-- Seed (self-contained): MA + CA (facility HP) + HP · ทดสอบ HP-56
--   บัญชีที่ใช้ตอนปิดก่อนกำหนด = บัญชีเดียวกับที่ตั้งไว้ตอนลงบัญชีวันแรก
--
--   MA-DEMO-HP56 · CA-DEMO-HP56 (facility HP · MGC · 5M)
--   HP-DEMO-HP56 : status = Approved (พร้อมลงบัญชีวันแรกได้ทันที)
--     principal 1,000,000 · ดอกเบี้ย 5.5% · VAT 7% · 12 งวด รายเดือน
--     → มีทั้ง "ดอกเบี้ยรอตัด" (1501106) และ "ภาษีซื้อรอตัด" ให้ล้างตอนปิด
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1. เปิด HP "HP-DEMO-HP56" → กด "ลงบัญชีวันแรก" (LEASE_DAY1)
--      จดรหัส: Cr 2322106 หนี้สิน HP · Dr 1501106 ดอกเบี้ยรอตัด · Dr Undue VAT
--   2. กดปิดก่อนกำหนด (Rebate / Close Early) → เลือกวันปิด + %ส่วนลด → ยืนยัน
--   3. เปิดใบ LEASE_REBATE → ต้องล้าง 3 บัญชีเดียวกับข้อ 1 เป๊ะ
--
-- robust: อ้าง FK ด้วย subquery (by name) · on conflict ที่ชื่อ → ไม่ลบ MA/CA
--         รันซ้ำได้ (idempotent)
-- =====================================================================

-- ลบ JE ทุกใบของสัญญานี้ก่อน (วันแรก/ปิดก่อนกำหนด/ตัดงวด ฯลฯ) — je_lines ลบตามอัตโนมัติ (ON DELETE CASCADE)
--   → รันซ้ำได้ ย้อนกลับไปสถานะ Approved พร้อมเริ่มทดสอบใหม่
delete from journal_entries where source_id = 'cccc0056-0000-0000-0000-0000000000f1'::uuid;
delete from leases where lease_no = 'HP-DEMO-HP56';

-- ① Master Agreement (คงไว้ถ้ามี · ชนที่ ma_name)
insert into master_agreements
  (id, inactive, finance_institution, ma_name, subsidiary, status,
   start_date, end_date, credit_line, utilization, remark)
values
  ('cccc0056-0000-0000-0000-0000000000a1', false, 'BBL', 'MA-DEMO-HP56', 'MGC', 'Approved',
   current_date - 30, current_date + 335, 5000000, 0, 'seed · MA สำหรับ HP-56')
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
  'cccc0056-0000-0000-0000-0000000000c1',
  (select id from master_agreements where ma_name = 'MA-DEMO-HP56'),
  'CA-DEMO-HP56', 'CA-DEMO-HP56', 'MGC',
  coalesce((select id from facility_types where upper(code)='HP' limit 1),
           (select id from facility_types where upper(code) like '%HIRE%' limit 1),
           (select id from facility_types order by code limit 1)),
  5000000, 0,
  current_date - 30, current_date + 335, 'Approved',
  'THB', 'Installment', 'BBL',
  false, 90, 3,
  '[]'::jsonb, '[]'::jsonb, 'seed · CA facility HP (HP-56)'
on conflict (contract_number) do nothing;

-- ③ HP · status = Approved · มีดอกเบี้ย + VAT → ได้ทั้งดอกเบี้ยรอตัด + ภาษีรอตัด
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
  'cccc0056-0000-0000-0000-0000000000f1', 'HP-DEMO-HP56',
  (select id from credit_agreements where contract_number = 'CA-DEMO-HP56'),
  'hp', true,
  'รถยนต์', 'รถทดสอบ HP-56 (ปิดก่อนกำหนด)', 'บริษัท โตโยต้าทดสอบ จำกัด',
  1200000, 200000, 1000000, 1000000,
  5.5, 12, current_date - 60,
  0, null, 0,
  0, 0, 5.5,
  7, 'Monthly', 'ชำระปลายงวด', true,
  current_date - 60, 'HP56-CHASSIS-001',
  'Approved', '[]'::jsonb, 'seed · HP-56 · Approved · ลงบัญชีวันแรกแล้วปิดก่อนกำหนด';

-- ④ ตรวจผล
select m.ma_name, c.contract_number as ca, c.subsidiary as ca_sub,
       (select code from facility_types ft where ft.id = c.facility_type_id) as facility,
       l.lease_no, l.status, l.principal, l.annual_rate, l.vat_rate, l.term_months
from master_agreements m
join credit_agreements c on c.ma_id = m.id
join leases l on l.ca_id = c.id
where m.ma_name = 'MA-DEMO-HP56';
