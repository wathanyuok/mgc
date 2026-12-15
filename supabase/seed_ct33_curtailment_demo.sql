-- =====================================================================
-- Seed: CT-33 · สัญญา (Floor Plan) ดึงตารางทยอยลดต้นจากทะเบียนเงื่อนไข
--   (FR-MST-CT-004)
--
--   ① Vendor (dealer) = "CT33 DEALER"  → ขึ้นใน dropdown VENDOR ของ Curtailment + Floor Plan
--   ② Curtailment condition: VENDOR=CT33 DEALER · TYPE=New2026 ·
--      EFFECTIVE 2026-01-01 → ไม่มีวันสิ้นสุด · Tiers 90วัน10% · 180วัน10% · 270วัน80%
--
--   ③ Floor Plan "FP-CT33" (Active) ผูก VENDOR=CT33 DEALER · Type=New2026 ·
--      TRANSACTION DATE=2026-08-01 (อยู่ในช่วงเงื่อนไข) · schedule_mode=bmw
--
-- ── วิธีทดสอบ CT-33 ───────────────────────────────────────────────
--   เปิดสัญญา Floor Plan "FP-CT33" → แท็บ Schedule Calculate
--     → ตารางทยอยลดต้นถูกเติมตาม Tiers: 90วัน 10% · 180วัน 10% · 270วัน 80% ให้เอง
--   (หรือสร้าง FP ใหม่เองก็ได้ · เลือก VENDOR=CT33 DEALER · Type=New2026 · TRANSACTION DATE ในช่วง)
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- cleanup
delete from floor_plans  where fp_no = 'FP-CT33' or id = 'cccc0033-0000-0000-0000-00000f000033';
delete from curtailments where vendor = 'CT33 DEALER' or id = 'cccc0033-0000-0000-0000-0000000cd033';
delete from vendors      where code = 'V-CT33-DEALER' or id = 'cccc0033-0000-0000-0000-00000000d033';

-- ① Vendor (dealer) — ให้ขึ้นใน dropdown VENDOR ทั้งหน้า Curtailment และ Floor Plan
insert into vendors (id, code, name, vendor_type, fi_type, active, created_at, updated_at)
values
  ('cccc0033-0000-0000-0000-00000000d033','V-CT33-DEALER','CT33 DEALER','dealer','Non-Bank', true, now(), now());

-- ② Curtailment condition (ทะเบียนเงื่อนไขทยอยลดต้น)
insert into curtailments
  (id, vendor, vehicle_type, effective_start_date, effective_end_date,
   tier1_days, tier1_pct, tier2_days, tier2_pct, tier3_days, tier3_pct,
   tier4_days, tier4_pct, tier5_days, tier5_pct, tier6_days, tier6_pct,
   status, remark, created_at, updated_at)
values
  ('cccc0033-0000-0000-0000-0000000cd033','CT33 DEALER','New2026',
   date '2026-01-01', null,
   90,10, 180,10, 270,80,
   null,null, null,null, null,null,
   'Active','seed CT-33 · ทยอยลดต้น 90/10 · 180/10 · 270/80', now(), now());

-- ③ Floor Plan ผูก vendor + type เดียวกัน · วันทำรายการอยู่ในช่วงเงื่อนไข
--   term_days = 365 → ครบกำหนด 2027-08-01 (ยาวพอให้ tiers 90/180/270 วันอยู่ในช่วงสัญญา)
--   effective_rate 5% + rate_card start_date 2026-01-01 → อัตรามีผล ณ วันทำรายการ (ตารางถึงจะคำนวณ)
insert into floor_plans
  (id, fp_no, name, finance_institution, vendor, curtail_type, schedule_mode,
   start_date, transaction_date, term_days, end_date, maturity_date,
   total_amount, amount, used_amount, currency, status, rate_cards, created_at, updated_at)
values
  ('cccc0033-0000-0000-0000-00000f000033','FP-CT33','FP-CT33',
   'BBL','CT33 DEALER','New2026','bmw',
   date '2026-08-01', date '2026-08-01', 365, date '2027-08-01', date '2027-08-01',
   2000000, 2000000, 0, 'THB', 'Active',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   now(), now());

-- ตรวจผล
select vendor, vehicle_type, effective_start_date, effective_end_date,
       tier1_days, tier1_pct, tier2_days, tier2_pct, tier3_days, tier3_pct, status
  from curtailments where vendor = 'CT33 DEALER';
select fp_no, vendor, curtail_type, schedule_mode, transaction_date, status
  from floor_plans where fp_no = 'FP-CT33';
