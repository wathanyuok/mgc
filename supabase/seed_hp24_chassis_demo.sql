-- =====================================================================
-- Seed: HP-24 — เลขตัวถังเว้นว่าง → Save → ระบบเติม 000
--   เติม field เท่าที่ DB มีจริง (base 0001 + alters ที่ยืนยันแล้ว)
--   *ตัด column จาก migration 0023/0024/0031 ที่ DB นี้ยังไม่ได้รัน
--    (jv_auto_approve, posting_lease, calc_interest_end,
--     include_balloon_installment, payment_timing)
--
--   HP-DEMO-CHASSIS : Draft · รถยนต์ · chassis_no = NULL · ผูก CA ที่มีอยู่
--
-- ทดสอบ: เปิด HP-DEMO-CHASSIS → Save (chassis ว่าง)
--   → ระบบใส่ "000" + toast "ใส่เลขตัวถัง 000 ไว้ก่อน · กลับมาแก้เมื่อรถมาถึง"
-- รันซ้ำได้
-- =====================================================================

delete from leases where lease_no = 'HP-DEMO-CHASSIS';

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
  'bbbb0024-0000-0000-0000-000000000024', 'HP-DEMO-CHASSIS',
  coalesce((select id from credit_agreements where status='Approved' order by created_at limit 1),
           (select id from credit_agreements order by created_at limit 1)),
  'hp', true,
  'รถยนต์', 'รถทดสอบ HP-24 (Toyota Vios)', 'บริษัท โตโยต้าทดสอบ จำกัด',
  1200000, 200000, 1000000, 1000000,
  5.5, 12, current_date - 5,
  0, null, 0,
  0, 0, 5.5,
  7, 'Monthly', 'ชำระปลายงวด', true,
  current_date - 5, null,
  'Draft', '[]'::jsonb, 'seed · HP-24 · chassis เว้นว่าง → Save เพื่อดู 000';

select lease_no, status, mode, asset_type, chassis_no,
       vehicle_price, down_payment, principal, annual_rate, term_months, vat_rate,
       (select ca_name from credit_agreements c where c.id = l.ca_id) as linked_ca
from leases l where l.lease_no = 'HP-DEMO-CHASSIS';
