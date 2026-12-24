-- ============================================================================
-- SEED TEST: JE Reverse Date — ใบลงวัน "อดีต" (ก.ย./ต.ค./พ.ย. 2026)
--   เพื่อทดสอบ back-date ตามที่ทีมคุยใน SIT: กลับรายการแล้วเลือกวันให้ลงงวดเดิมได้
--   (วันนี้ = ธ.ค. 2026 → ทุกงวดเป็นอดีต → เป็น "เคสจริง" ไม่ใช่ใบลงอนาคตแบบ seed เดิม)
--
--   PN-REVPAST-01 : สัญญา 01/09/2026 → 30/11/2026 (90 วัน) · 3,000,000 · 6.90%
--     แท็บ Schedule Calculate จะได้ 3 งวด: ก.ย. / ต.ค. / พ.ย. — อดีตทั้งหมด
--
--   JE ที่ seed ไว้ (Posted + synced → Reverse โชว์ตัวเลือกวัน):
--     DD  : PN_DRAWDOWN  ลง 01/09/2026 (Sep 2026)
--     AC1 : PN_ACCRUED   ลง 30/09/2026 (Sep 2026)  → reverse ได้ช่วง 30/09 → วันนี้
--     AC2 : PN_ACCRUED   ลง 31/10/2026 (Oct 2026)  → reverse ได้ช่วง 31/10 → วันนี้
--     AC3 : PN_ACCRUED   ลง 30/11/2026 (Nov 2026)  → reverse ได้ช่วง 30/11 → วันนี้
--
--   ทดสอบ: เปิด AC3 (ลง 30/11) → กด Reverse → ควรเลือกย้อนไป 30/11 ได้ (ลงงวด พ.ย.)
--           หรือเลือกวันนี้ (ลงงวด ธ.ค.) ก็ได้ ตามเคสข้ามเดือนที่ทีมคุยไว้
--
-- รันซ้ำได้ (fixed UUID · je_lines cascade)
-- ============================================================================

BEGIN;

DELETE FROM journal_entries   WHERE source_id = 'f0000000-0000-0000-0000-000000000006';
DELETE FROM promissory_notes  WHERE id = 'f0000000-0000-0000-0000-000000000006';

-- สัญญา PN (Active) — วันในอดีตล้วน
INSERT INTO promissory_notes (
  id, name, pn_number, ca_id, finance_institution, facility_type_id,
  transaction_date, maturity_date, term_days, amount, currency,
  effective_rate, status, remark
) VALUES (
  'f0000000-0000-0000-0000-000000000006',
  'PN-REVPAST-01', 'PNTEST-REVPAST', NULL, 'BBL',
  (SELECT id FROM facility_types WHERE code = 'PN' LIMIT 1),
  '2026-09-01', '2026-11-30', 90, 3000000.00, 'THB',
  6.9000, 'Active', 'SEED: ทดสอบ Reverse Date back-date (ใบลงวันอดีต ก.ย./ต.ค./พ.ย.)'
);

-- DD · เบิกเงิน (PN_DRAWDOWN) ลง 01/09/2026
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal, sync_status, netsuite_je_id, netsuite_synced_at
) VALUES (
  'f0000000-0000-0000-0000-000000000061',
  'JE-SEED-REVPAST-DD', 'PN_DRAWDOWN', 'f0000000-0000-0000-0000-000000000006', NULL,
  '2026-09-01', 'Sep 2026', 'PN-REVPAST-01 — P/N Drawdown (เบิกใช้วงเงิน)',
  3000000.00, 3000000.00, 'Posted', FALSE, 'synced', '19810', now()
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('f0000000-0000-0000-0000-000000000061', 1, '1001201', 'C/A - BBL#181-3-11063-0', 3000000.00, 0, 'Cash received from P/N drawdown'),
('f0000000-0000-0000-0000-000000000061', 2, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 0, 3000000.00, 'Note Payable — P/N principal');

-- AC1 · ดอกเบี้ยค้างจ่ายงวด ก.ย. ลง 30/09/2026 (≈ 3,000,000 × 6.9% × 30/365)
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal, sync_status, netsuite_je_id, netsuite_synced_at
) VALUES (
  'f0000000-0000-0000-0000-000000000062',
  'JE-SEED-REVPAST-AC1', 'PN_ACCRUED', 'f0000000-0000-0000-0000-000000000006', 1,
  '2026-09-30', 'Sep 2026', 'PN-REVPAST-01 — ดอกเบี้ยค้างจ่าย งวด ก.ย. 2026',
  17013.70, 17013.70, 'Posted', FALSE, 'synced', '19811', now()
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('f0000000-0000-0000-0000-000000000062', 1, '5512109', 'ดอกเบี้ยจ่าย-PN', 17013.70, 0, 'Interest expense — Sep 2026'),
('f0000000-0000-0000-0000-000000000062', 2, '2197109', 'ดอกเบี้ยค้างจ่าย', 0, 17013.70, 'Accrued interest payable — Sep 2026');

-- AC2 · ดอกเบี้ยค้างจ่ายงวด ต.ค. ลง 31/10/2026 (31 วัน)
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal, sync_status, netsuite_je_id, netsuite_synced_at
) VALUES (
  'f0000000-0000-0000-0000-000000000063',
  'JE-SEED-REVPAST-AC2', 'PN_ACCRUED', 'f0000000-0000-0000-0000-000000000006', 2,
  '2026-10-31', 'Oct 2026', 'PN-REVPAST-01 — ดอกเบี้ยค้างจ่าย งวด ต.ค. 2026',
  17580.82, 17580.82, 'Posted', FALSE, 'synced', '19812', now()
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('f0000000-0000-0000-0000-000000000063', 1, '5512109', 'ดอกเบี้ยจ่าย-PN', 17580.82, 0, 'Interest expense — Oct 2026'),
('f0000000-0000-0000-0000-000000000063', 2, '2197109', 'ดอกเบี้ยค้างจ่าย', 0, 17580.82, 'Accrued interest payable — Oct 2026');

-- AC3 · ดอกเบี้ยค้างจ่ายงวด พ.ย. ลง 30/11/2026 (30 วัน) ← ใช้ทดสอบ back-date ข้ามเดือน
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal, sync_status, netsuite_je_id, netsuite_synced_at
) VALUES (
  'f0000000-0000-0000-0000-000000000064',
  'JE-SEED-REVPAST-AC3', 'PN_ACCRUED', 'f0000000-0000-0000-0000-000000000006', 3,
  '2026-11-30', 'Nov 2026', 'PN-REVPAST-01 — ดอกเบี้ยค้างจ่าย งวด พ.ย. 2026',
  17013.70, 17013.70, 'Posted', FALSE, 'synced', '19813', now()
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('f0000000-0000-0000-0000-000000000064', 1, '5512109', 'ดอกเบี้ยจ่าย-PN', 17013.70, 0, 'Interest expense — Nov 2026'),
('f0000000-0000-0000-0000-000000000064', 2, '2197109', 'ดอกเบี้ยค้างจ่าย', 0, 17013.70, 'Accrued interest payable — Nov 2026');

COMMIT;

-- ทดสอบหลัก: เปิด JE-SEED-REVPAST-AC3 (ลง 30/11/2026) → กด Reverse
--   ช่วงที่เลือกได้ = [30/11/2026 … วันนี้] → เลือก 30/11 ให้ลงงวด พ.ย. หรือเลือกวันนี้ให้ลงงวด ธ.ค.
