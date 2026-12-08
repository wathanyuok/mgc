-- 0163_cleanup_old_subsidiaries.sql
-- ลบ subsidiaries เก่า (ที่ไม่ได้มาจาก NetSuite export 0162) ให้เหลือเฉพาะของ NetSuite
-- จัดการ user scope ก่อนลบ (trigger บังคับว่า user ต้องมีบริษัทดูแล >=1 หรือ all_subsidiaries=true)
--
-- keep set = 8 บริษัทจาก NetSuite file (leaf codes)
-- ขั้นตอน: (1) user ที่จะเหลือ 0 scope → ตั้ง all_subsidiaries=true  (2) ลบ scope rows เก่า  (3) ลบ subsidiaries เก่า
--
-- ⚠ leases.subsidiary / credit_agreements.subsidiary เก็บเป็น "text code" (ไม่ใช่ FK)
--   ถ้ามีสัญญาอ้าง code เก่า (XMT/XMP/…) ข้อความจะยังอยู่แต่ไม่ match master — ต้อง re-map ภายหลัง

begin;

-- keep = NetSuite subsidiaries (0162)
create temp table _keep_sub (code text) on commit drop;
insert into _keep_sub (code) values
  ('MGC'), ('Neo Mobility Asia'), ('X Elimination'), ('ZE Mobility Plus'),
  ('X Mobility Thailand'), ('X Mobility Plus'), ('Y Elimination'), ('MAG');

-- 1) user ที่มี scope เฉพาะบริษัทเก่า (ไม่มี keep เลย) → ตั้งดูแลทุกบริษัท กันหลุด scope ตอนลบ
update app_users u
   set all_subsidiaries = true
 where u.all_subsidiaries = false
   and exists (
     select 1 from app_user_subsidiaries s join subsidiaries sub on sub.id = s.subsidiary_id
      where s.user_id = u.id and sub.code not in (select code from _keep_sub))
   and not exists (
     select 1 from app_user_subsidiaries s join subsidiaries sub on sub.id = s.subsidiary_id
      where s.user_id = u.id and sub.code in (select code from _keep_sub));

-- 2) ลบ scope rows ที่ชี้บริษัทเก่า (user ที่ยังมี keep row อยู่จะผ่าน assert · ที่เหลือ 0 ถูกตั้ง all แล้ว)
delete from app_user_subsidiaries s
 using subsidiaries sub
 where s.subsidiary_id = sub.id
   and sub.code not in (select code from _keep_sub);

-- 3) ลบ subsidiaries เก่า (parent_subsidiary_id / locations.subsidiary_id = ON DELETE SET NULL)
delete from subsidiaries
 where code not in (select code from _keep_sub);

commit;
