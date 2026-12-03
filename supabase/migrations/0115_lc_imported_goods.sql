-- =====================================================================
-- 0115 — L/C: เพิ่มแท็บ Imported Goods (ตาม MoM 30 Sep 2026 #8)
--   "เพิ่ม Tab Imported Good" (บรรทัด ~2122) — แสดงรายการสินค้านำเข้าเหมือนหน้า T/R
--   ตอน Convert L/C → T/R ให้ยกรายการสินค้าไปที่ T/R ต่อได้
--
--   lc_imported_goods: โครงเดียวกับ tr_imported_goods + เพิ่ม import_code
--     import_code = รหัสใบขนสินค้า/Import Entry (ช่องใหม่ตาม MoM)
--
--   *** ฟีเจอร์ใหม่ รอ Reconfirm กับลูกค้า (แสดง label สีแดงในหน้าจอ) ***
-- =====================================================================
create table if not exists lc_imported_goods (
  id             uuid primary key default gen_random_uuid(),
  lc_id          uuid not null references letters_of_credit(id) on delete cascade,
  reference_no   text not null,                 -- INV-IMP-2023-0421
  description    text,                           -- Auto parts (BMW Series)
  vendor         text,                           -- BMW (Thailand) Co., Ltd.
  import_code    text,                           -- รหัสใบขนสินค้า / Import Entry (ช่องใหม่ตาม MoM)
  amount_foreign numeric(18,2) not null default 0,
  sort_order     int not null default 0,
  created_at     timestamptz not null default now()
);
create index if not exists idx_lc_goods_lc on lc_imported_goods(lc_id);

alter table lc_imported_goods enable row level security;
do $$ begin
  create policy anon_all_lc_goods on lc_imported_goods for all using (true) with check (true);
exception when duplicate_object then null; end $$;

comment on table lc_imported_goods is 'รายการสินค้านำเข้าของ L/C (MoM 30Sep2026: เพิ่ม Tab Imported Good) · ยกไป T/R ตอน Convert';
comment on column lc_imported_goods.import_code is 'รหัสใบขนสินค้า / Import Entry · เพิ่มตาม MoM 30Sep2026 · รอ Reconfirm';

-- เผื่อยก import_code ไป T/R ด้วยตอน Convert (T/R เดิมยังไม่มีช่องนี้)
alter table tr_imported_goods add column if not exists import_code text;
