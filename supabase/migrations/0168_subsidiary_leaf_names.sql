-- 0168_subsidiary_leaf_names.sql
-- ตัดชื่อ subsidiary จาก path เต็ม (NetSuite) → ชื่อท้ายสุด
--   "MGC : Neo Mobility Asia : X Mobility Plus" → "X Mobility Plus"
--   "MGC : X Elimination" → "X Elimination"
-- เฉพาะที่เป็น path (มี ':') · code เดิมไม่แตะ · ลำดับชั้นยังดูได้จาก parent_subsidiary_id (ถ้าตั้ง)

begin;

update subsidiaries
   set name = trim(reverse(split_part(reverse(name), ':', 1)))
 where name like '%:%';

commit;
