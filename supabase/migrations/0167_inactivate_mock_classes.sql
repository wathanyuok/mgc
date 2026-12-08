-- 0167_inactivate_mock_classes.sql
-- เก็บเฉพาะ Class จริงจากไฟล์ NetSuite (0166): MOBILITY_RETAIL / AFTERSALES_SVC / CENTER
-- Class mock เก่าที่เหลือ (Direct Sales/Fleet/Retail/Service/Trading/Wholesale):
--   • ปิด active (หายจาก picker · classLookup กรอง active=true) — ไม่ลบ เผื่อ contract เดิมอ้าง class_id
--   • ล้าง netsuite_class_id ปลอม (NS-CLS-xxx stub) → null → แสดงเป็น "—"
-- Class จริง 3 ตัวยังไม่มี Internal ID จริง (netsuite_class_id = null → "—") รอไฟล์ Class with Internal ID

begin;

update classes
   set active = false,
       netsuite_class_id = null
 where code not in ('MOBILITY_RETAIL', 'AFTERSALES_SVC', 'CENTER');

commit;
