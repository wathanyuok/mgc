-- =====================================================================
-- 0142 — เพิ่ม BANK REFERENCE ให้ PN / LG (ให้ครบทุกโมดูลเหมือนกัน)
--   เดิม PN/LG เอาเลขสัญญาของตัวเอง (pn_number / lg_no) ไปตั้งชื่อ field ว่า "BANK REFERENCE"
--   แก้: pn_number/lg_no = เลขสัญญา (P/N NUMBER / L/G NUMBER) · เพิ่ม bank_ref = เลขอ้างอิง match statement
--   bank_ref · nullable · กรอกภายหลังได้ (เช่น SCB MCL 11 หลัก)
-- =====================================================================
alter table promissory_notes  add column if not exists bank_ref text;
alter table letter_guarantees add column if not exists bank_ref text;
