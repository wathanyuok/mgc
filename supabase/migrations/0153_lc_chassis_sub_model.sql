-- เพิ่มคอลัมน์ sub_model ให้ lc_chassis (รุ่นย่อย/trim จาก NetSuite Inventory)
--   ใช้แสดงในตาราง sub-LC (การรับมอบแบบทยอย) — Model / Sub model / จำนวนคัน ต่อ lot
alter table lc_chassis add column if not exists sub_model text;
comment on column lc_chassis.sub_model is 'รุ่นย่อย/trim (เช่น M Sport, xDrive40d) — ติดมากับรถตอน Lookup Inventory';
