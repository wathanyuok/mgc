-- ============================================================================
-- SEED TEST: PN — ลงบัญชีดอกเบี้ยค้างจ่าย (PN_ACCRUED)
-- เงื่อนไขให้ปุ่ม "ลงบัญชีงวดนี้" (ดอกเบี้ย) กดได้: PN Active + มี PN_DRAWDOWN posted
--
-- PN-ACCR-01: Active · 5,000,000 · 6.90% · 01/11/2026 → 31/12/2026 (2 งวด)
--   ตารางดอกเบี้ยคำนวณฝั่ง UI เอง: งวด 1 ≈ 27,410.96 · งวด 2 ≈ 29,301.37
--   seed ไว้ให้แล้ว: JE เบิกเงิน (PN_DRAWDOWN Posted) → pnDrawdownPosted = true
--
-- ทดสอบ: แท็บ Schedule Calculate → แต่ละงวดกด "ลงบัญชีงวดนี้"
--   → ได้ JE PN_ACCRUED: Dr 5512109 ดอกเบี้ยจ่าย-PN / Cr 2197109 ดอกเบี้ยค้างจ่าย
--   (ระบบลงใบกลับรายการต้นเดือนถัดไปให้อัตโนมัติด้วย)
--
-- ทดสอบ guard ส่วนกลางด้วย: push JE ดอกเบี้ยเข้า NS → Reverse → ลงงวดเดิมใหม่
--   ต้อง push ใบกลับก่อนถึงจะลงใหม่ได้
--
-- รันซ้ำได้ (ลบของเดิมก่อนด้วย fixed UUID · je_lines cascade)
-- ============================================================================

BEGIN;

-- ล้าง seed เดิม (idempotent) — ลบ JE ทุกใบของ PN นี้ (รวม PN_ACCRUED จากการทดสอบรอบก่อน)
DELETE FROM journal_entries  WHERE source_id = 'f0000000-0000-0000-0000-000000000001';
DELETE FROM promissory_notes WHERE id = 'f0000000-0000-0000-0000-000000000001';

-- 1) สัญญา PN (Active)
INSERT INTO promissory_notes (
  id, name, pn_number, ca_id, finance_institution, facility_type_id,
  transaction_date, maturity_date, term_days, amount, currency,
  effective_rate, reference_contract, status, remark
) VALUES (
  'f0000000-0000-0000-0000-000000000001',
  'PN-ACCR-01', 'PNTEST-ACCR-01', NULL, 'BBL',
  (SELECT id FROM facility_types WHERE code = 'PN' LIMIT 1),
  '2026-11-01', '2026-12-31', 60, 5000000.00, 'THB',
  6.9000, NULL, 'Active',
  'SEED: ทดสอบลงบัญชีดอกเบี้ยค้างจ่าย (PN_ACCRUED)'
);

-- 2) JE เบิกเงิน (PN_DRAWDOWN · Posted) → pnDrawdownPosted = true → ปุ่มลงดอกเบี้ยกดได้
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal
) VALUES (
  'f0000000-0000-0000-0000-000000000011',
  'JE-SEED-PNACCR-DD', 'PN_DRAWDOWN', 'f0000000-0000-0000-0000-000000000001', NULL,
  '2026-11-01', 'Nov 2026', 'PN-ACCR-01 — P/N Drawdown (เบิกใช้วงเงิน)',
  5000000.00, 5000000.00, 'Posted', FALSE
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('f0000000-0000-0000-0000-000000000011', 1, '1001201', 'C/A - BBL#181-3-11063-0', 5000000.00, 0, 'Cash received from P/N drawdown'),
('f0000000-0000-0000-0000-000000000011', 2, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 0, 5000000.00, 'Note Payable — P/N principal');

COMMIT;

-- ตรวจผล:
-- SELECT name, status, amount, effective_rate FROM promissory_notes
-- WHERE id = 'f0000000-0000-0000-0000-000000000001';
-- SELECT je_number, source_type, status FROM journal_entries
-- WHERE source_id = 'f0000000-0000-0000-0000-000000000001' ORDER BY je_number;
