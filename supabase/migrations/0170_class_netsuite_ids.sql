-- Business Type (Class) — netsuite_class_id จาก NetSuite (ไฟล์ MGC-NS-Business Type (Class) with Internal ID 2026-12-09)
--   NetSuite ยืนยัน Class segment 4 ตัว พร้อม Internal ID:
--     1 = Mobility retail · 2 = Aftersales and maintenance service · 3 = Center · 4 = Mobility-WS
--   map ลง classes.netsuite_class_id (ใช้ส่ง segment ตอน push JE → GL)

-- 3 ตัวที่มีอยู่แล้ว (active) — เติม id ตามชื่อ
UPDATE classes SET netsuite_class_id = '1' WHERE code = 'MOBILITY_RETAIL';
UPDATE classes SET netsuite_class_id = '2' WHERE code = 'AFTERSALES_SVC';
UPDATE classes SET netsuite_class_id = '3' WHERE code = 'CENTER';

-- Mobility-WS (id 4) ยังไม่มีในตาราง → เพิ่มใหม่ (idempotent)
INSERT INTO classes (code, name, netsuite_class_id, active)
VALUES ('MOBILITY_WS', 'Mobility-WS', '4', TRUE)
ON CONFLICT (code) DO UPDATE
  SET name = EXCLUDED.name,
      netsuite_class_id = EXCLUDED.netsuite_class_id,
      active = TRUE;
