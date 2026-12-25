-- ============================================================================
-- CHECK: หา name ที่ซ้ำกันในแต่ละตาราง ก่อนเพิ่ม UNIQUE constraint
--   ต้องรันก่อน migration 0178 — ถ้ามีผลลัพธ์ (ซ้ำ) ต้องเคลียร์ก่อน ไม่งั้น migration จะ fail
--   (ข้าม name ที่เป็น NULL เพราะ partial index ไม่บังคับ null)
-- ============================================================================

-- Loans
SELECT 'loans' AS tbl, name, count(*) AS cnt
FROM loans WHERE name IS NOT NULL
GROUP BY name HAVING count(*) > 1
UNION ALL
-- Overdrafts
SELECT 'overdrafts', name, count(*)
FROM overdrafts WHERE name IS NOT NULL
GROUP BY name HAVING count(*) > 1
UNION ALL
-- Leases
SELECT 'leases', name, count(*)
FROM leases WHERE name IS NOT NULL
GROUP BY name HAVING count(*) > 1
ORDER BY tbl, cnt DESC;

-- ถ้าไม่มีแถวออกมา = ไม่มีซ้ำ → รัน 0178 ได้เลย
-- ถ้ามีแถวออกมา = เคลียร์/แก้ชื่อซ้ำก่อน (หรือเติม suffix) แล้วค่อยรัน 0178
