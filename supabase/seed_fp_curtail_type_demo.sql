-- =====================================================================
-- Seed: FP สด (ยังไม่ลง JE) — ทดสอบ "ประเภทรถ (Curtailment Type)" + ลดต้นรายคัน
--        (MoM 30 ก.ย. บ.1635-1639 · เลือก type · + บ.1679/1699 ตัดรายคัน)
-- =====================================================================
-- vendor = BMW (Thailand) Co., Ltd. → seed นี้ใส่ทะเบียนลดต้น BMW 3 ชุด (New2026/Used2026/New2025)
--   → dropdown "ประเภทรถ (Type)" โผล่ใต้ VENDOR · ยังไม่ลง JE → เลือก Type ได้ · ลงบัญชีรายคันได้
--   (self-contained — ไม่ต้องรัน seed อื่นก่อน)
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1) เปิด FP-CURTAIL-TYPE (Active · ยังไม่ลง JE)
--   2) Primary Information → ใต้ช่อง VENDOR (BMW) จะมี dropdown "ประเภทรถ (Curtailment Type)"
--        → เลือก New / Used / New2026... → บรรทัด "ใช้ชุด:" + ตาราง Schedule เปลี่ยนตาม  ✅ เลือกได้
--   3) กด "📋 ลงบัญชีวันเบิกเงิน" (Drawdown) → ปลดล็อกปุ่ม JE รายงวด
--   4) Schedule Calculate → งวดลดต้น → "▸ รายคัน" → ปุ่ม "📋 ลงบัญชี" ต่อคัน (หรือปุ่มงวด=กดรวม)
--   5) ลองกลับไปเปลี่ยน Type หลังลง JE ลดต้น → dropdown จะ "ล็อก" (ถูกต้อง · กัน desync)
--
-- รันซ้ำได้ (ลบ FP → CA → MA)
-- =====================================================================

-- ⓪ ทะเบียนลดต้น BMW 3 ชุด (คนละประเภทรถ · ต่าง tier) → ให้ dropdown Type มีตัวเลือก
delete from curtailments where vendor = 'BMW (Thailand) Co., Ltd.' and remark like 'seed FPTYPE%';
insert into curtailments
  (vendor, vehicle_type, effective_start_date, effective_end_date,
   tier1_days, tier1_pct, tier2_days, tier2_pct, tier3_days, tier3_pct, status, remark)
values
  ('BMW (Thailand) Co., Ltd.', 'New2026',  date '2026-01-01', null, 90, 10, 180, 10, 270, 80, 'Active', 'seed FPTYPE · New2026'),
  ('BMW (Thailand) Co., Ltd.', 'Used2026', date '2026-01-01', null, 90, 20, 180, 30, 270, 50, 'Active', 'seed FPTYPE · Used2026'),
  ('BMW (Thailand) Co., Ltd.', 'New2025',  date '2026-01-01', null, 90, 30, 180, 30, 270, 40, 'Active', 'seed FPTYPE · New2025');

delete from fp_chassis        where fp_id = 'fcd10000-0000-0000-0000-0000000000f0';
delete from floor_plans       where fp_no = 'FP-CURTAIL-TYPE';
delete from credit_agreements where contract_number = 'CA-DEMO-FPTYPE';
delete from ma_subsidiaries   where ma_id = 'fcd10000-0000-0000-0000-0000000000a0';
delete from master_agreements where id    = 'fcd10000-0000-0000-0000-0000000000a0';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('fcd10000-0000-0000-0000-0000000000a0', 'KBANK', 'MA-DEMO-FPTYPE', 'MGC', 'Approved',
   current_date - 60, current_date + 720, 50000000, 0);

insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('fcd10000-0000-0000-0000-0000000000a0', 'MGC', 50000000, 0, 0);

-- ② CA · ประเภท FP
insert into credit_agreements
  (id, ca_name, contract_number, ma_id, subsidiary, facility_type_id,
   credit_line, utilization, currency, credit_type, finance_institution, start_date, end_date, status)
values
  ('fcd10000-0000-0000-0000-0000000000ca', 'CA เดโม — FP เลือก Curtailment Type', 'CA-DEMO-FPTYPE',
   'fcd10000-0000-0000-0000-0000000000a0', 'MGC',
   (select id from facility_types where code = 'FP' limit 1),
   20000000, 3000000, 'THB', 'Revolving', 'KBANK',
   current_date - 60, current_date + 720, 'Approved');

-- ③ Floor Plan · Active · ยังไม่ลง JE · vendor BMW (มีหลายชุด type)
insert into floor_plans
  (id, fp_no, name, ca_id, finance_institution, vendor, po_ref, schedule_mode,
   start_date, transaction_date, end_date, maturity_date,
   total_amount, amount, used_amount, currency, cap_pct, status, rate_cards)
values
  ('fcd10000-0000-0000-0000-0000000000f0', 'FP-CURTAIL-TYPE', 'FP เดโม — เลือก Curtailment Type + ตัดรายคัน',
   'fcd10000-0000-0000-0000-0000000000ca', 'KBANK', 'BMW (Thailand) Co., Ltd.', null, 'bmw',
   current_date - 40, current_date - 40, current_date + 360, current_date + 360,
   3750000, 3750000, 3000000, 'THB', 80, 'Active',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":null}]'::jsonb);

-- ④ Chassis 2 คัน · ยอดเบิกต่างกัน (ดูการตัดรายคันชัด)
insert into fp_chassis
  (fp_id, chassis_no, engine_no, model, receive_date,
   chassis_price, amount, status,
   original_location, current_location, location_modified_at, sold_date, sort_order)
values
  ('fcd10000-0000-0000-0000-0000000000f0', 'WBA-TYPE-A-0001', 'B48-TYA01', 'BMW 320i M Sport',
   current_date - 40, 2500000, 2000000, 'In Stock',
   'คลัง BMW ลาดกระบัง', 'คลัง BMW ลาดกระบัง', now(), null, 0),
  ('fcd10000-0000-0000-0000-0000000000f0', 'WBA-TYPE-B-0002', 'B48-TYB02', 'BMW 520d',
   current_date - 40, 1250000, 1000000, 'In Stock',
   'คลัง BMW ลาดกระบัง', 'คลัง BMW ลาดกระบัง', now(), null, 1);
