-- ============================================================================
-- SEED TEST: L/C — เปิด L/C (ค่าธรรมเนียม) + บันทึกภาระนอกงบ (Off-Balance)
-- ปุ่มเดียว "ลงบัญชีค่าธรรมเนียมแรกเข้า" โพสต์ JE ที่มี 2 เหตุการณ์:
--   (1) ค่าธรรมเนียมแรกเข้า : Dr 1191405 Prepaid Fee / Cr 2121206 Bank Payable
--   (2) ภาระนอกงบ (auto)    : Dr 900100 Contingent / Cr 900200 Contra
-- หลังโพสต์ → status Approved → Active
--
-- 2 แบบ (ต่าง fee_mode):
--   LC-SEED-01  fee_mode = full_term            (ค่าธรรมเนียมเต็มอายุสัญญา)
--   LC-SEED-02  fee_mode = engagement_prorated  (Engagement Fee + pro-rated ตามวันใช้จริง)
--
-- ทั้งคู่ status = Approved · ยังไม่โพสต์ Fee JE → เปิดสัญญาแล้วกดปุ่มได้เลย
-- รันซ้ำได้ (ลบของเดิมก่อนด้วย fixed UUID)
-- ============================================================================

BEGIN;

-- ล้าง seed เดิม (idempotent) + JE ที่เคยโพสต์จากการทดสอบรอบก่อน (lines cascade)
DELETE FROM journal_entries
  WHERE source_id IN ('c0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002');
DELETE FROM letters_of_credit
  WHERE id IN ('c0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002');

-- 1) LC-SEED-01 — fee_mode = full_term
INSERT INTO letters_of_credit (
  id, lc_no, name, finance_institution, lc_type, beneficiary, applicant,
  currency, amount_foreign, conversion_rate, amount,
  issue_date, expiry_date, transaction_date, term_days,
  fee_mode, fee_rate, engagement_fee, fee_amount,
  shared_limit_with_tr, status, payment_method, remark
) VALUES (
  'c0000000-0000-0000-0000-000000000001',
  'LC-SEED-01', 'LC-SEED-01', 'BBL', 'LC',
  'BMW (Thailand) Co., Ltd.', 'MGC-Asia',
  'USD', 100000.00, 35.5000, 3550000.00,
  '2026-11-01', '2027-01-30', '2026-11-01', 90,
  'full_term', 1.4800, 0.00, 0.00,
  TRUE, 'Approved', 'bank_statement',
  'SEED: ทดสอบค่าธรรมเนียม L/C + ภาระนอกงบ (full_term)'
);

-- 2) LC-SEED-02 — fee_mode = engagement_prorated (มี Engagement Fee)
INSERT INTO letters_of_credit (
  id, lc_no, name, finance_institution, lc_type, beneficiary, applicant,
  currency, amount_foreign, conversion_rate, amount,
  issue_date, expiry_date, transaction_date, term_days,
  fee_mode, fee_rate, engagement_fee, fee_amount,
  shared_limit_with_tr, status, payment_method, remark
) VALUES (
  'c0000000-0000-0000-0000-000000000002',
  'LC-SEED-02', 'LC-SEED-02', 'KBANK', 'LC',
  'Mercedes-Benz (Thailand)', 'MGC-Asia',
  'USD', 200000.00, 35.5000, 7100000.00,
  '2026-11-15', '2027-02-13', '2026-11-15', 90,
  'engagement_prorated', 1.4800, 5000.00, 0.00,
  TRUE, 'Approved', 'bank_statement',
  'SEED: ทดสอบค่าธรรมเนียม L/C + ภาระนอกงบ (engagement + pro-rated)'
);

COMMIT;

-- ตรวจผล:
-- SELECT lc_no, status, fee_mode, amount, fee_rate, engagement_fee FROM letters_of_credit
-- WHERE id IN ('c0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002');
--
-- ทดสอบ: เปิดสัญญา → กด "📋 ลงบัญชีค่าธรรมเนียมแรกเข้า"
--   → ดู JE: Dr 1191405 / Cr 2121206 (ค่าธรรมเนียม) + Dr 900100 / Cr 900200 (ภาระนอกงบ auto)
--   → status กลายเป็น Active
