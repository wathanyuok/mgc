-- ============================================================
-- 0181 — เก็บ "เวลาที่ดึง FX rate จาก NetSuite" (audit trail)
--   เดิมโชว้บน UI อย่างเดียว (local state) → รีเฟรช/เปลี่ยนเครื่องแล้วหาย
--   เพิ่ม column เก็บ timestamp ที่ดึง rate มาใช้ลงบัญชี เพื่อตรวจย้อนได้
-- ============================================================

-- L/C — เวลาที่ดึง conversion_rate จาก NetSuite
alter table letters_of_credit
  add column if not exists fx_rate_fetched_at timestamptz;
comment on column letters_of_credit.fx_rate_fetched_at is
  'เวลาที่ดึง FX rate (conversion_rate) จาก NetSuite ล่าสุด · audit';

-- FX Valuation (MTM) — เวลาที่ดึง spot rate จาก NetSuite
alter table fx_valuations
  add column if not exists rate_fetched_at timestamptz;
comment on column fx_valuations.rate_fetched_at is
  'เวลาที่ดึง spot rate จาก NetSuite ที่ใช้ตีมูลค่า MTM · audit';
