-- =====================================================================
-- Seed: LSO-60 — สถานะหลังปิดสัญญา Lease Other (Closed อยู่แล้ว)
--
--   LSO-DEMO-CLOSED60 : mode=other · อาคาร · สถานะ Closed · ca_id = NULL
--
-- ทดสอบ: เปิด LSO-DEMO-CLOSED60 → แท็บ Amortization Schedule
--   → ข้อความ "สัญญาปิดแล้ว — ยอดคงเหลือถูกตัดออกตอนปิดสัญญา ปุ่มลงบัญชีจึงปิดทั้งหมด"
--   → ปุ่มลงบัญชีทุกงวด disabled · (Maturity Profile → Outstanding = 0 ตาม LSL-73)
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

delete from leases where lease_no = 'LSO-DEMO-CLOSED60';

insert into leases (
  id, lease_no, ca_id, mode, use_bank_loan,
  asset_type, asset_name, vendor,
  vehicle_price, down_payment, net_vehicle_cost, principal,
  annual_rate, discount_rate, term_months, start_date,
  balloon_amount, balloon_pattern, upfront_payment,
  grace_periods, prepaid_periods,
  vat_rate, payment_frequency, payment_type, pay_eom,
  contract_date, chassis_no,
  status, acct_cards, remark
)
values (
  'eeee0060-0000-0000-0000-0000000000f1', 'LSO-DEMO-CLOSED60',
  null, 'other', false,
  'อาคาร', 'อาคารสำนักงานเช่า LSO-60 (ปิดแล้ว)', 'บริษัท ผู้ให้เช่าอาคารทดสอบ จำกัด',
  null, null, null, 3600000,
  0, 4.0, 36, current_date - 400,
  0, null, 0,
  0, 0,
  7, 'Monthly', 'ชำระปลายงวด', true,
  current_date - 400, null,
  'Closed', '[]'::jsonb, 'seed · LSO-60 · Lease Other สถานะ Closed → ดูแท็บ Amortization Schedule');

select lease_no, status, mode, use_bank_loan, asset_type, principal, ca_id
from leases where lease_no = 'LSO-DEMO-CLOSED60';
