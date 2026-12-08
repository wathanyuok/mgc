-- 0167_inactivate_mock_classes.sql
-- ปิด active class mock เก่า (stub 'NS-CLS-xxx' จาก seed) ให้เหลือแต่ Class จริงจากไฟล์ NetSuite
-- (Mobility retail / Aftersales and maintenance service / Center — โหลดใน 0166 · netsuite_class_id = null)
-- ไม่ลบ เผื่อ contract เดิมอ้าง class_id · classLookup กรอง active=true → mock หายจาก picker

begin;

update classes
   set active = false
 where netsuite_class_id like 'NS-CLS-%';

commit;
