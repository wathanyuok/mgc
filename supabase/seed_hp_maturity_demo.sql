-- =====================================================================
-- Seed: HP สำหรับทดสอบ Maturity Profile (รวบ · As of Date) + Movement
--   (MoM 01: รวบ Current/Non-current + buckets 1ปี/1-5ปี/>5ปี · As of Date · Movement roll-forward)
-- =====================================================================
-- รถ 3,000,000 · ดาวน์ 600,000 → Net 2,400,000 · 5.5% · 72 งวด (6 ปี) · Monthly
--   เลือก 72 งวด เพื่อให้ Maturity Profile มีครบทั้ง 3 ช่วง:
--     Current (≤12 เดือน) · 1-5 ปี · มากกว่า 5 ปี
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1) เมนู Lease → เปิด HP-MATURITY-DEMO → แท็บ Maturity Profile
--   2) ปุ่ม "Maturity Profile" → ตารางรวบ Current/1-5ปี/>5ปี (ณ As of Date)
--        เปลี่ยน AS OF DATE → ดูยอดแต่ละช่วงเปลี่ยน (งวดที่เลยมาแล้วถูกตัดออก)
--   3) ปุ่ม "Movement" → ตาราง roll-forward: ยอดต้นงวด + ดอก − ชำระ = ยอดปลายงวด
--        ไล่งวด 1 → ปัจจุบัน (งวดอนาคตสีเทา)
--
-- รันซ้ำได้
-- =====================================================================

delete from lease_schedules where lease_id = 'd0000000-0000-4000-8000-0000000000e2';
delete from leases         where lease_no = 'HP-MATURITY-DEMO';

insert into leases
  (id, lease_no, ca_id, mode, use_bank_loan, asset_type, asset_name, vendor,
   vehicle_price, down_payment, net_vehicle_cost, principal, annual_rate, term_months,
   start_date, payment_start_date, contract_date, vat_rate,
   payment_frequency, payment_type, payment_timing, interest_basis, pay_eom,
   contract_number, status, acct_cards, remark)
select
  'd0000000-0000-4000-8000-0000000000e2', 'HP-MATURITY-DEMO',
  coalesce(
    (select id from credit_agreements where status = 'Approved' order by created_at limit 1),
    (select id from credit_agreements order by created_at limit 1)
  ),
  'hp', true, 'ยานพาหนะ', 'รถทดสอบ Maturity (BMW X5)', 'BMW (Thailand)',
  3000000, 600000, 2400000, 2400000, 5.5, 72,
  current_date, current_date, current_date, 7,
  'Monthly', 'Fix installment', 'arrears', 'Monthly', true,
  'HP-2026-0072', 'Active', '[]'::jsonb,
  'seed · HP 72 งวด ทดสอบ Maturity Profile (รวบ+As of Date) + Movement roll-forward';

select lease_no, status, principal, annual_rate, term_months
from leases where lease_no = 'HP-MATURITY-DEMO';
