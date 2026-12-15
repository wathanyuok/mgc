-- =====================================================================
-- Seed: LSO-59 — จบสัญญา Lease Other เมื่อครบกำหนด
--
--   LSO-DEMO-CLOSE : mode=other (Lease Other · ไม่ใช้สินเชื่อ) · อาคาร
--     Active · ca_id = NULL (constraint: mode='other' ต้อง NULL)
--
-- ทดสอบ: เปิด LSO-DEMO-CLOSE → เปลี่ยน Status เป็น Closed → Save
--   → สถานะเป็น Closed · (คืนอาคารให้ Lessor ตาม BRD = ผลเชิงธุรกิจ)
--   → แท็บ Maturity Profile → Outstanding = 0
--
-- *NBV=0 จริงต้องโพสต์ค่าเสื่อมครบทุกงวดก่อน · seed นี้ให้ Active พร้อมปิด
-- รันซ้ำได้ (idempotent)
-- =====================================================================

delete from leases where lease_no = 'LSO-DEMO-CLOSE';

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
  'eeee0059-0000-0000-0000-0000000000f1', 'LSO-DEMO-CLOSE',
  null, 'other', false,
  'อาคาร', 'อาคารสำนักงานเช่า LSO-59', 'บริษัท ผู้ให้เช่าอาคารทดสอบ จำกัด',
  null, null, null, 3600000,
  0, 4.0, 36, current_date - 400,
  0, null, 0,
  0, 0,
  7, 'Monthly', 'ชำระปลายงวด', true,
  current_date - 400, null,
  'Active', '[]'::jsonb, 'seed · LSO-59 · Lease Other → เปลี่ยนเป็น Closed');

select lease_no, status, mode, use_bank_loan, asset_type, principal, ca_id
from leases where lease_no = 'LSO-DEMO-CLOSE';
