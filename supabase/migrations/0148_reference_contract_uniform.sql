-- 0148: REFERENCE CONTRACT ให้ครบทุกโมดูล (pattern เดียวกัน)
--   เดิมมีเฉพาะ PN/LG/TR/LC/FP/CA · เพิ่มให้ loans · leases · overdrafts ให้หน้าตาเหมือนกันทุกธุรกรรม
--   เป็นช่องโน้ตอ้างอิงเอกสารภายนอก (PO / invoice / สัญญาเก่า) — free text · ไม่บังคับ
-- Idempotent — รันซ้ำได้
alter table loans      add column if not exists reference_contract text;
alter table leases     add column if not exists reference_contract text;
alter table overdrafts add column if not exists reference_contract text;

comment on column loans.reference_contract      is 'อ้างอิงเอกสารภายนอก (PO/invoice/สัญญาเก่า) — free text';
comment on column leases.reference_contract     is 'อ้างอิงเอกสารภายนอก (PO/invoice/สัญญาเก่า) — free text';
comment on column overdrafts.reference_contract is 'อ้างอิงเอกสารภายนอก (PO/invoice/สัญญาเก่า) — free text';
