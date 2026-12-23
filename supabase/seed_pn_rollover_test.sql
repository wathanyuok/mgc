-- ============================================================================
-- SEED TEST: PN — Roll Over (ต่ออายุ · reclass JE ไม่มีเงินสด)
-- เงื่อนไขให้ปุ่ม "Roll Over" กดได้: PN Active + มี maturity_date + มี PN_DRAWDOWN posted
--
-- PN-ROLL-01: Active · 5,000,000 · 6.90% · 01/11/2026 → 31/12/2026
--   seed ไว้ให้: JE เบิกเงิน (PN_DRAWDOWN Posted)
--
-- ทดสอบ:
--   1) เปิด PN-ROLL-01 → กดปุ่ม "Roll Over" → กรอก Maturity ใหม่ → ยืนยัน
--      → ระบบสร้าง PN ใหม่ (Draft) · amount = 5,000,000 + ดอกค้าง (ทบเข้าต้น)
--      → PN เดิมเปลี่ยนสถานะเป็น "Roll Over"
--   2) เปิด PN ใหม่ → อนุมัติ → กดปุ่ม "ลงบัญชี Roll Over (reclass)"
--      → ได้ JE PN_ROLLOVER (ไม่มีเงินสด):
--           Dr 2142101 (ล้างตั๋วเดิม 5,000,000)
--           Dr 2197109 (ทบดอกค้าง … )
--             Cr 2142101 (ตั้งตั๋วใหม่ 5,000,000 + ดอก)
--      → ไม่มีบรรทัด Cash (1001201) · กันนับเงินสด+หนี้ซ้ำ
--
-- รันซ้ำได้ (ลบของเดิมก่อนด้วย fixed UUID · je_lines cascade)
-- หมายเหตุ: ตั๋วใหม่ที่เกิดจาก Roll Over เป็น UUID สุ่ม (ไม่ fixed) — ลบด้วย rollover_parent_id
-- ============================================================================

BEGIN;

-- ล้าง seed เดิม + ตั๋วลูกที่เคยต่อจากมัน (idempotent)
DELETE FROM journal_entries
 WHERE source_id IN (
   SELECT id FROM promissory_notes
   WHERE id = 'f0000000-0000-0000-0000-000000000002'
      OR rollover_parent_id = 'f0000000-0000-0000-0000-000000000002'
 );
DELETE FROM promissory_notes WHERE rollover_parent_id = 'f0000000-0000-0000-0000-000000000002';
DELETE FROM promissory_notes WHERE id = 'f0000000-0000-0000-0000-000000000002';

-- 1) สัญญา PN (Active · พร้อม Roll Over)
INSERT INTO promissory_notes (
  id, name, pn_number, ca_id, finance_institution, facility_type_id,
  transaction_date, maturity_date, term_days, amount, currency,
  effective_rate, reference_contract, status, remark
) VALUES (
  'f0000000-0000-0000-0000-000000000002',
  'PN-ROLL-01', 'PNTEST-ROLL-01', NULL, 'BBL',
  (SELECT id FROM facility_types WHERE code = 'PN' LIMIT 1),
  '2026-11-01', '2026-12-31', 60, 5000000.00, 'THB',
  6.9000, NULL, 'Active',
  'SEED: ทดสอบ Roll Over (reclass · ไม่มีเงินสด)'
);

-- 2) JE เบิกเงิน (PN_DRAWDOWN · Posted) → ตั๋วมีหนี้จริงให้ reclass ตอน Roll Over
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal
) VALUES (
  'f0000000-0000-0000-0000-000000000021',
  'JE-SEED-PNROLL-DD', 'PN_DRAWDOWN', 'f0000000-0000-0000-0000-000000000002', NULL,
  '2026-11-01', 'Nov 2026', 'PN-ROLL-01 — P/N Drawdown (เบิกใช้วงเงิน)',
  5000000.00, 5000000.00, 'Posted', FALSE
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('f0000000-0000-0000-0000-000000000021', 1, '1001201', 'C/A - BBL#181-3-11063-0', 5000000.00, 0, 'Cash received from P/N drawdown'),
('f0000000-0000-0000-0000-000000000021', 2, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 0, 5000000.00, 'Note Payable — P/N principal');

COMMIT;

-- ตรวจผลก่อน Roll Over:
-- SELECT name, status, amount, maturity_date FROM promissory_notes WHERE id = 'f0000000-0000-0000-0000-000000000002';
-- หลัง Roll Over + ลงบัญชีตั๋วใหม่ ตรวจ reclass (ไม่ควรมี 1001201):
-- SELECT l.account_code, l.dr, l.cr FROM je_lines l
--   JOIN journal_entries j ON j.id = l.je_id
--  WHERE j.source_type = 'PN_ROLLOVER' ORDER BY l.line_no;
