-- 0161_payment_methods.sql
-- Master ช่องทางชำระคืนหนี้ (payment method) — เดิม hardcode 2 ค่าในโค้ด
-- ย้ายมาเป็นตาราง lookup เพื่อให้จัดการ label/ลำดับ/เปิด-ปิด ได้จากหน้า Master
-- หมายเหตุ: facility.payment_method เก็บเป็น "code" (text) อ้างอิงตารางนี้ (ไม่ใช้ FK uuid
--           เพื่อไม่กระทบข้อมูลเดิมและคงความเบา) · logic การทำงานต่อ code ยังอยู่ในโค้ด

create table if not exists payment_methods (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,          -- ค่าที่เก็บใน facility.payment_method
  label       text not null,                 -- ข้อความแสดงใน dropdown/report
  sort_order  int  not null default 0,
  active      boolean not null default true, -- ปิดการใช้งานแทนการลบ (รักษา reference เดิม)
  created_at  timestamptz not null default now()
);

insert into payment_methods (code, label, sort_order) values
  ('bank_statement', 'Bank Statement (ตัดผ่านบัญชี / Direct Debit)', 1),
  ('cheque',         'Cheque (เช็ค)',                                 2)
on conflict (code) do nothing;
