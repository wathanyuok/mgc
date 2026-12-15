-- =====================================================================
-- 0117 — L/C + T/R: เพิ่มตาราง Chassis (ตัวหลักประกัน) ใช้ grid เดียวกับ FP
--   MoM 30 Sep 2026: "LC ตัวแม่ไม่มีแท็บ Chassis ตัวหลักประกันเหมือนตัวอื่นๆ — ต้องมี ต้องมีด้วย"
--     → LC ต้องมีแท็บ Chassis แบบ FP/PN/Loan
--   T/R: MoM ไม่ได้สั่งตรง ๆ แต่รถ 1 คันผูกได้ 4 วงเงิน (FP·PN·TR·Term Loan) → ใส่ไว้ด้วย · รอ Reconfirm
--   โครงคอลัมน์เดียวกับ fp_chassis/loan_chassis (ChassisRow) · ปล่อยกู้เต็มราคา (cap 100%)
-- =====================================================================
create table if not exists lc_chassis (
  id                   uuid primary key default gen_random_uuid(),
  lc_id                uuid not null references letters_of_credit(id) on delete cascade,
  chassis_no           text not null,
  engine_no            text,
  model                text,
  receive_date         date,
  amount               numeric(18,2) not null default 0,
  chassis_price        numeric(18,2),
  curtail_id           uuid,
  status               text default 'In Stock',
  sort_order           int not null default 0,
  original_location    text,
  current_location     text,
  location_modified_at timestamptz,
  sold_date            date,
  sold_source          text,
  created_at           timestamptz not null default now()
);
create index if not exists idx_lc_chassis_lc on lc_chassis(lc_id);

create table if not exists tr_chassis (
  id                   uuid primary key default gen_random_uuid(),
  tr_id                uuid not null references trust_receipts(id) on delete cascade,
  chassis_no           text not null,
  engine_no            text,
  model                text,
  receive_date         date,
  amount               numeric(18,2) not null default 0,
  chassis_price        numeric(18,2),
  curtail_id           uuid,
  status               text default 'In Stock',
  sort_order           int not null default 0,
  original_location    text,
  current_location     text,
  location_modified_at timestamptz,
  sold_date            date,
  sold_source          text,
  created_at           timestamptz not null default now()
);
create index if not exists idx_tr_chassis_tr on tr_chassis(tr_id);

alter table lc_chassis enable row level security;
alter table tr_chassis enable row level security;
do $$ begin
  create policy anon_all_lc_chassis on lc_chassis for all using (true) with check (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy anon_all_tr_chassis on tr_chassis for all using (true) with check (true);
exception when duplicate_object then null; end $$;

comment on table lc_chassis is 'หลักประกัน Chassis ของ L/C (MoM 30Sep2026: LC ต้องมีแท็บ Chassis เหมือนตัวอื่น) · ยกไป T/R ตอน Convert';
comment on table tr_chassis is 'หลักประกัน Chassis ของ T/R (รถ 1 คันผูกได้ FP/PN/TR/Loan) · เพิ่มไว้ด้วย · รอ Reconfirm';
