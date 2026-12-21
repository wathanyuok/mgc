-- ============================================================================
-- SEED TEST: L/C — Pay & Close (ชุดที่ 2 · UUID ใหม่ ไม่ชนของเดิม)
-- เงื่อนไขให้ปุ่ม Pay & Close กดได้: status = Active + มี LC_FEE JE (Posted)
--
-- LC-SEED-PAY2: Active · USD 50,000 @ 35.50 = 1,775,000 · ค่าธรรมเนียม full_term 1.48%
--   fee = 1,775,000 × 1.48% = 26,270
--   seed ไว้ให้แล้ว: JE ค่าธรรมเนียม (LC_FEE Posted) + JE ภาระนอกงบ (LC_COMMITMENT Posted)
--
-- ทดสอบ: เปิดสัญญา → กด Pay & Close จะได้ 2 ใบอัตโนมัติ:
--   LC_SETTLE           : Dr 2121206 / Cr 1001201 (1,775,000) + Dr 5511101 / Cr 1191405 (26,270)
--   LC_COMMITMENT_REVERSE: Dr 900200 / Cr 900100 (1,775,000)
--
-- รันซ้ำได้ (ลบของเดิมก่อนด้วย fixed UUID · je_lines cascade)
-- ============================================================================

BEGIN;

-- ล้าง seed เดิม (idempotent) — ลบ JE ทุกใบของ LC นี้ (รวม LC_SETTLE/LC_COMMITMENT_REVERSE จากรอบก่อน)
DELETE FROM journal_entries WHERE source_id = 'e0000000-0000-0000-0000-000000000001';
DELETE FROM letters_of_credit WHERE id = 'e0000000-0000-0000-0000-000000000001';

-- 1) สัญญา L/C (Active)
INSERT INTO letters_of_credit (
  id, lc_no, name, finance_institution, lc_type, beneficiary, applicant,
  currency, amount_foreign, conversion_rate, amount,
  issue_date, expiry_date, transaction_date, term_days,
  fee_mode, fee_rate, engagement_fee, fee_amount,
  shared_limit_with_tr, status, payment_method, remark
) VALUES (
  'e0000000-0000-0000-0000-000000000001',
  'LC-SEED-PAY2', 'LC-SEED-PAY2', 'KBANK', 'LC',
  'Mercedes-Benz (Thailand)', 'MGC-Asia',
  'USD', 50000.00, 35.5000, 1775000.00,
  '2026-11-01', '2027-01-30', '2026-11-01', 90,
  'full_term', 1.4800, 0.00, 26270.00,
  TRUE, 'Active', 'bank_statement',
  'SEED: ทดสอบ Pay & Close ชุด 2 (USD 50,000 @ 35.50)'
);

-- 2) JE ค่าธรรมเนียมแรกเข้า (LC_FEE · Posted) → hasUpfrontJE = true
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal
) VALUES (
  'e0000000-0000-0000-0000-000000000011',
  'JE-SEED-LCPAY2-FEE', 'LC_FEE', 'e0000000-0000-0000-0000-000000000001', NULL,
  '2026-11-01', 'Nov 2026', 'L/C Fee — LC-SEED-PAY2',
  26270.00, 26270.00, 'Posted', FALSE
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('e0000000-0000-0000-0000-000000000011', 1, '1191405', 'ค่าใช้จ่ายจ่ายล่วงหน้า-ค่าธรรมเนียม', 26270.00, 0, 'L/C fee prepaid (full_term)'),
('e0000000-0000-0000-0000-000000000011', 2, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 0, 26270.00, 'Payable to bank');

-- 3) JE ภาระนอกงบ (LC_COMMITMENT · Posted) → ไว้ให้ Pay & Close กลับรายการ
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal
) VALUES (
  'e0000000-0000-0000-0000-000000000012',
  'JE-SEED-LCPAY2-CMT', 'LC_COMMITMENT', 'e0000000-0000-0000-0000-000000000001', NULL,
  '2026-11-01', 'Nov 2026', 'L/C Commitment (Off-Balance) — LC-SEED-PAY2',
  1775000.00, 1775000.00, 'Posted', FALSE
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('e0000000-0000-0000-0000-000000000012', 1, '900100', 'Contingent Liability — L/C (Off-Balance memo)', 1775000.00, 0, 'L/C commitment (off-balance)'),
('e0000000-0000-0000-0000-000000000012', 2, '900200', 'Contra — L/C Commitment (Off-Balance memo)', 0, 1775000.00, 'Contra — off-balance');

COMMIT;

-- ตรวจผล:
-- SELECT je_number, source_type, status, total_dr FROM journal_entries
-- WHERE source_id = 'e0000000-0000-0000-0000-000000000001' ORDER BY je_number;
