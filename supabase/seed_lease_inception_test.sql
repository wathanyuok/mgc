-- ============================================================================
-- SEED TEST: Leasing (Finance Lease · ยานพาหนะ) — Inception / ลงบัญชีวันแรก
--
--   สถานะ: Active · ยัง "ไม่ได้ลง JE วันแรก" → เปิดหน้า Lease แล้วกดปุ่ม "ลงบัญชีวันแรก" เอง
--
--   JE Inception ที่คาดหวัง (mode=lease → ผังบัญชียานพาหนะ):
--     Dr 1431104 สิทธิการใช้สินทรัพย์-ยานพาหนะ (ROU)   1,000,000   = principal (ROU เต็ม)
--       Cr 2322104 หนี้สินตามสัญญาเช่า ROU-ยานพาหนะ       900,000   = principal − upfront (NPV)
--       Cr 1001201 C/A - BBL (เงินจ่ายล่วงหน้า upfront)    100,000
--
--   โครงครบ: MA → CA (วง LEASE · BBL · Approved) → Lease (mode=lease · Active)
--
-- รันซ้ำได้ (fixed UUID)
-- ============================================================================

BEGIN;

DELETE FROM journal_entries   WHERE source_id = '1ea50000-0000-0000-0000-0000000000f1';
DELETE FROM leases            WHERE id    = '1ea50000-0000-0000-0000-0000000000f1';
DELETE FROM credit_agreements WHERE id    = '1ea50000-0000-0000-0000-0000000000c1';
DELETE FROM ma_subsidiaries   WHERE ma_id = '1ea50000-0000-0000-0000-0000000000a1';
DELETE FROM master_agreements WHERE id    = '1ea50000-0000-0000-0000-0000000000a1';

-- ① Master Agreement (BBL)
INSERT INTO master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
VALUES
  ('1ea50000-0000-0000-0000-0000000000a1','BBL','MA-LEASEINC-BBL','MGC','Approved',
   '2026-01-01','2028-12-31',500000000,0);
INSERT INTO ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order) VALUES
  ('1ea50000-0000-0000-0000-0000000000a1','MGC',500000000,0,0);

-- ② Credit Agreement (วง LEASE · Approved)
INSERT INTO credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
VALUES
  ('1ea50000-0000-0000-0000-0000000000c1','1ea50000-0000-0000-0000-0000000000a1',
   'CA-LEASEINC (วง Leasing)','CA-LEASEINC','MGC',
   (SELECT id FROM facility_types WHERE code='LEASE' LIMIT 1),
   500000000,'THB','Term','BBL','2026-01-01','2028-12-31','Approved',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"RIGHT-OF-USE ASSET","gl":"1431104 สิทธิการใช้สินทรัพย์-ยานพาหนะ"},
     {"id":"ac-2","type":"LEASE LIABILITY","gl":"2322104 หนี้สินตามสัญญาเช่า ROU-ยานพาหนะ"},
     {"id":"ac-3","type":"CURRENT PORTION OF LEASE LIABILITY","gl":"2122104 หนี้สินตามสัญญาเช่า ROU-ยานพาหนะ - Current portion"},
     {"id":"ac-4","type":"INTEREST EXPENSE","gl":"5513104 ดอกเบี้ยจ่าย-สัญญาเช่า ROU ยานพาหนะ"}]'::jsonb);

-- ③ Lease (mode=lease · Finance · Active · ยังไม่ลง JE วันแรก)
INSERT INTO leases
  (id, lease_no, ca_id, subsidiary, mode, use_bank_loan, contract_number, contract_date, classification,
   payment_frequency, payment_start_date, end_date, payment_type, asset_type, asset_name,
   vendor, vehicle_price, down_payment, net_vehicle_cost, principal,
   annual_rate, term_months, start_date, upfront_payment, prepaid_amount,
   rou_useful_life, vat_rate, posting_lease, pay_eom,
   acct_cards, status, remark, created_at, updated_at)
VALUES
  ('1ea50000-0000-0000-0000-0000000000f1','LEASE-INC-01','1ea50000-0000-0000-0000-0000000000c1','MGC','lease',
   false,'LEASEINC-CONTRACT','2026-09-01','Finance',
   'Monthly','2026-10-01','2027-09-01','Fix Installment','ยานพาหนะ','รถตู้ Toyota Commuter',
   'BBL',1100000,100000,1000000,1000000,
   5,12,'2026-09-01',100000,0,
   12,7,true,true,
   '[{"id":"ac-1","type":"RIGHT-OF-USE ASSET","gl":"1431104 สิทธิการใช้สินทรัพย์-ยานพาหนะ"},
     {"id":"ac-2","type":"LEASE LIABILITY","gl":"2322104 หนี้สินตามสัญญาเช่า ROU-ยานพาหนะ"},
     {"id":"ac-3","type":"CURRENT PORTION OF LEASE LIABILITY","gl":"2122104 หนี้สินตามสัญญาเช่า ROU-ยานพาหนะ - Current portion"},
     {"id":"ac-4","type":"INTEREST EXPENSE","gl":"5513104 ดอกเบี้ยจ่าย-สัญญาเช่า ROU ยานพาหนะ"}]'::jsonb,
   'Active','SEED: ทดสอบลงบัญชีวันแรก (Inception) · ยังไม่ลง JE กดเอง',now(),now());

COMMIT;

-- ตรวจผล: เปิดหน้า Lease → LEASE-INC-01 → แท็บ Accounting → กด "ลงบัญชีวันแรก"
--   ควรได้ JE: Dr 1431104 = 1,000,000 · Cr 2322104 = 900,000 · Cr 1001201 = 100,000
