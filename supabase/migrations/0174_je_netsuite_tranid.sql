-- =====================================================================
--  journal_entries.netsuite_tranid — เก็บ ENTRY NO. (document no.) ที่ NetSuite gen กลับมา
--
--  NetSuite gen tranid (เลขใบสำคัญ เช่น "JVXMP261200001") อัตโนมัติ (Auto Running No.)
--  → LL ไม่ต้องส่ง tranid · เก็บค่าที่ส่งกลับไว้อ้างอิง
--  คนละตัวกับ netsuite_je_id (= internal id ไว้ให้ API อ้างอิง)
--  IDEMPOTENT
-- =====================================================================

ALTER TABLE journal_entries
  ADD COLUMN IF NOT EXISTS netsuite_tranid text;

COMMENT ON COLUMN journal_entries.netsuite_tranid IS
  'ENTRY NO. / document number ที่ NetSuite gen กลับมา (Auto Running No.) — เก็บไว้อ้างอิง/แสดง. '
  'ต่างจาก netsuite_je_id (internal id). je_number ยังเป็นเลข/externalid ของ L&L เอง.';
