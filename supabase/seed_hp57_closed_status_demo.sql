-- =====================================================================
-- Seed (self-contained): MA + CA (facility HP) + HP · ทดสอบ HP-57
--   สถานะหลังปิดก่อนกำหนด → Closed + แท็บ Maturity Profile = Outstanding 0
--
--   MA-DEMO-HP57 · CA-DEMO-HP57 (facility HP · MGC · 5M)
--   HP-DEMO-HP57 : status = Approved (พร้อมลงบัญชีวันแรกได้ทันที)
--     principal 1,000,000 · ดอกเบี้ย 5.5% · VAT 7% · 12 งวด รายเดือน
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1. เปิด HP "HP-DEMO-HP57" → กด "ลงบัญชีวันแรก" → สถานะ = Active
--   2. กด "ปิดสัญญาก่อนกำหนด (Rebate)" → เลือกวันปิด + %ส่วนลด → ยืนยัน
--   3. ดูสถานะ = Closed (ไม่ต้อง refresh)
--   4. เปิดแท็บ Maturity Profile → ป้าย "✓ ปิดสัญญาแล้ว — Outstanding = 0"
--      · Current / Non-current / Total / ทุก bucket = 0
--
-- รันซ้ำได้ (idempotent) — ลบ JE ทุกใบของสัญญานี้ก่อน (je_lines CASCADE)
--   → ย้อนกลับไปสถานะ Approved พร้อมเริ่มทดสอบใหม่
-- =====================================================================

-- ลบสัญญาก่อน → cascade ล้างตารางลูก (lease_asset_transfers/versions/schedules)
--   ที่บางตัวอ้าง je_id แบบ RESTRICT ออกไปก่อน แล้วค่อยลบ JE จึงจะไม่ติด FK
delete from leases where lease_no = 'HP-DEMO-HP57';
-- เผื่อ ref อื่นที่ตั้ง je_id ไว้ (repayments/prepayments ฯลฯ เป็น on delete set null อยู่แล้ว)
update lease_asset_transfers set je_id = null
  where je_id in (select id from journal_entries where source_id = 'cccc0057-0000-0000-0000-0000000000f1'::uuid);
-- ลบ JE ทุกใบของสัญญานี้ (วันแรก/ปิดก่อนกำหนด/ตัดงวด) · je_lines ลบตามอัตโนมัติ (CASCADE)
delete from journal_entries where source_id = 'cccc0057-0000-0000-0000-0000000000f1'::uuid;

-- ① Master Agreement
insert into master_agreements
  (id, inactive, finance_institution, ma_name, subsidiary, status,
   start_date, end_date, credit_line, utilization, remark)
values
  ('cccc0057-0000-0000-0000-0000000000a1', false, 'BBL', 'MA-DEMO-HP57', 'MGC', 'Approved',
   current_date - 30, current_date + 335, 5000000, 0, 'seed · MA สำหรับ HP-57')
on conflict (ma_name) do nothing;

-- ② Credit Agreement (facility HP)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary,
   facility_type_id, credit_line, utilization,
   start_date, end_date, status,
   currency, credit_type, finance_institution,
   curtailment_option, rollover_max_days, rollover_max_times,
   rate_cards, acct_cards, remark)
select
  'cccc0057-0000-0000-0000-0000000000c1',
  (select id from master_agreements where ma_name = 'MA-DEMO-HP57'),
  'CA-DEMO-HP57', 'CA-DEMO-HP57', 'MGC',
  coalesce((select id from facility_types where upper(code)='HP' limit 1),
           (select id from facility_types where upper(code) like '%HIRE%' limit 1),
           (select id from facility_types order by code limit 1)),
  5000000, 0,
  current_date - 30, current_date + 335, 'Approved',
  'THB', 'Installment', 'BBL',
  false, 90, 3,
  '[]'::jsonb, '[]'::jsonb, 'seed · CA facility HP (HP-57)'
on conflict (contract_number) do nothing;

-- ③ HP · status = Approved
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
  'cccc0057-0000-0000-0000-0000000000f1', 'HP-DEMO-HP57',
  (select id from credit_agreements where contract_number = 'CA-DEMO-HP57'),
  'hp', true,
  'รถยนต์', 'รถทดสอบ HP-57 (สถานะหลังปิด)', 'บริษัท โตโยต้าทดสอบ จำกัด',
  1200000, 200000, 1000000, 1000000,
  5.5, 12, current_date - 60,
  0, null, 0,
  0, 0, 5.5,
  7, 'Monthly', 'ชำระปลายงวด', true,
  current_date - 60, 'HP57-CHASSIS-001',
  'Approved', '[]'::jsonb, 'seed · HP-57 · Approved · ลงบัญชีวันแรกแล้วปิดก่อนกำหนด';

-- ④ ตรวจผล
select m.ma_name, c.contract_number as ca, c.subsidiary as ca_sub,
       (select code from facility_types ft where ft.id = c.facility_type_id) as facility,
       l.lease_no, l.status, l.principal, l.annual_rate, l.vat_rate, l.term_months
from master_agreements m
join credit_agreements c on c.ma_id = m.id
join leases l on l.ca_id = c.id
where m.ma_name = 'MA-DEMO-HP57';
