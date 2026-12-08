-- 0164_drop_duplicate_subsidiary_rows.sql
-- ลบแถว subsidiaries ชื่อเต็มที่ 0162 เพิ่ม (ตัวซ้ำ) ซึ่ง 0163 ปิด active + re-point location ไปตัวย่อแล้ว
-- ลบเฉพาะที่ "ปิดอยู่ + ไม่มี location/scope อ้างถึง" (ปลอดภัย · ถ้ายังมีอ้างถึงจะข้าม คงไว้เป็น inactive)

begin;

delete from subsidiaries s
 where s.code in ('Neo Mobility Asia', 'ZE Mobility Plus', 'X Mobility Thailand', 'X Mobility Plus')
   and s.active = false
   and not exists (select 1 from locations l where l.subsidiary_id = s.id)
   and not exists (select 1 from app_user_subsidiaries u where u.subsidiary_id = s.id)
   and not exists (select 1 from subsidiaries c where c.parent_subsidiary_id = s.id);

commit;
