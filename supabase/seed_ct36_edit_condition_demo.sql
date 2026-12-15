-- =====================================================================
-- Seed: CT-36 · แก้เงื่อนไขลดต้นแล้วดูว่าสัญญาเดิมเปลี่ยนตามไหม
--   (FR-MST-CT-004)
--
--   ① Vendor (dealer) = "CT36 DEALER"
--   ② เงื่อนไข Curtailment (เมนู Curtailment): New2026 · มีผล 2026-01-01 → ไม่มีวันสิ้นสุด
--        Tiers เริ่มต้น 90วัน 10% · 180วัน 10% · 270วัน 80%
--   ③ Floor Plan "FP-CT36" ผูก vendor+type นี้ · TRANSACTION DATE 2026-11-01 (ในช่วง · ยังไม่ถึง 90 วัน แก้วันได้)
--        + รถ 2 คัน (รวม 1,000,000) + อัตรา 5% · term 365
--        → FP นี้ "ดึงเงื่อนไขจริง" มาใช้ (ไม่ใช่ default)
--
-- ── วิธีทดสอบ CT-36 ───────────────────────────────────────────────
--   1. เปิด FP-CT36 → แท็บ Schedule Calculate → จำค่างวดท้าย = 80% (ของเงื่อนไข)
--   2. ไปเมนู Curtailment → เปิดเงื่อนไขของ CT36 DEALER → แก้ tier3 (270 วัน) จาก 80% เป็น 70% → Save
--   3. กลับมาเปิด FP-CT36 → แท็บ Schedule Calculate อีกครั้ง
--      • งวดที่ "ลงบัญชีไปแล้ว" + ตารางในรายงาน = ค่าเดิม (ไม่เปลี่ยน)
--      • งวดที่ "ยังไม่ลงบัญชี" ในแท็บนี้ = คำนวณใหม่เป็น 70% (เพราะแท็บคำนวณสด)
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- cleanup
delete from fp_chassis  where fp_id = 'cccc0036-0000-0000-0000-00000f000036';
delete from floor_plans where fp_no = 'FP-CT36' or id = 'cccc0036-0000-0000-0000-00000f000036';
delete from curtailments where vendor = 'CT36 DEALER' or id = 'cccc0036-0000-0000-0000-0000000cd036';
delete from vendors      where code = 'V-CT36-DEALER' or id = 'cccc0036-0000-0000-0000-00000000d036';

-- ① Vendor (dealer)
insert into vendors (id, code, name, vendor_type, fi_type, active, created_at, updated_at)
values
  ('cccc0036-0000-0000-0000-00000000d036','V-CT36-DEALER','CT36 DEALER','dealer','Non-Bank', true, now(), now());

-- ② เงื่อนไข Curtailment (ไว้ให้ FP ดึงไปใช้ · แล้วทดสอบแก้ %)
insert into curtailments
  (id, vendor, vehicle_type, effective_start_date, effective_end_date,
   tier1_days, tier1_pct, tier2_days, tier2_pct, tier3_days, tier3_pct,
   tier4_days, tier4_pct, tier5_days, tier5_pct, tier6_days, tier6_pct,
   status, remark, created_at, updated_at)
values
  ('cccc0036-0000-0000-0000-0000000cd036','CT36 DEALER','New2026',
   date '2026-01-01', null,
   90,10, 180,10, 270,80,
   null,null, null,null, null,null,
   'Active','seed CT-36 · เงื่อนไขไว้ทดสอบแก้ % (เริ่ม 270=80%)', now(), now());

-- ③ Floor Plan ดึงเงื่อนไขนี้มาใช้ (vendor+type ตรง · วันอยู่ในช่วง · แก้วันได้)
insert into floor_plans
  (id, fp_no, name, finance_institution, vendor, curtail_type, schedule_mode,
   start_date, transaction_date, term_days, end_date, maturity_date,
   total_amount, amount, used_amount, currency, status, rate_cards, created_at, updated_at)
values
  ('cccc0036-0000-0000-0000-00000f000036','FP-CT36','FP-CT36',
   'BBL','CT36 DEALER','New2026','bmw',
   date '2026-11-01', date '2026-11-01', 365, date '2027-11-01', date '2027-11-01',
   2000000, 2000000, 0, 'THB', 'Active',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   now(), now());

-- ④ รถ 2 คัน (เงินต้น 1,000,000 → ตารางมีตัวเลข)
insert into fp_chassis (fp_id, chassis_no, model, receive_date, amount, chassis_price, status, sort_order)
values
  ('cccc0036-0000-0000-0000-00000f000036','FP-CT36-CHS-001','BMW 320d', date '2026-11-01', 500000, 500000, 'In Stock', 0),
  ('cccc0036-0000-0000-0000-00000f000036','FP-CT36-CHS-002','BMW 520d', date '2026-11-01', 500000, 500000, 'In Stock', 1);

-- ตรวจผล
select vendor, vehicle_type, effective_start_date, tier3_days, tier3_pct, status
  from curtailments where vendor = 'CT36 DEALER';
select fp_no, vendor, curtail_type, transaction_date,
       'ดึงเงื่อนไข CT36 DEALER (270=80%) · ลองไปแก้เป็น 70% แล้วเปิดดูใหม่' as note
  from floor_plans where fp_no = 'FP-CT36';
