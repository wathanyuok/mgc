-- Vendor per-subsidiary — NetSuite maintain Vendor Master แบบ "by subsidiary" ไม่แชร์ vendor ข้าม sub
--   ธนาคารเดียว (เช่น KBANK) จะมีหลาย record ตาม subsidiary · แต่ละชุดคนละ netsuite_vendor_id
--   ต้อง tag subsidiary ของ vendor แต่ละชุด เพื่อ (1) กรอง Finance Institution ตาม sub ของสัญญา
--   และ (2) ตอน push JE ส่ง entity (vendor) ให้ตรง subsidiary · ไม่งั้น NetSuite reject
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS subsidiary varchar(40);

COMMENT ON COLUMN vendors.subsidiary IS
  'Subsidiary ที่ vendor record นี้สังกัด (NetSuite maintain vendor by-subsidiary) · populate ตอน pull F1 Vendor · ใช้กรอง FI + resolve entity ให้ตรง sub ตอน push JE';

CREATE INDEX IF NOT EXISTS idx_vendors_subsidiary ON vendors(subsidiary) WHERE subsidiary IS NOT NULL;
