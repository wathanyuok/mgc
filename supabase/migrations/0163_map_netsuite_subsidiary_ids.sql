-- 0163_map_netsuite_subsidiary_ids.sql
-- Map NetSuite Internal ID + ชื่อตามไฟล์ (2026-12-07) ลง subsidiaries ตัวย่อเดิม
-- แนวทาง: code คงเดิม (dropdown MA/CA + สัญญาเดิมไม่พัง) · name = ชื่อเต็มตาม NetSuite · + netsuite_subsidiary_id
-- แถวชื่อเต็มที่ 0162 เพิ่งเพิ่ม (ตัวซ้ำ 4 ตัว) → ปิด active แทนลบ (กัน locations ที่ชี้อยู่หลุด FK)
-- เก็บ X Elimination / Y Elimination (ไม่มีตัวย่อคู่) · โค้ดเก่าอื่น (i24/MAC/MCR/…) ไม่แตะ
--
-- ⚠ มาปปิ้งตัวย่อ↔NetSuite อิงความใกล้เคียงของ code — ถ้าคู่ไหนผิด แก้บรรทัด update แล้วรันซ้ำได้

begin;

-- 1) ใส่ชื่อ NetSuite + Internal ID ลงตัวย่อเดิม (ถ้า code ไม่มีจะ update 0 แถว ไม่เป็นไร)
update subsidiaries set name = 'MGC',                                             netsuite_subsidiary_id = '1'  where code = 'MGC';
update subsidiaries set name = 'MGC : Neo Mobility Asia',                         netsuite_subsidiary_id = '5'  where code = 'NEO';
update subsidiaries set name = 'MGC : Neo Mobility Asia : ZE Mobility Plus',      netsuite_subsidiary_id = '7'  where code = 'ZMP';
update subsidiaries set name = 'MGC : Neo Mobility Asia : X Mobility Thailand',   netsuite_subsidiary_id = '8'  where code = 'XMT';
update subsidiaries set name = 'MGC : Neo Mobility Asia : X Mobility Plus',       netsuite_subsidiary_id = '9'  where code = 'XMP';
update subsidiaries set name = 'MGC : MAG',                                       netsuite_subsidiary_id = '11' where code = 'MAG';

-- 2) re-point locations จากแถวชื่อเต็ม (ตัวซ้ำ) → ตัวย่อที่มี netsuite id เดียวกัน (กันหลุด FK ก่อนปิด)
update locations l
   set subsidiary_id = keep.id
  from subsidiaries dup
  join subsidiaries keep
    on keep.netsuite_subsidiary_id = dup.netsuite_subsidiary_id
   and keep.id <> dup.id
   and keep.code in ('NEO','ZMP','XMT','XMP')
 where l.subsidiary_id = dup.id
   and dup.code in ('Neo Mobility Asia','ZE Mobility Plus','X Mobility Thailand','X Mobility Plus');

-- 3) ปิด active แถวชื่อเต็มที่ซ้ำ (ไม่โชว์ใน dropdown · useSubsidiaryCodes กรอง active=true) — ไม่ลบ
update subsidiaries set active = false
 where code in ('Neo Mobility Asia','ZE Mobility Plus','X Mobility Thailand','X Mobility Plus');

commit;
