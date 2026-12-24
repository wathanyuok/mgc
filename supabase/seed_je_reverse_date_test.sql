-- ============================================================================
-- SEED TEST: JE Reverse Date picker — ใบที่ synced แล้ว (เพื่อให้ modal โชว์ช่องเลือกวัน)
--   Reverse Date picker แสดงเฉพาะใบที่ sync_status = 'synced' (ออกใบกลับรายการจริง)
--   ใบที่ยัง "รอส่ง" = ยกเลิก (void) ไม่มี picker
--
--   PN-REVDATE-01 : Active + ใบเบิก (PN_DRAWDOWN · Posted · synced)
--   → เปิด JE-SEED-REVDATE-DD → กด Reverse → ควรเห็นช่อง "วันที่กลับรายการ (Reverse Date)"
--
-- รันซ้ำได้ (fixed UUID)
-- ============================================================================

BEGIN;

DELETE FROM journal_entries   WHERE source_id = 'f0000000-0000-0000-0000-000000000005';
DELETE FROM promissory_notes  WHERE id = 'f0000000-0000-0000-0000-000000000005';

-- สัญญา PN
INSERT INTO promissory_notes (
  id, name, pn_number, ca_id, finance_institution, facility_type_id,
  transaction_date, maturity_date, term_days, amount, currency,
  effective_rate, status, remark
) VALUES (
  'f0000000-0000-0000-0000-000000000005',
  'PN-REVDATE-01', 'PNTEST-REVDATE', NULL, 'BBL',
  (SELECT id FROM facility_types WHERE code = 'PN' LIMIT 1),
  '2026-11-01', '2026-12-31', 60, 3000000.00, 'THB',
  6.9000, 'Active', 'SEED: ทดสอบ Reverse Date picker (ใบ synced แล้ว)'
);

-- ใบเบิก (PN_DRAWDOWN) · Posted + synced (มี netsuite_je_id) → Reverse = ออกใบกลับจริง → picker โชว์
INSERT INTO journal_entries (
  id, je_number, source_type, source_id, source_period, je_date, posting_period,
  description, total_dr, total_cr, status, is_reversal, sync_status, netsuite_je_id, synced_at
) VALUES (
  'f0000000-0000-0000-0000-000000000051',
  'JE-SEED-REVDATE-DD', 'PN_DRAWDOWN', 'f0000000-0000-0000-0000-000000000005', NULL,
  '2026-11-01', 'Nov 2026', 'PN-REVDATE-01 — P/N Drawdown (เบิกใช้วงเงิน)',
  3000000.00, 3000000.00, 'Posted', FALSE, 'synced', '19999', now()
);
INSERT INTO je_lines (je_id, line_no, account_code, account_name, dr, cr, description) VALUES
('f0000000-0000-0000-0000-000000000051', 1, '1001201', 'C/A - BBL#181-3-11063-0', 3000000.00, 0, 'Cash received from P/N drawdown'),
('f0000000-0000-0000-0000-000000000051', 2, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 0, 3000000.00, 'Note Payable — P/N principal');

COMMIT;

-- ทดสอบ: เปิด JE-SEED-REVDATE-DD → กด Reverse → ควรเห็น "วันที่กลับรายการ (Reverse Date)" + วันที่ default = วันนี้
