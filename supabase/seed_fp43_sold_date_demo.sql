-- =====================================================================
-- Seed: FP-43 — บันทึกวันที่ขายรถ (SOLD DATE) · FR-FP-022 / UC-FP-002
-- =====================================================================
-- สร้าง Floor Plan สถานะ Active (วงเงินยังไม่ปิด) + รถ 2 คัน sold_date = null
--   เพื่อให้ tester เข้าไปใส่ SOLD DATE เองแล้ว Save
--
-- ── วิธีทดสอบ (ตรงกับ FP-43) ─────────────────────────────────────────
--   1) เปิด Floor Plan → FP-DEMO-SOLD (status Active)
--   2) แท็บ Chassis → เลือกรถ 1 คัน → ใส่ SOLD DATE (เช่น วันนี้) → Save
--   3) เมนู Reports → "Chassis Movement Report"
--        → รถคันนั้นขึ้นกลุ่ม "รถขายแล้วแต่วงเงินยังไม่ปิด" (งานค้าง) + นับอายุค้าง
--   4) กระดิ่ง/Notifications → "รถขายแล้วแต่ยังไม่ปิดสัญญา" → เห็นรถคันนั้น
--
-- ผลคาด: บันทึกได้ · โผล่ในรายงาน · มีแจ้งเตือน
-- หมายเหตุ: ถ้าปิดวงเงิน FP (status → Repaid/Closed) รถจะย้ายไปกลุ่ม "ปิดแล้ว"
--
-- รันซ้ำได้ (ลบ FP → CA → MA)
-- =====================================================================

delete from fp_chassis       where fp_id = 'fa430000-0000-0000-0000-0000000000f0';
delete from floor_plans      where fp_no = 'FP-DEMO-SOLD';
delete from credit_agreements where contract_number = 'CA-DEMO-FP43';
delete from ma_subsidiaries  where ma_id = 'fa430000-0000-0000-0000-0000000000a0';
delete from master_agreements where id   = 'fa430000-0000-0000-0000-0000000000a0';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status,
   start_date, end_date, credit_line, utilization)
values
  ('fa430000-0000-0000-0000-0000000000a0', 'KBANK', 'MA-DEMO-FP43', 'MGC', 'Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 0);

insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values
  ('fa430000-0000-0000-0000-0000000000a0', 'MGC', 50000000, 0, 0);

-- ② CA · ประเภท FP
insert into credit_agreements
  (id, ca_name, contract_number, ma_id, subsidiary, facility_type_id,
   credit_line, utilization, currency, credit_type, finance_institution,
   start_date, end_date, status)
values
  ('fa430000-0000-0000-0000-0000000000ca', 'CA เดโม — วงเงิน Floor Plan (FP-43)', 'CA-DEMO-FP43',
   'fa430000-0000-0000-0000-0000000000a0', 'MGC',
   (select id from facility_types where code = 'FP' limit 1),
   20000000, 4410000, 'THB', 'Revolving', 'KBANK',
   date '2026-01-01', date '2027-12-31', 'Approved');

-- ③ Floor Plan · Active (วงเงินยังไม่ปิด) · เบิกแล้ว 2 คัน
insert into floor_plans
  (id, fp_no, name, ca_id, finance_institution, vendor, po_ref, schedule_mode,
   start_date, transaction_date, end_date, maturity_date,
   total_amount, amount, used_amount, currency, cap_pct, status, rate_cards)
values
  ('fa430000-0000-0000-0000-0000000000f0', 'FP-DEMO-SOLD', 'FP เดโม — บันทึกวันที่ขายรถ',
   'fa430000-0000-0000-0000-0000000000ca', 'KBANK', 'BMW (Thailand) Co., Ltd.', null, 'bmw',
   date '2026-09-01', date '2026-09-01', date '2027-09-01', date '2027-09-01',
   4410000, 4410000, 4410000, 'THB', 80, 'Active',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":null}]'::jsonb);

-- ④ Chassis 2 คัน · sold_date = null (ให้ tester ใส่เอง)
insert into fp_chassis
  (fp_id, chassis_no, engine_no, model, receive_date,
   chassis_price, amount, status,
   original_location, current_location, location_modified_at, sold_date, sort_order)
values
  ('fa430000-0000-0000-0000-0000000000f0', 'WBA43SOLD0000001', 'B48-SOLD001', 'BMW 320i M Sport',
   current_date - 20, 2450000, 1960000, 'In Stock',
   'คลัง BMW ลาดกระบัง', 'คลัง BMW ลาดกระบัง', now(), null, 0),
  ('fa430000-0000-0000-0000-0000000000f0', 'WBA43SOLD0000002', 'B48-SOLD002', 'BMW 520d',
   current_date - 20, 3350000, 2450000, 'In Stock',
   'คลัง BMW ลาดกระบัง', 'คลัง BMW ลาดกระบัง', now(), null, 1);
