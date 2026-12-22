-- ============================================================================
-- SEED TEST: JE Reversal — ลิงก์ "↩ กลับ JE-xxxx" ในหน้า Journal Entries
-- สร้างคู่ ใบเดิม (Reversed) + ใบกลับรายการ (REV) ที่ cross-link กัน
--   ใบเดิม.reversed_by_je_id = ใบกลับ.id  → หน้า list โชว์ "↩ กลับ <ใบเดิม>" บนแถว REV
--
-- ใบเดิม  : JE-SEED-REV-ORIG  (LG/BG · Posted→Reversed · synced)
-- ใบกลับ  : JE-SEED-REV-REV   (LG/BG · is_reversal=T · Posted · synced)
--
-- ค้นหา "JE-SEED-REV" ในหน้า Journal Entries → แถว REV จะมีลิงก์ "↩ กลับ JE-SEED-REV-ORIG"
-- รันซ้ำได้ (ลบของเดิมก่อนด้วย fixed UUID · je_lines cascade)
-- ============================================================================

BEGIN;

-- ล้าง seed เดิม — ปลด cross-link ก่อน แล้วลบทั้งคู่
UPDATE journal_entries SET reversed_by_je_id = NULL
  WHERE id IN ('aa000000-0000-0000-0000-000000000001','aa000000-0000-0000-0000-000000000002');
DELETE FROM journal_entries
  WHERE id IN ('aa000000-0000-0000-0000-000000000001','aa000000-0000-0000-0000-000000000002');

-- 1) ใบกลับรายการ (REV) — สร้างก่อน เพราะใบเดิมต้องชี้มาหา
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, remark, total_dr, total_cr, status, is_reversal,
  sync_status, netsuite_je_id, netsuite_synced_at
) VALUES (
  'aa000000-0000-0000-0000-000000000002',
  'JE-SEED-REV-REV', 'LG_FEE', NULL, NULL,
  '2026-12-22', 'Dec 2026',
  'Reverse of JE-SEED-REV-ORIG', 'Reversal of JE JE-SEED-REV-ORIG',
  10000.00, 10000.00, 'Posted', TRUE,
  'synced', 'NS-JE-SEED-REV', NOW()
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('aa000000-0000-0000-0000-000000000002', 1, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 10000.00, 0, 'Reverse: Payable'),
('aa000000-0000-0000-0000-000000000002', 2, '5511101', 'ค่าธรรมเนียมธนาคาร', 0, 10000.00, 'Reverse: Fee expense');

-- 2) ใบเดิม (Reversed) — ชี้ reversed_by_je_id ไปใบกลับ
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal,
  reversed_by_je_id, sync_status, netsuite_je_id, netsuite_synced_at
) VALUES (
  'aa000000-0000-0000-0000-000000000001',
  'JE-SEED-REV-ORIG', 'LG_FEE', NULL, NULL,
  '2026-11-01', 'Nov 2026',
  'LG Fee — SEED (ใบเดิมที่ถูกกลับรายการ)',
  10000.00, 10000.00, 'Reversed', FALSE,
  'aa000000-0000-0000-0000-000000000002', 'synced', 'NS-JE-SEED-ORIG', NOW()
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('aa000000-0000-0000-0000-000000000001', 1, '5511101', 'ค่าธรรมเนียมธนาคาร', 10000.00, 0, 'Fee expense'),
('aa000000-0000-0000-0000-000000000001', 2, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 0, 10000.00, 'Payable');

COMMIT;

-- ตรวจผล:
-- SELECT je_number, status, is_reversal, reversed_by_je_id FROM journal_entries
-- WHERE je_number LIKE 'JE-SEED-REV%' ORDER BY je_number;
