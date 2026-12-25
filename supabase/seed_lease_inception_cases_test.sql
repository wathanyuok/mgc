-- ============================================================================
-- SEED TEST: Lease Inception (ลงบัญชีวันแรก) — เคสที่เหลือ 1, 3, 4
--   (เคส 2 "มี Upfront อย่างเดียว" อยู่ใน seed_lease_inception_test.sql แล้ว = LEASE-INC-01)
--
--   ทุกใบ: Finance Lease · ยานพาหนะ · Active · principal 1,000,000 · ยังไม่ลง JE (กดเอง)
--   Day-1 JE (mode=lease): Dr 1431104 ROU = principal · Cr 2322104 = ต้น−upfront−prepaid · Cr 1001201 = upfront/prepaid
--
--   LEASE-INC-C1 : เคส 1 — ไม่มี upfront, ไม่มี prepaid
--       → Dr 1431104 = 1,000,000 · Cr 2322104 = 1,000,000
--   LEASE-INC-C3 : เคส 3 — prepaid 50,000 (งวดท้ายจ่ายล่วงหน้า)
--       → Dr 1431104 = 1,000,000 · Cr 2322104 = 950,000 · Cr 1001201 = 50,000
--   LEASE-INC-C4 : เคส 4 — upfront 100,000 + prepaid 50,000
--       → Dr 1431104 = 1,000,000 · Cr 2322104 = 850,000 · Cr 1001201 = 100,000 + 50,000
--
-- รันซ้ำได้ (fixed UUID)
-- ============================================================================

BEGIN;

DELETE FROM journal_entries   WHERE source_id IN (
  '1ea51000-0000-0000-0000-0000000000f1','1ea51000-0000-0000-0000-0000000000f3','1ea51000-0000-0000-0000-0000000000f4');
DELETE FROM leases            WHERE id IN (
  '1ea51000-0000-0000-0000-0000000000f1','1ea51000-0000-0000-0000-0000000000f3','1ea51000-0000-0000-0000-0000000000f4');
DELETE FROM credit_agreements WHERE id    = '1ea51000-0000-0000-0000-0000000000c1';
DELETE FROM ma_subsidiaries   WHERE ma_id = '1ea51000-0000-0000-0000-0000000000a1';
DELETE FROM master_agreements WHERE id    = '1ea51000-0000-0000-0000-0000000000a1';

-- MA + CA (วง LEASE · BBL · Approved)
INSERT INTO master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
VALUES
  ('1ea51000-0000-0000-0000-0000000000a1','BBL','MA-LEASECASE-BBL','MGC','Approved',
   '2026-01-01','2028-12-31',500000000,0);
INSERT INTO ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order) VALUES
  ('1ea51000-0000-0000-0000-0000000000a1','MGC',500000000,0,0);

INSERT INTO credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
VALUES
  ('1ea51000-0000-0000-0000-0000000000c1','1ea51000-0000-0000-0000-0000000000a1',
   'CA-LEASECASE (วง Leasing)','CA-LEASECASE','MGC',
   (SELECT id FROM facility_types WHERE code='LEASE' LIMIT 1),
   500000000,'THB','Term','BBL','2026-01-01','2028-12-31','Approved',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"RIGHT-OF-USE ASSET","gl":"1431104 สิทธิการใช้สินทรัพย์-ยานพาหนะ"},
     {"id":"ac-2","type":"LEASE LIABILITY","gl":"2322104 หนี้สินตามสัญญาเช่า ROU-ยานพาหนะ"},
     {"id":"ac-3","type":"CURRENT PORTION OF LEASE LIABILITY","gl":"2122104 หนี้สินตามสัญญาเช่า ROU-ยานพาหนะ - Current portion"},
     {"id":"ac-4","type":"INTEREST EXPENSE","gl":"5513104 ดอกเบี้ยจ่าย-สัญญาเช่า ROU ยานพาหนะ"}]'::jsonb);

-- lease template (เหมือนกันทุกใบ ต่างแค่ upfront_payment / prepaid_amount)
-- ── เคส 1: ไม่มี upfront, ไม่มี prepaid ──
INSERT INTO leases
  (id, lease_no, ca_id, subsidiary, mode, use_bank_loan, contract_number, contract_date, classification,
   payment_frequency, payment_start_date, end_date, payment_type, asset_type, asset_name,
   vendor, vehicle_price, down_payment, net_vehicle_cost, principal,
   annual_rate, term_months, start_date, upfront_payment, prepaid_amount, prepaid_periods,
   rou_useful_life, vat_rate, posting_lease, pay_eom, acct_cards, status, remark, created_at, updated_at)
VALUES
  ('1ea51000-0000-0000-0000-0000000000f1','LEASE-INC-C1','1ea51000-0000-0000-0000-0000000000c1','MGC','lease',
   false,'LEASEINC-C1','2026-09-01','Finance','Monthly','2026-10-01','2027-09-01','Fix Installment','ยานพาหนะ','รถตู้ Toyota Commuter (เคส 1)',
   'BBL',1000000,0,1000000,1000000,5,12,'2026-09-01',0,0,0,12,7,true,true,
   '[{"id":"ac-1","type":"RIGHT-OF-USE ASSET","gl":"1431104 สิทธิการใช้สินทรัพย์-ยานพาหนะ"},{"id":"ac-2","type":"LEASE LIABILITY","gl":"2322104 หนี้สินตามสัญญาเช่า ROU-ยานพาหนะ"},{"id":"ac-3","type":"CURRENT PORTION OF LEASE LIABILITY","gl":"2122104 หนี้สินตามสัญญาเช่า ROU-ยานพาหนะ - Current portion"},{"id":"ac-4","type":"INTEREST EXPENSE","gl":"5513104 ดอกเบี้ยจ่าย-สัญญาเช่า ROU ยานพาหนะ"}]'::jsonb,
   'Active','SEED เคส 1: ไม่มี upfront/prepaid · กดลงบัญชีวันแรกเอง',now(),now());

-- ── เคส 3: prepaid 50,000 (งวดท้ายจ่ายล่วงหน้า) ──
INSERT INTO leases
  (id, lease_no, ca_id, subsidiary, mode, use_bank_loan, contract_number, contract_date, classification,
   payment_frequency, payment_start_date, end_date, payment_type, asset_type, asset_name,
   vendor, vehicle_price, down_payment, net_vehicle_cost, principal,
   annual_rate, term_months, start_date, upfront_payment, prepaid_amount, prepaid_periods,
   rou_useful_life, vat_rate, posting_lease, pay_eom, acct_cards, status, remark, created_at, updated_at)
VALUES
  ('1ea51000-0000-0000-0000-0000000000f3','LEASE-INC-C3','1ea51000-0000-0000-0000-0000000000c1','MGC','lease',
   false,'LEASEINC-C3','2026-09-01','Finance','Monthly','2026-10-01','2027-09-01','Fix Installment','ยานพาหนะ','รถตู้ Toyota Commuter (เคส 3)',
   'BBL',1000000,0,1000000,1000000,5,12,'2026-09-01',0,50000,1,12,7,true,true,
   '[{"id":"ac-1","type":"RIGHT-OF-USE ASSET","gl":"1431104 สิทธิการใช้สินทรัพย์-ยานพาหนะ"},{"id":"ac-2","type":"LEASE LIABILITY","gl":"2322104 หนี้สินตามสัญญาเช่า ROU-ยานพาหนะ"},{"id":"ac-3","type":"CURRENT PORTION OF LEASE LIABILITY","gl":"2122104 หนี้สินตามสัญญาเช่า ROU-ยานพาหนะ - Current portion"},{"id":"ac-4","type":"INTEREST EXPENSE","gl":"5513104 ดอกเบี้ยจ่าย-สัญญาเช่า ROU ยานพาหนะ"}]'::jsonb,
   'Active','SEED เคส 3: prepaid 50,000 · กดลงบัญชีวันแรกเอง',now(),now());

-- ── เคส 4: upfront 100,000 + prepaid 50,000 ──
INSERT INTO leases
  (id, lease_no, ca_id, subsidiary, mode, use_bank_loan, contract_number, contract_date, classification,
   payment_frequency, payment_start_date, end_date, payment_type, asset_type, asset_name,
   vendor, vehicle_price, down_payment, net_vehicle_cost, principal,
   annual_rate, term_months, start_date, upfront_payment, prepaid_amount, prepaid_periods,
   rou_useful_life, vat_rate, posting_lease, pay_eom, acct_cards, status, remark, created_at, updated_at)
VALUES
  ('1ea51000-0000-0000-0000-0000000000f4','LEASE-INC-C4','1ea51000-0000-0000-0000-0000000000c1','MGC','lease',
   false,'LEASEINC-C4','2026-09-01','Finance','Monthly','2026-10-01','2027-09-01','Fix Installment','ยานพาหนะ','รถตู้ Toyota Commuter (เคส 4)',
   'BBL',1100000,100000,1000000,1000000,5,12,'2026-09-01',100000,50000,1,12,7,true,true,
   '[{"id":"ac-1","type":"RIGHT-OF-USE ASSET","gl":"1431104 สิทธิการใช้สินทรัพย์-ยานพาหนะ"},{"id":"ac-2","type":"LEASE LIABILITY","gl":"2322104 หนี้สินตามสัญญาเช่า ROU-ยานพาหนะ"},{"id":"ac-3","type":"CURRENT PORTION OF LEASE LIABILITY","gl":"2122104 หนี้สินตามสัญญาเช่า ROU-ยานพาหนะ - Current portion"},{"id":"ac-4","type":"INTEREST EXPENSE","gl":"5513104 ดอกเบี้ยจ่าย-สัญญาเช่า ROU ยานพาหนะ"}]'::jsonb,
   'Active','SEED เคส 4: upfront 100,000 + prepaid 50,000 · กดลงบัญชีวันแรกเอง',now(),now());

COMMIT;

-- ทดสอบ: เปิดแต่ละใบ → แท็บ Accounting → กด "ลงบัญชีวันแรก"
--   C1: Cr 2322104=1,000,000
--   C3: Cr 2322104=950,000 · Cr 1001201=50,000
--   C4: Cr 2322104=850,000 · Cr 1001201=100,000 + 50,000
