-- 0165_clear_stub_subsidiary_ids.sql
-- ล้างค่า netsuite_subsidiary_id ปลอม (stub 'NS-SUB-xxx' จาก seed เก่า) ให้เป็น NULL
-- เหลือเฉพาะ Internal ID จริงจาก NetSuite (เลขล้วน เช่น 1/5/8/9/11) · ไม่แตะสถานะ active

begin;

update subsidiaries
   set netsuite_subsidiary_id = null
 where netsuite_subsidiary_id like 'NS-SUB-%';

commit;
