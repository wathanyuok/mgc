-- =====================================================================
-- Seed: CT-35 · วันทำรายการนอกช่วงของเงื่อนไข → ไม่ดึงเงื่อนไข ใช้ default
--   (FR-MST-CT-004 · FR-MST-CT-005)
--
--   ① Vendor (dealer) = "CT35 DEALER"
--   ② เงื่อนไข Curtailment: EFFECTIVE 2026-09-01 ถึง 2026-09-30 (ช่วงแคบ) · Tiers 90/10 180/10 270/80
--   ③ Floor Plan "FP-CT35" ผูก vendor นี้ · TRANSACTION DATE = 2026-11-01 (นอกช่วง = หลังวันสิ้นสุด)
--      + รถ 2 คัน (รวม 1,000,000) + อัตรา 5% · term 365
--      ** วันทำรายการยังไม่ถึง 90 วัน → ช่อง TRANSACTION DATE แก้บนจอได้ (ไม่ถูกล็อก) **
--
-- ── ผลที่คาด (CT-35) ──────────────────────────────────────────────
--   เปิด FP-CT35 → แท็บ Schedule Calculate
--     • ระบบไม่ดึงเงื่อนไข 1-30 ก.ย. มาให้ (เพราะ 2026-11-01 นอกช่วง)
--     • ตกไปใช้ค่า DEFAULT 90/180/270 = 10/10/80% + ข้อความ "ยังไม่มีตารางลดต้นในทะเบียน — ใช้ค่า default..."
--   ลองแก้ช่อง TRANSACTION DATE บนจอเป็น 2026-09-15 (ในช่วง) → เงื่อนไขจริงจะถูกดึงมาแทน default ทันที
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- cleanup
delete from fp_chassis  where fp_id = 'cccc0035-0000-0000-0000-00000f000035';
delete from floor_plans where fp_no = 'FP-CT35' or id = 'cccc0035-0000-0000-0000-00000f000035';
delete from curtailments where vendor = 'CT35 DEALER' or id = 'cccc0035-0000-0000-0000-0000000cd035';
delete from vendors      where code = 'V-CT35-DEALER' or id = 'cccc0035-0000-0000-0000-00000000d035';

-- ① Vendor (dealer)
insert into vendors (id, code, name, vendor_type, fi_type, active, created_at, updated_at)
values
  ('cccc0035-0000-0000-0000-00000000d035','V-CT35-DEALER','CT35 DEALER','dealer','Non-Bank', true, now(), now());

-- ② เงื่อนไข Curtailment — ช่วงมีผลแคบ (ก.ย. 2026) · FP วันทำรายการจะอยู่นอกช่วงนี้
insert into curtailments
  (id, vendor, vehicle_type, effective_start_date, effective_end_date,
   tier1_days, tier1_pct, tier2_days, tier2_pct, tier3_days, tier3_pct,
   tier4_days, tier4_pct, tier5_days, tier5_pct, tier6_days, tier6_pct,
   status, remark, created_at, updated_at)
values
  ('cccc0035-0000-0000-0000-0000000cd035','CT35 DEALER','New2026',
   date '2026-09-01', date '2026-09-30',
   90,15, 180,15, 270,70,
   null,null, null,null, null,null,
   'Active','seed CT-35 · เงื่อนไขช่วง 1-30 ก.ย. 2026 (ไว้ทดสอบ out-of-range)', now(), now());

-- ③ Floor Plan — TRANSACTION DATE 2026-08-01 (ก่อนวันเริ่มเงื่อนไข = นอกช่วง)
insert into floor_plans
  (id, fp_no, name, finance_institution, vendor, curtail_type, schedule_mode,
   start_date, transaction_date, term_days, end_date, maturity_date,
   total_amount, amount, used_amount, currency, status, rate_cards, created_at, updated_at)
values
  ('cccc0035-0000-0000-0000-00000f000035','FP-CT35','FP-CT35',
   'BBL','CT35 DEALER','New2026','bmw',
   date '2026-11-01', date '2026-11-01', 365, date '2027-11-01', date '2027-11-01',
   2000000, 2000000, 0, 'THB', 'Active',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   now(), now());

-- ④ รถ 2 คัน (เงินต้น 1,000,000 → ตารางมีตัวเลข)
insert into fp_chassis (fp_id, chassis_no, model, receive_date, amount, chassis_price, status, sort_order)
values
  ('cccc0035-0000-0000-0000-00000f000035','FP-CT35-CHS-001','BMW 320d', date '2026-11-01', 500000, 500000, 'In Stock', 0),
  ('cccc0035-0000-0000-0000-00000f000035','FP-CT35-CHS-002','BMW 520d', date '2026-11-01', 500000, 500000, 'In Stock', 1);

-- ตรวจผล
select vendor, effective_start_date, effective_end_date, tier1_days, tier1_pct, status
  from curtailments where vendor = 'CT35 DEALER';
select fp_no, vendor, transaction_date, term_days,
       'วันทำรายการ 2026-11-01 อยู่นอกช่วง 2026-09-01..09-30 → ใช้ default · ยังไม่ถึง 90 วัน แก้วันบนจอได้' as note
  from floor_plans where fp_no = 'FP-CT35';
