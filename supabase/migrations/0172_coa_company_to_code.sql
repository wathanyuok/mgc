-- Align gl_accounts.company ให้เก็บเป็น "code" ของ subsidiaries (ไม่ใช่ชื่อเต็ม)
--   เดิมปนกัน: "MGC"/"ALL" = code · "X Mobility Plus" = ชื่อเต็ม → เทียบกับ subsidiaries.code / MAIN / vendor.subsidiary ไม่ตรง
--   map ชื่อ→code อัตโนมัติผ่าน subsidiaries (generic · รองรับชื่อที่เก็บผิดในอนาคต)
--   'ALL' = pseudo-company (ใช้ร่วมทุก sub) → ไม่แตะ · code ที่ถูกอยู่แล้ว → ไม่แตะ (company = code → เงื่อนไขไม่เข้า)
UPDATE gl_accounts g
   SET company = s.code
  FROM subsidiaries s
 WHERE g.company = s.name
   AND g.company <> s.code;
