-- =====================================================================
-- Seed: FP — ทดสอบ Curtailment "ผูกกับ Chassis + ตัดยอดรายคัน" (MoM บ.1679/1681/1703)
-- =====================================================================
-- FP term ~400 วัน · รถ 2 คัน ยอดเบิกไม่เท่ากัน (ดูการตัดรายคันชัด)
--   • คัน A (WBA-CHS-A-0001) ยอดเบิก 2,000,000  → 10% = 200,000
--   • คัน B (WBA-CHS-B-0002) ยอดเบิก 1,000,000  → 10% = 100,000
--   Curtailment (default) = 90วัน 10% · 180วัน 10% · 270วัน 80%
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1) เปิด FP-CURTAIL-CHS (status Active)
--   2) กดปุ่ม "📋 ลงบัญชีวันเบิกเงิน" (Drawdown JE) ก่อน  ← ปลดล็อกปุ่ม JE รายงวด
--   3) แท็บ Schedule Calculate → งวดลดต้น (เช่น งวด 90 วัน) กด "▸ รายคัน"
--        → เห็น คัน A 200,000 · คัน B 100,000 + ยอดคงเหลือต่อคัน (ลดลงเรื่อยๆ)
--   4) กด "📋 ลงบัญชีงวดนี้" ที่งวดลดต้นนั้น → เปิด JE ที่สร้าง
--        → Dr Note Payable แยก 2 บรรทัด:  คัน A 200,000 · คัน B 100,000
--           Cr Cash 300,000   (รวม = ยอดงวด · balance)
--   5) ไล่ลงทุกงวดลดต้น (90/180/270) → คงเหลือต่อคันลดจนเป็น 0
--
-- ผลคาด: JE งวดลดต้นมี line แยกรายคัน (ผูก chassis) · ยอดตัดต่อคัน = ยอดเบิก × %
-- รันซ้ำได้ (ลบ FP → CA → MA)
-- =====================================================================

delete from fp_chassis        where fp_id = 'fcb10000-0000-0000-0000-0000000000f0';
delete from floor_plans       where fp_no = 'FP-CURTAIL-CHS';
delete from credit_agreements where contract_number = 'CA-DEMO-FPCHS';
delete from ma_subsidiaries   where ma_id = 'fcb10000-0000-0000-0000-0000000000a0';
delete from master_agreements where id    = 'fcb10000-0000-0000-0000-0000000000a0';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('fcb10000-0000-0000-0000-0000000000a0', 'KBANK', 'MA-DEMO-FPCHS', 'MGC', 'Approved',
   current_date - 60, current_date + 720, 50000000, 0);

insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('fcb10000-0000-0000-0000-0000000000a0', 'MGC', 50000000, 0, 0);

-- ② CA · ประเภท FP
insert into credit_agreements
  (id, ca_name, contract_number, ma_id, subsidiary, facility_type_id,
   credit_line, utilization, currency, credit_type, finance_institution, start_date, end_date, status)
values
  ('fcb10000-0000-0000-0000-0000000000ca', 'CA เดโม — FP Curtailment รายคัน', 'CA-DEMO-FPCHS',
   'fcb10000-0000-0000-0000-0000000000a0', 'MGC',
   (select id from facility_types where code = 'FP' limit 1),
   20000000, 3000000, 'THB', 'Revolving', 'KBANK',
   current_date - 60, current_date + 720, 'Approved');

-- ③ Floor Plan · Active · term ~400 วัน · เบิกแล้ว 3,000,000 (2 คัน)
--    vendor = 'BMW (Thailand) Co., Ltd.' (มีหลายชุดในทะเบียน) → จะเห็น dropdown "ประเภทรถ (Type)"
--    *** ต้องรัน seed_fp_curtailment_demo.sql (ทะเบียนลดต้น BMW) ก่อน ***
insert into floor_plans
  (id, fp_no, name, ca_id, finance_institution, vendor, po_ref, schedule_mode,
   start_date, transaction_date, end_date, maturity_date,
   total_amount, amount, used_amount, currency, cap_pct, status, rate_cards)
values
  ('fcb10000-0000-0000-0000-0000000000f0', 'FP-CURTAIL-CHS', 'FP เดโม — Curtailment ผูก Chassis + ตัดรายคัน',
   'fcb10000-0000-0000-0000-0000000000ca', 'KBANK', 'BMW (Thailand) Co., Ltd.', null, 'bmw',
   current_date - 40, current_date - 40, current_date + 360, current_date + 360,
   3750000, 3750000, 3000000, 'THB', 80, 'Active',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":null}]'::jsonb);

-- ④ Chassis 2 คัน · ยอดเบิกต่างกัน (ดูการตัดรายคันชัด)
insert into fp_chassis
  (fp_id, chassis_no, engine_no, model, receive_date,
   chassis_price, amount, status,
   original_location, current_location, location_modified_at, sold_date, sort_order)
values
  ('fcb10000-0000-0000-0000-0000000000f0', 'WBA-CHS-A-0001', 'B48-CHSA01', 'BMW 320i M Sport',
   current_date - 40, 2500000, 2000000, 'In Stock',
   'คลัง BMW ลาดกระบัง', 'คลัง BMW ลาดกระบัง', now(), null, 0),
  ('fcb10000-0000-0000-0000-0000000000f0', 'WBA-CHS-B-0002', 'B48-CHSB02', 'BMW 520d',
   current_date - 40, 1250000, 1000000, 'In Stock',
   'คลัง BMW ลาดกระบัง', 'คลัง BMW ลาดกระบัง', now(), null, 1);
