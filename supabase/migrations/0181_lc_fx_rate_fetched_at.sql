-- 0181 · L/C FX RATE — เก็บ "วันที่" ที่ดึงอัตราแลกเปลี่ยนจาก NetSuite (as-of date, ไม่เก็บเวลา)
--   โชว้ใต้ช่อง FX RATE ว่า "ดึงจาก NetSuite ณ วันที่ ..." — เก็บใน DB เพื่อให้เห็นเหมือนกันทุกเครื่อง/คน approve
--   เขียนเฉพาะตอนกดดึงจาก NetSuite (แยกออกจากกรณีพิมพ์ rate เอง = null)
ALTER TABLE letters_of_credit
  ADD COLUMN IF NOT EXISTS fx_rate_fetched_at date;

COMMENT ON COLUMN letters_of_credit.fx_rate_fetched_at IS
  'วันที่ (as-of) ที่ดึง conversion_rate จาก NetSuite · null = ตั้ง rate เอง';
