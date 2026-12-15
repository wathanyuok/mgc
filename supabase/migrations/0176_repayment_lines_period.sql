-- 0176_repayment_lines_period.sql
-- Fix: งวด (ดึงจากตาราง) ที่เลือกในแต่ละบรรทัด Payment Allocation หายหลัง Save/Reload
--
-- ที่มา: repayment_lines (0020) ไม่มีคอลัมน์ period → การเลือกงวดเป็น UI state ล้วน
--        ไม่เคยถูกเขียนลงฐาน · โหลดใหม่เลยกลับเป็น "— กรอกเอง —"
--
-- แก้: เพิ่มคอลัมน์ period เก็บเลขงวดที่ดึงยอดมาจาก installment_schedules
--      (NULL = กรอกเอง · ตรงกับ AllocLine.period ในโค้ด)

ALTER TABLE repayment_lines
  ADD COLUMN IF NOT EXISTS period integer;

COMMENT ON COLUMN repayment_lines.period IS
  'งวดที่ดึงยอดมาจาก Schedule Calculate (installment_schedules.period) · NULL = กรอกยอดเอง';
