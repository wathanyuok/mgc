-- ============================================================================
-- SEED TEST: Leasing Other (ไม่ใช้สินเชื่อ) Inception — 4 เคส
--   mode=other · บัญชีอาคาร (ROU 1431102 / หนี้สิน 2322102) · ไม่มี CA/MA · subsidiary บนสัญญาเอง
--   Active · ยังไม่ลง JE → กด "ลงบัญชีวันแรก" เอง
--
--   Day-1 JE: Dr 1431102 ROU = principal · Cr 2322102 = ต้น−upfront−prepaid · Cr 1001201 = upfront/prepaid
--
--   LSO-C1 : เคส 1 — ไม่มี upfront/prepaid  → Cr 2322102 = 1,000,000
--   LSO-C2 : เคส 2 — upfront 100,000        → Cr 2322102 = 900,000 · Cr 1001201 = 100,000
--   LSO-C3 : เคส 3 — prepaid 50,000         → Cr 2322102 = 950,000 · Cr 1001201 = 50,000
--   LSO-C4 : เคส 4 — upfront 100,000 + prepaid 50,000 → Cr 2322102 = 850,000 · Cr 1001201 = 100,000 + 50,000
--
-- รันซ้ำได้ (fixed UUID)
-- ============================================================================

BEGIN;

DELETE FROM journal_entries WHERE source_id IN (
  '1ea52000-0000-0000-0000-0000000000f1','1ea52000-0000-0000-0000-0000000000f2',
  '1ea52000-0000-0000-0000-0000000000f3','1ea52000-0000-0000-0000-0000000000f4');
DELETE FROM leases WHERE id IN (
  '1ea52000-0000-0000-0000-0000000000f1','1ea52000-0000-0000-0000-0000000000f2',
  '1ea52000-0000-0000-0000-0000000000f3','1ea52000-0000-0000-0000-0000000000f4');

-- acct_cards อาคาร (ใช้เหมือนกันทุกใบ)
-- [{"type":"RIGHT-OF-USE ASSET","gl":"1431102 ..."},{"type":"LEASE LIABILITY","gl":"2322102 ..."},
--  {"type":"CURRENT PORTION OF LEASE LIABILITY","gl":"2122102 ..."},{"type":"INTEREST EXPENSE","gl":"5513102 ..."}]

-- ── เคส 1: ไม่มี upfront/prepaid ──
INSERT INTO leases
  (id, lease_no, ca_id, subsidiary, mode, use_bank_loan, contract_number, contract_date, classification,
   payment_frequency, payment_start_date, end_date, payment_type, asset_type, asset_name, vendor,
   principal, annual_rate, discount_rate, term_months, start_date, upfront_payment, prepaid_amount, prepaid_periods,
   rou_useful_life, vat_rate, posting_lease, pay_eom, acct_cards, status, remark, created_at, updated_at)
VALUES
  ('1ea52000-0000-0000-0000-0000000000f1','LSO-C1',NULL,'MGC','other',false,'LSO-C1','2026-09-01','Finance',
   'Monthly','2026-10-01','2027-09-01','Fix Installment','อาคาร','อาคารสำนักงาน สีลม (เคส 1)','BMW Leasing (Thailand) Co., Ltd.',
   1000000,5,5,12,'2026-09-01',0,0,0,12,7,true,true,
   '[{"id":"ac-1","type":"RIGHT-OF-USE ASSET","gl":"1431102 สิทธิการใช้สินทรัพย์-อาคาร"},{"id":"ac-2","type":"LEASE LIABILITY","gl":"2322102 หนี้สินตามสัญญาเช่า ROU-อาคาร"},{"id":"ac-3","type":"CURRENT PORTION OF LEASE LIABILITY","gl":"2122102 หนี้สินตามสัญญาเช่า ROU-อาคาร - Current portion"},{"id":"ac-4","type":"INTEREST EXPENSE","gl":"5513102 ดอกเบี้ยจ่าย-สัญญาเช่า ROU อาคาร"}]'::jsonb,
   'Active','SEED Lease Other เคส 1: ไม่มี upfront/prepaid · กดลงบัญชีวันแรกเอง',now(),now());

-- ── เคส 2: upfront 100,000 ──
INSERT INTO leases
  (id, lease_no, ca_id, subsidiary, mode, use_bank_loan, contract_number, contract_date, classification,
   payment_frequency, payment_start_date, end_date, payment_type, asset_type, asset_name, vendor,
   principal, annual_rate, discount_rate, term_months, start_date, upfront_payment, prepaid_amount, prepaid_periods,
   rou_useful_life, vat_rate, posting_lease, pay_eom, acct_cards, status, remark, created_at, updated_at)
VALUES
  ('1ea52000-0000-0000-0000-0000000000f2','LSO-C2',NULL,'MGC','other',false,'LSO-C2','2026-09-01','Finance',
   'Monthly','2026-10-01','2027-09-01','Fix Installment','อาคาร','อาคารสำนักงาน สีลม (เคส 2)','BMW Leasing (Thailand) Co., Ltd.',
   1000000,5,5,12,'2026-09-01',100000,0,0,12,7,true,true,
   '[{"id":"ac-1","type":"RIGHT-OF-USE ASSET","gl":"1431102 สิทธิการใช้สินทรัพย์-อาคาร"},{"id":"ac-2","type":"LEASE LIABILITY","gl":"2322102 หนี้สินตามสัญญาเช่า ROU-อาคาร"},{"id":"ac-3","type":"CURRENT PORTION OF LEASE LIABILITY","gl":"2122102 หนี้สินตามสัญญาเช่า ROU-อาคาร - Current portion"},{"id":"ac-4","type":"INTEREST EXPENSE","gl":"5513102 ดอกเบี้ยจ่าย-สัญญาเช่า ROU อาคาร"}]'::jsonb,
   'Active','SEED Lease Other เคส 2: upfront 100,000 · กดลงบัญชีวันแรกเอง',now(),now());

-- ── เคส 3: prepaid 50,000 ──
INSERT INTO leases
  (id, lease_no, ca_id, subsidiary, mode, use_bank_loan, contract_number, contract_date, classification,
   payment_frequency, payment_start_date, end_date, payment_type, asset_type, asset_name, vendor,
   principal, annual_rate, discount_rate, term_months, start_date, upfront_payment, prepaid_amount, prepaid_periods,
   rou_useful_life, vat_rate, posting_lease, pay_eom, acct_cards, status, remark, created_at, updated_at)
VALUES
  ('1ea52000-0000-0000-0000-0000000000f3','LSO-C3',NULL,'MGC','other',false,'LSO-C3','2026-09-01','Finance',
   'Monthly','2026-10-01','2027-09-01','Fix Installment','อาคาร','อาคารสำนักงาน สีลม (เคส 3)','BMW Leasing (Thailand) Co., Ltd.',
   1000000,5,5,12,'2026-09-01',0,50000,1,12,7,true,true,
   '[{"id":"ac-1","type":"RIGHT-OF-USE ASSET","gl":"1431102 สิทธิการใช้สินทรัพย์-อาคาร"},{"id":"ac-2","type":"LEASE LIABILITY","gl":"2322102 หนี้สินตามสัญญาเช่า ROU-อาคาร"},{"id":"ac-3","type":"CURRENT PORTION OF LEASE LIABILITY","gl":"2122102 หนี้สินตามสัญญาเช่า ROU-อาคาร - Current portion"},{"id":"ac-4","type":"INTEREST EXPENSE","gl":"5513102 ดอกเบี้ยจ่าย-สัญญาเช่า ROU อาคาร"}]'::jsonb,
   'Active','SEED Lease Other เคส 3: prepaid 50,000 · กดลงบัญชีวันแรกเอง',now(),now());

-- ── เคส 4: upfront 100,000 + prepaid 50,000 ──
INSERT INTO leases
  (id, lease_no, ca_id, subsidiary, mode, use_bank_loan, contract_number, contract_date, classification,
   payment_frequency, payment_start_date, end_date, payment_type, asset_type, asset_name, vendor,
   principal, annual_rate, discount_rate, term_months, start_date, upfront_payment, prepaid_amount, prepaid_periods,
   rou_useful_life, vat_rate, posting_lease, pay_eom, acct_cards, status, remark, created_at, updated_at)
VALUES
  ('1ea52000-0000-0000-0000-0000000000f4','LSO-C4',NULL,'MGC','other',false,'LSO-C4','2026-09-01','Finance',
   'Monthly','2026-10-01','2027-09-01','Fix Installment','อาคาร','อาคารสำนักงาน สีลม (เคส 4)','BMW Leasing (Thailand) Co., Ltd.',
   1000000,5,5,12,'2026-09-01',100000,50000,1,12,7,true,true,
   '[{"id":"ac-1","type":"RIGHT-OF-USE ASSET","gl":"1431102 สิทธิการใช้สินทรัพย์-อาคาร"},{"id":"ac-2","type":"LEASE LIABILITY","gl":"2322102 หนี้สินตามสัญญาเช่า ROU-อาคาร"},{"id":"ac-3","type":"CURRENT PORTION OF LEASE LIABILITY","gl":"2122102 หนี้สินตามสัญญาเช่า ROU-อาคาร - Current portion"},{"id":"ac-4","type":"INTEREST EXPENSE","gl":"5513102 ดอกเบี้ยจ่าย-สัญญาเช่า ROU อาคาร"}]'::jsonb,
   'Active','SEED Lease Other เคส 4: upfront 100,000 + prepaid 50,000 · กดลงบัญชีวันแรกเอง',now(),now());

COMMIT;

-- ทดสอบ: เปิดแต่ละใบ (เมนู Leasing Other) → แท็บ Accounting → กด "ลงบัญชีวันแรก"
--   C1: Cr 2322102=1,000,000
--   C2: Cr 2322102=900,000 · Cr 1001201=100,000
--   C3: Cr 2322102=950,000 · Cr 1001201=50,000
--   C4: Cr 2322102=850,000 · Cr 1001201=100,000 + 50,000
