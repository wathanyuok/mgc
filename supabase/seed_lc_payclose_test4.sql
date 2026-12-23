-- ============================================================================
-- SEED TEST: L/C — Pay & Close (ชุดที่ 4 · UUID ใหม่ ไม่ชนของเดิม)
-- เงื่อนไขให้ปุ่ม Pay & Close กดได้: status = Active + มี LC_FEE JE (Posted)
--
-- LC-SEED-PAY4: Active · THB 2,840,000 (rate 1 · เลข form ตรงกับ JE) · ค่าธรรมเนียม full_term 1.48%
--   fee = 2,840,000 × 1.48% = 42,032
--   seed ให้แล้ว: JE ค่าธรรมเนียม (LC_FEE Posted) + JE ภาระนอกงบ (LC_COMMITMENT Posted)
--
-- ทดสอบ: เปิดสัญญา → กด Pay & Close จะได้ 2 ใบอัตโนมัติ:
--   LC_SETTLE            : Dr 2121206 / Cr 1001201 (2,840,000) + Dr 5511101 / Cr 1191405 (42,032 · write-off prepaid)
--   LC_COMMITMENT_REVERSE: Dr 900200 / Cr 900100 (2,840,000 · กลับภาระนอกงบ)
--
-- รันซ้ำได้ (ลบของเดิมก่อนด้วย fixed UUID · je_lines cascade)
-- ============================================================================

BEGIN;

DELETE FROM journal_entries   WHERE source_id = 'e1000000-0000-0000-0000-000000000002';
DELETE FROM letters_of_credit WHERE id = 'e1000000-0000-0000-0000-000000000002';

-- 1) สัญญา L/C (Active)
INSERT INTO letters_of_credit (
  id, lc_no, name, finance_institution, lc_type, beneficiary, applicant,
  currency, amount_foreign, conversion_rate, amount,
  issue_date, expiry_date, transaction_date, term_days,
  fee_mode, fee_rate, engagement_fee, fee_amount,
  shared_limit_with_tr, status, payment_method, remark
) VALUES (
  'e1000000-0000-0000-0000-000000000002',
  'LC-SEED-PAY4', 'LC-SEED-PAY4', 'SCB', 'LC',
  'Toyota Motor Thailand', 'MGC-Asia',
  'THB', 2840000.00, 1.0000, 2840000.00,
  '2026-11-01', '2027-01-30', '2026-11-01', 90,
  'full_term', 1.4800, 0.00, 42032.00,
  TRUE, 'Active', 'bank_statement',
  'SEED: ทดสอบ Pay & Close ชุด 4 (THB 2,840,000 · rate 1)'
);

-- 2) JE ค่าธรรมเนียมแรกเข้า (LC_FEE · Posted) → hasUpfrontJE = true
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal
) VALUES (
  'e1000000-0000-0000-0000-000000000021',
  'JE-SEED-LCPAY4-FEE', 'LC_FEE', 'e1000000-0000-0000-0000-000000000002', NULL,
  '2026-11-01', 'Nov 2026', 'L/C Fee — LC-SEED-PAY4',
  42032.00, 42032.00, 'Posted', FALSE
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('e1000000-0000-0000-0000-000000000021', 1, '1191405', 'ค่าใช้จ่ายจ่ายล่วงหน้า-ค่าธรรมเนียม', 42032.00, 0, 'L/C fee prepaid (full_term)'),
('e1000000-0000-0000-0000-000000000021', 2, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 0, 42032.00, 'Payable to bank');

-- 3) JE ภาระนอกงบ (LC_COMMITMENT · Posted) → ไว้ให้ Pay & Close กลับรายการ
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal
) VALUES (
  'e1000000-0000-0000-0000-000000000022',
  'JE-SEED-LCPAY4-CMT', 'LC_COMMITMENT', 'e1000000-0000-0000-0000-000000000002', NULL,
  '2026-11-01', 'Nov 2026', 'L/C Commitment (Off-Balance) — LC-SEED-PAY4',
  2840000.00, 2840000.00, 'Posted', FALSE
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('e1000000-0000-0000-0000-000000000022', 1, '900100', 'Contingent Liability — L/C (Off-Balance memo)', 2840000.00, 0, 'L/C commitment (off-balance)'),
('e1000000-0000-0000-0000-000000000022', 2, '900200', 'Contra — L/C Commitment (Off-Balance memo)', 0, 2840000.00, 'Contra — off-balance');

COMMIT;

-- ตรวจผล (ก่อนกด Pay & Close ควรเห็น 2 ใบ: LC_FEE + LC_COMMITMENT):
-- SELECT je_number, source_type, status, total_dr FROM journal_entries
-- WHERE source_id = 'e1000000-0000-0000-0000-000000000002' ORDER BY je_number;
