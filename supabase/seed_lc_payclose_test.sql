-- ============================================================================
-- SEED TEST: L/C — Pay & Close (จ่ายผู้รับประโยชน์)
-- เงื่อนไขให้ปุ่ม Pay & Close กดได้: status = Active + มี LC_FEE JE (Posted)
--
-- LC-SEED-PAY: Active · amount 3,550,000 (USD 100,000 @ 35.50) · ค่าธรรมเนียม full_term 1.48%
--   seed ไว้ให้แล้ว: JE ค่าธรรมเนียม (LC_FEE Posted) + JE ภาระนอกงบ (LC_COMMITMENT Posted)
--
-- ทดสอบ: เปิดสัญญา → กดปุ่ม Pay & Close จะได้ JE LC_SETTLE:
--   (1) Dr 2121206 เจ้าหนี้ต่างประเทศ / Cr 1001201 ธนาคาร   ← จ่ายผู้รับประโยชน์
--   (2) Dr 900200 / Cr 900100 (memo)                        ← กลับภาระนอกงบ (auto)
--   (3) write-off Prepaid Fee คงเหลือ → Dr 5511101 / Cr 1191405
--
-- รันซ้ำได้ (ลบของเดิมก่อนด้วย fixed UUID · je_lines cascade ตาม journal_entries)
-- ============================================================================

BEGIN;

-- ล้าง seed เดิม (idempotent) — ลบ JE ของ LC นี้ทั้งหมด (รวม LC_SETTLE ที่อาจเกิดจากทดสอบรอบก่อน)
DELETE FROM journal_entries WHERE source_id = 'd0000000-0000-0000-0000-000000000001';
DELETE FROM letters_of_credit WHERE id = 'd0000000-0000-0000-0000-000000000001';

-- 1) สัญญา L/C (Active)
INSERT INTO letters_of_credit (
  id, lc_no, name, finance_institution, lc_type, beneficiary, applicant,
  currency, amount_foreign, conversion_rate, amount,
  issue_date, expiry_date, transaction_date, term_days,
  fee_mode, fee_rate, engagement_fee, fee_amount,
  shared_limit_with_tr, status, payment_method, remark
) VALUES (
  'd0000000-0000-0000-0000-000000000001',
  'LC-SEED-PAY', 'LC-SEED-PAY', 'BBL', 'LC',
  'BMW (Thailand) Co., Ltd.', 'MGC-Asia',
  'USD', 100000.00, 35.5000, 3550000.00,
  '2026-11-01', '2027-01-30', '2026-11-01', 90,
  'full_term', 1.4800, 0.00, 52540.00,
  TRUE, 'Active', 'bank_statement',
  'SEED: ทดสอบ Pay & Close (จ่ายผู้รับประโยชน์ + กลับภาระนอกงบ)'
);

-- 2) JE ค่าธรรมเนียมแรกเข้า (LC_FEE · Posted) — ให้ hasUpfrontJE = true → ปุ่ม Pay & Close กดได้
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal
) VALUES (
  'd0000000-0000-0000-0000-000000000011',
  'JE-SEED-LCPAY-FEE', 'LC_FEE', 'd0000000-0000-0000-0000-000000000001', NULL,
  '2026-11-01', 'Nov 2026', 'L/C Fee — LC-SEED-PAY',
  52540.00, 52540.00, 'Posted', FALSE
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('d0000000-0000-0000-0000-000000000011', 1, '1191405', 'ค่าใช้จ่ายจ่ายล่วงหน้า-ค่าธรรมเนียม', 52540.00, 0, 'L/C fee prepaid (full_term)'),
('d0000000-0000-0000-0000-000000000011', 2, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 0, 52540.00, 'Payable to bank');

-- 3) JE ภาระนอกงบ (LC_COMMITMENT · Posted) — ไว้ให้ Pay & Close กลับรายการ
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal
) VALUES (
  'd0000000-0000-0000-0000-000000000012',
  'JE-SEED-LCPAY-CMT', 'LC_COMMITMENT', 'd0000000-0000-0000-0000-000000000001', NULL,
  '2026-11-01', 'Nov 2026', 'L/C Commitment (Off-Balance) — LC-SEED-PAY',
  3550000.00, 3550000.00, 'Posted', FALSE
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('d0000000-0000-0000-0000-000000000012', 1, '900100', 'Contingent Liability — L/C (Off-Balance memo)', 3550000.00, 0, 'L/C commitment (off-balance)'),
('d0000000-0000-0000-0000-000000000012', 2, '900200', 'Contra — L/C Commitment (Off-Balance memo)', 0, 3550000.00, 'Contra — off-balance');

COMMIT;

-- ตรวจผล:
-- SELECT lc_no, status, amount, fee_amount FROM letters_of_credit
-- WHERE id = 'd0000000-0000-0000-0000-000000000001';
-- SELECT je_number, source_type, status, total_dr FROM journal_entries
-- WHERE source_id = 'd0000000-0000-0000-0000-000000000001' ORDER BY je_number;
