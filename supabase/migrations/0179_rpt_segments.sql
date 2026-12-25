-- ============================================================================
-- 0179: RPT Accounting + RPT Finance — Financial Segment เพิ่ม 2 ประเภท
--   RPT Accounting = รายการระหว่างกันทางบัญชี (บริษัท) · NS cseg_gl_rptaccount
--   RPT Finance    = รายการระหว่างกันทางการเงิน (บุคคล) · NS cseg_gl_rptfinance
--   โครงเดียวกับ subsidiaries / departments / locations / classes
-- ============================================================================

create table if not exists rpt_accounting (
  id                       uuid primary key default uuid_generate_v4(),
  code                     text,                    -- internal id (NS) เก็บเป็น text ให้ค้นง่าย
  name                     text not null,           -- Value (ชื่อบริษัท)
  subsidiary_apply         text not null default 'All',
  netsuite_rptaccount_id   text,                    -- NS internal id (ตัวจริงหลัง sync)
  active                   boolean not null default true,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index if not exists idx_rpt_accounting_active on rpt_accounting(active);

create table if not exists rpt_finance (
  id                       uuid primary key default uuid_generate_v4(),
  code                     text,
  name                     text not null,
  subsidiary_apply         text not null default 'All',
  netsuite_rptfinance_id   text,
  active                   boolean not null default true,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index if not exists idx_rpt_finance_active on rpt_finance(active);

-- คอลัมน์เก็บค่าที่เลือกบน transaction (ระดับเดียวกับ department/location)
-- เก็บ id + code + name ตามแพทเทิร์นเดิมของ segment อื่น
do $$
declare t text;
begin
  foreach t in array array['loans','overdrafts','leases','promissory_notes','trust_receipts',
                           'floor_plans','letter_guarantees','letters_of_credit','fx_forwards'] loop
    execute format('alter table %I add column if not exists rpt_accounting_id uuid', t);
    execute format('alter table %I add column if not exists rpt_accounting_code text', t);
    execute format('alter table %I add column if not exists rpt_accounting_name text', t);
    execute format('alter table %I add column if not exists rpt_finance_id uuid', t);
    execute format('alter table %I add column if not exists rpt_finance_code text', t);
    execute format('alter table %I add column if not exists rpt_finance_name text', t);
  end loop;
end $$;
