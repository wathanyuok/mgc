-- ============================================================================
-- SEED TEST: PN — Guard "ห้าม Reverse ใบเบิกหลัง Roll Over"
-- ตั้งสถานะพร้อมทดสอบทันที (ไม่ต้องกด Roll Over เอง):
--   • ตั๋วเก่า PN-ROLLED-OLD : status = 'Roll Over' + ใบเบิก (PN_DRAWDOWN · Posted)
--   • ตั๋วใหม่ PN-ROLLED-NEW : status = 'Active' · rollover_parent_id → ตั๋วเก่า + reclass JE (Posted)
--
-- ทดสอบ:
--   1. เปิด JE ใบเบิกของตั๋วเก่า (JE-SEED-PNRGO-DD) → ปุ่ม Reverse ต้อง "เทา/disable"
--      hover เจอ tooltip "ตั๋วนี้ถูก Roll Over แล้ว ..."
--   2. ลองเรียก reverse (ถ้าข้าม UI) → เด้ง error จาก guard ใน reverseJE
--   3. ใบ reclass ตั๋วใหม่ (JE-SEED-PNRGO-RC) → Reverse ได้ปกติ (unwind ก่อน)
--
-- รันซ้ำได้ (ลบของเดิมก่อนด้วย fixed UUID · je_lines cascade)
-- ============================================================================

BEGIN;

DELETE FROM journal_entries   WHERE source_id IN ('f0000000-0000-0000-0000-000000000003','f0000000-0000-0000-0000-000000000004');
DELETE FROM promissory_notes  WHERE id IN ('f0000000-0000-0000-0000-000000000003','f0000000-0000-0000-0000-000000000004');

-- 1) ตั๋วเก่า — status = Roll Over
INSERT INTO promissory_notes (
  id, name, pn_number, ca_id, finance_institution, facility_type_id,
  transaction_date, maturity_date, term_days, amount, currency,
  effective_rate, reference_contract, status, remark
) VALUES (
  'f0000000-0000-0000-0000-000000000003',
  'PN-ROLLED-OLD', 'PNTEST-RGO-OLD', NULL, 'BBL',
  (SELECT id FROM facility_types WHERE code = 'PN' LIMIT 1),
  '2026-11-01', '2026-12-31', 60, 5000000.00, 'THB',
  6.9000, NULL, 'Roll Over',
  'SEED: ตั๋วเก่าที่ roll over แล้ว — ใช้ทดสอบ guard ห้าม reverse ใบเบิก'
);

-- ใบเบิกตั๋วเก่า (PN_DRAWDOWN · Posted · ยังอยู่ ไม่ถูก reverse)
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal
) VALUES (
  'f0000000-0000-0000-0000-000000000031',
  'JE-SEED-PNRGO-DD', 'PN_DRAWDOWN', 'f0000000-0000-0000-0000-000000000003', NULL,
  '2026-11-01', 'Nov 2026', 'PN-ROLLED-OLD — P/N Drawdown (เบิกใช้วงเงิน)',
  5000000.00, 5000000.00, 'Posted', FALSE
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('f0000000-0000-0000-0000-000000000031', 1, '1001201', 'C/A - BBL#181-3-11063-0', 5000000.00, 0, 'Cash received from P/N drawdown'),
('f0000000-0000-0000-0000-000000000031', 2, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 0, 5000000.00, 'Note Payable — P/N principal');

-- 2) ตั๋วใหม่ — Active · มาจาก roll over ของตั๋วเก่า
INSERT INTO promissory_notes (
  id, name, pn_number, ca_id, finance_institution, facility_type_id,
  transaction_date, maturity_date, term_days, amount, currency,
  effective_rate, reference_contract, rollover_parent_id, accrued_interest, status, remark
) VALUES (
  'f0000000-0000-0000-0000-000000000004',
  'PN-ROLLED-NEW', 'PNTEST-RGO-NEW', NULL, 'BBL',
  (SELECT id FROM facility_types WHERE code = 'PN' LIMIT 1),
  '2026-12-31', '2027-03-01', 60, 5056712.33, 'THB',
  6.9000, 'PN-ROLLED-OLD', 'f0000000-0000-0000-0000-000000000003', 56712.33, 'Active',
  'SEED: ตั๋วใหม่จาก roll over'
);

-- reclass JE ตั๋วใหม่ (PN_ROLLOVER · Posted · ไม่มีเงินสด)
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal
) VALUES (
  'f0000000-0000-0000-0000-000000000041',
  'JE-SEED-PNRGO-RC', 'PN_ROLLOVER', 'f0000000-0000-0000-0000-000000000004', NULL,
  '2026-12-31', 'Dec 2026', 'PN-ROLLED-NEW — Roll Over จาก PN-ROLLED-OLD (reclass · ไม่มีเงินสด)',
  5056712.33, 5056712.33, 'Posted', FALSE
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('f0000000-0000-0000-0000-000000000041', 1, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 5000000.00, 0, 'ล้างหนี้ตั๋วเดิม PN-ROLLED-OLD (Roll Over)'),
('f0000000-0000-0000-0000-000000000041', 2, '2197109', 'ดอกเบี้ยค้างจ่าย-สถาบันการเงิน', 56712.33, 0, 'ทบดอกเบี้ยค้างเข้าเงินต้นตั๋วใหม่'),
('f0000000-0000-0000-0000-000000000041', 3, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 0, 5056712.33, 'ตั้งหนี้ตั๋วใหม่ (เงินต้น + ดอกทบ)');

COMMIT;

-- ตรวจ: ใบเบิกตั๋วเก่าต้อง reverse ไม่ได้ (ตั๋ว status Roll Over)
-- SELECT p.name, p.status FROM promissory_notes p WHERE p.id IN ('f0000000-0000-0000-0000-000000000003','f0000000-0000-0000-0000-000000000004');
