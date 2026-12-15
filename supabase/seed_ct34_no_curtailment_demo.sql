-- =====================================================================
-- Seed: CT-34 · ผู้จำหน่ายที่ยังไม่มีเงื่อนไขในทะเบียน → ใช้ค่า default
--   (FR-MST-CT-004 · FR-MST-CT-006)
--
--   ① Vendor (dealer) = "CT34 DEALER"  → ไม่มีเงื่อนไข Curtailment ในทะเบียน (ตั้งใจ)
--   ② Floor Plan "FP-CT34" ผูก vendor นี้ + รถ 2 คัน (รวม 1,000,000) + อัตรา 5% · term 365
--
-- ── ผลที่คาด (CT-34) ──────────────────────────────────────────────
--   เปิด FP-CT34 → แท็บ Schedule Calculate
--     • ขึ้นข้อความ: "ผู้จำหน่ายรายนี้ยังไม่มีตารางลดต้นในทะเบียน — ใช้ค่า default 90/180/270 ..."
--     • ตารางลดต้นถูกเติมด้วยค่า DEFAULT 90วัน 10% · 180วัน 10% · 270วัน 80% (ไม่ใช่ว่าง)
--     • ผู้ใช้เลือก "No Curtailment" หรือ "แก้ตารางเอง" ได้
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- cleanup
delete from fp_chassis  where fp_id = 'cccc0034-0000-0000-0000-00000f000034';
delete from floor_plans where fp_no = 'FP-CT34' or id = 'cccc0034-0000-0000-0000-00000f000034';
delete from curtailments where vendor = 'CT34 DEALER';   -- กันมีเงื่อนไขค้าง (ต้องไม่มี)
delete from vendors      where code = 'V-CT34-DEALER' or id = 'cccc0034-0000-0000-0000-00000000d034';

-- ① Vendor (dealer) — ไม่มีเงื่อนไข Curtailment (นี่คือจุดของเคส)
insert into vendors (id, code, name, vendor_type, fi_type, active, created_at, updated_at)
values
  ('cccc0034-0000-0000-0000-00000000d034','V-CT34-DEALER','CT34 DEALER','dealer','Non-Bank', true, now(), now());

-- ② Floor Plan ผูก vendor นี้ (term 365 · อัตรา 5% มีผล 2026-01-01)
insert into floor_plans
  (id, fp_no, name, finance_institution, vendor, schedule_mode,
   start_date, transaction_date, term_days, end_date, maturity_date,
   total_amount, amount, used_amount, currency, status, rate_cards, created_at, updated_at)
values
  ('cccc0034-0000-0000-0000-00000f000034','FP-CT34','FP-CT34',
   'BBL','CT34 DEALER','bmw',
   date '2026-08-01', date '2026-08-01', 365, date '2027-08-01', date '2027-08-01',
   2000000, 2000000, 0, 'THB', 'Active',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   now(), now());

-- ③ รถ 2 คัน (เงินต้น = ผลรวมราคารถ 1,000,000 → ตารางถึงจะมีตัวเลข)
insert into fp_chassis (fp_id, chassis_no, model, receive_date, amount, chassis_price, status, sort_order)
values
  ('cccc0034-0000-0000-0000-00000f000034','FP-CT34-CHS-001','BMW 320d', date '2026-08-01', 500000, 500000, 'In Stock', 0),
  ('cccc0034-0000-0000-0000-00000f000034','FP-CT34-CHS-002','BMW 520d', date '2026-08-01', 500000, 500000, 'In Stock', 1);

-- ตรวจผล — ต้องไม่มีเงื่อนไขของ CT34 DEALER (count = 0)
select 'curtailment ของ CT34 DEALER (ต้อง 0)' as check, count(*) as rows
  from curtailments where vendor = 'CT34 DEALER'
union all
select 'chassis ของ FP-CT34', count(*) from fp_chassis where fp_id = 'cccc0034-0000-0000-0000-00000f000034';
select fp_no, vendor, term_days, status from floor_plans where fp_no = 'FP-CT34';
