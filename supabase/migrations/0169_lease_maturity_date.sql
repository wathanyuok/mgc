-- Lease Other: วันครบกำหนด/หมดอายุสัญญา (maturity date) — กรอกเอง
--   ใช้เช็ค expire + ลงบรรทัด Lease Termination ในรายงาน Lease Movement
--   (ยอดคงเหลือ ณ วัน maturity → derecognize, EB หลังวันนั้น = 0)
ALTER TABLE leases ADD COLUMN IF NOT EXISTS maturity_date date;

COMMENT ON COLUMN leases.maturity_date IS
  'Lease Other — วันครบกำหนด/หมดอายุสัญญา (กรอกเอง) · เลยวันนี้ = Expired · รายงาน Movement ตัดยอดคงเหลือ ณ วันนี้ไปบรรทัด Lease Termination';
