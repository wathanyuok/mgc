-- =====================================================================
-- Seed: Hire Purchase (HP) พร้อมทดสอบ JE ครบ
--
--   HP-DEMO-SEED · รถ 1,500,000 − ดาวน์ 300,000 = เงินต้น 1,200,000
--     ดอกเบี้ย 5.5%/ปี · 12 งวด · VAT 7% · Active
--   acct_cards ว่าง → ใช้บัญชี default HP (1431106/1501106/1191204/2322106/5512113/2129102/1001201)
--
-- ── ทดสอบ ───────────────────────────────────────────────────────────
--   1. วันแรก (Inception) : แท็บ Schedule → "ลงบัญชีวันแรก"
--        Dr 1431106 + 1501106 + 1191204 / Cr 2322106 (ยอดรวม)
--   2. จ่ายรายงวด         : แท็บ Schedule → แถวงวด → "ลงบัญชีงวดนี้"
--        Dr 2322106 + 5512113 / Cr 1501106 + 2129102
--   3. ปิดก่อนกำหนด Rebate: Actions → ปิดก่อนกำหนด → ใส่ % ส่วนลด
--        Dr 2322106 + 5512113 + 1191204 / Cr 1501106 + 1191204 + 1001201
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- cleanup
delete from journal_entries
  where source_type in ('LEASE_DAY1','LEASE_REBATE','LEASE_DEPR','LEASE_REMEASURE')
    and source_id in (select id from leases where lease_no = 'HP-DEMO-SEED');
delete from leases where lease_no = 'HP-DEMO-SEED';

-- HP contract (Active)
-- ⚠ HP (mode<>'other') ต้องมี ca_id — ดึง CA ที่มีอยู่มาใช้ (Active/Approved ก่อน · ไม่มีก็เอาตัวแรก)
insert into leases
  (id, lease_no, ca_id, mode, use_bank_loan, asset_type, asset_name, vendor,
   vehicle_price, down_payment, net_vehicle_cost, principal, annual_rate, term_months,
   start_date, contract_date, vat_rate, payment_frequency, payment_type, pay_eom,
   status, acct_cards, remark)
select
  'ffff0001-0000-0000-0000-0000000000a1', 'HP-DEMO-SEED',
  coalesce(
    (select id from credit_agreements where status = 'Approved' order by created_at limit 1),
    (select id from credit_agreements order by created_at limit 1)
  ),
  'hp', true, 'ยานพาหนะ', 'รถทดสอบ HP (Toyota)', 'ผู้ขายทดสอบ',
  1500000, 300000, 1200000, 1200000, 5.5, 12,
  '2026-01-31', '2026-01-31', 7, 'Monthly', 'ชำระปลายงวด', true,
  'Active', '[]'::jsonb, 'seed · HP demo · ลงบัญชีวันแรก + จ่ายรายงวด + Rebate';

-- ตรวจผล
select lease_no, status, mode, principal, annual_rate, term_months, vat_rate
from leases where lease_no = 'HP-DEMO-SEED';
