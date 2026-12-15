-- =====================================================================
-- เอา BMW ออกจากรายชื่อ "สถาบันการเงิน (Bank)" ของ Finance Institution dropdown
--
-- ดรอปดาวน์ Finance Institution ดึงจาก vendors ที่ vendor_type = 'bank' (banks.ts)
-- BMW-FS ถูกตั้งเป็น 'bank' จึงโผล่มา · BMW Financial Services = ผู้ให้เช่า → แก้เป็น 'lessor'
--   → หายจาก dropdown ธนาคาร แต่ยังอยู่ในระบบเป็นผู้ให้เช่า (ไม่ลบทิ้ง)
-- (vendor_type เป็น enum · ค่าที่ใช้ได้: dealer / supplier / importer / bank / lessor / customer)
--
-- รันแล้วรีเฟรชหน้า (cache bank-codes 5 นาที — กด refresh/รอสักครู่)
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- ดูก่อนว่ามี vendor BMW ที่เป็น bank อะไรบ้าง
select id, code, name, vendor_type, active
from vendors
where vendor_type = 'bank' and (code ilike '%BMW%' or name ilike '%BMW%');

-- เปลี่ยนประเภทจาก bank → lessor (ออกจาก dropdown ธนาคาร · ยังเก็บ record ไว้)
update vendors
set vendor_type = 'lessor'
where vendor_type = 'bank' and (code ilike '%BMW%' or name ilike '%BMW%');

-- ตรวจผล — ไม่ควรเหลือ BMW ใน vendor_type = 'bank'
select code, name, vendor_type from vendors
where code ilike '%BMW%' or name ilike '%BMW%';
