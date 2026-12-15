-- =====================================================================
-- Seed: HP สำหรับทดสอบ "งวดที่ 0" (ยอดยกมา) + Interest Basis + BANK REFERENCE
--   (MoM 09/10: ตาราง HP ต้องแสดงงวด 0 · คิดดอก Monthly default · มี BANK REFERENCE)
-- =====================================================================
-- รถ 1,500,000 · ดาวน์ 300,000 → Net Vehicle Cost 1,200,000 · 5.5% · 12 งวด · Monthly
--   ตาราง HP ที่เปิดจะเห็น:
--     งวด 0  → ยอดยกมา: เงินต้นคงเหลือ = 1,200,000 · ดอกรอตัด/VAT รอตัด = เต็มก้อน · ค่างวด 0
--     งวด 1-12 → ค่างวด + ดอก (Monthly ÷12) + VAT 7% ไล่ลงมา · งวดท้ายต้นเหลือ 0
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1) เมนู Lease → เปิด HP-PERIOD0-DEMO
--   2) แท็บ Schedule → ดูแถวบนสุด = งวด 0 (เงินต้นคงเหลือ 1,200,000 · ดอกรอตัดเต็มก้อน)
--   3) INTEREST BASIS = Monthly (default) · สลับเป็น Daily ดูดอกเปลี่ยนตามวันจริง
--   4) Primary → เห็น CONTRACT NUMBER + BANK REFERENCE (optional)
--
-- รันซ้ำได้
-- =====================================================================

delete from lease_schedules where lease_id = 'd0000000-0000-4000-8000-0000000000e1';
delete from leases         where lease_no = 'HP-PERIOD0-DEMO';

insert into leases
  (id, lease_no, ca_id, mode, use_bank_loan, asset_type, asset_name, vendor,
   vehicle_price, down_payment, net_vehicle_cost, principal, annual_rate, term_months,
   start_date, payment_start_date, contract_date, vat_rate,
   payment_frequency, payment_type, payment_timing, interest_basis, pay_eom,
   contract_number, bank_ref, status, acct_cards, remark)
select
  'd0000000-0000-4000-8000-0000000000e1', 'HP-PERIOD0-DEMO',
  coalesce(
    (select id from credit_agreements where status = 'Approved' order by created_at limit 1),
    (select id from credit_agreements order by created_at limit 1)
  ),
  'hp', true, 'ยานพาหนะ', 'รถทดสอบ HP — งวด 0 (BMW 320i)', 'BMW (Thailand)',
  1500000, 300000, 1200000, 1200000, 5.5, 12,
  current_date, current_date, current_date, 7,
  'Monthly', 'Fix installment', 'arrears', 'Monthly', true,
  'HP-2026-0001', null, 'Active', '[]'::jsonb,
  'seed · HP ทดสอบงวด 0 (ยอดยกมา) + Interest Basis Monthly/Daily + BANK REFERENCE (เว้นว่าง กรอกทีหลัง)';

select lease_no, status, principal, annual_rate, term_months, interest_basis, contract_number
from leases where lease_no = 'HP-PERIOD0-DEMO';
