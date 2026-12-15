-- Seed: demo ทดสอบ "สกุลเงินของ transaction อิงตามวงเงิน (CA)" + คำเตือน soft เมื่อไม่ตรง
--   (helper กลาง caMismatchWarnings · MoM 30 ก.ย. 2026 §4 · ใช้ร่วม PN/Loan/OD/TR/FP/LG/LC)
--
-- สร้างวงเงิน (CA) 2 ใบ สถานะ Approved พร้อมใช้สร้าง Transaction:
--   1) CA-CCY-USD · สกุล USD · ธนาคาร BBL · วงเงิน 1,000,000 USD (@ 36.50 = 36.5M THB)
--   2) CA-CCY-CNY · สกุล CNY (หยวน) · ธนาคาร KBANK · วงเงิน 7,000,000 CNY (@ 5.10 = 35.7M THB)
--
-- วิธีทดสอบ (ใช้ได้ทุกโมดูลธุรกรรม — ช่องเลือกวงเงินโชว์ทุก CA ของบริษัท):
--   A) สร้าง P/N (หรือ Loan/OD/TR/FP/LG) → เลือกวงเงิน CA-CCY-USD
--      ผล: ช่องสกุลเงิน default เป็น USD ตามวงเงิน · ช่องธนาคารตามเป็น BBL
--   B) แก้สกุลเงินเป็น THB แล้ว Save
--      ผล: เตือน (ไม่บล็อก) "สกุลเงิน (THB) ไม่ตรงกับวงเงินที่เลือก (วงเงินเป็น USD) — บันทึกต่อได้"
--   C) แก้ธนาคารเป็น KBANK แล้ว Save
--      ผล: เตือน "ธนาคาร (KBANK) ไม่ตรงกับวงเงินที่เลือก (วงเงินเป็นของ BBL) — บันทึกต่อได้"
--   D) L/C: เปิดต่างสกุลจาก CA ได้ตาม MoM → ไม่เตือนเรื่องสกุล (เตือนเฉพาะธนาคาร)
--
-- รันซ้ำได้ (ลบของเดิมก่อน)

delete from credit_agreements where contract_number in ('CA-CCY-USD', 'CA-CCY-CNY');

-- 1) วงเงินสกุล USD · Approved · ธนาคาร BBL
insert into credit_agreements
  (id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, utilization,
   currency, credit_line_foreign, fx_rate, fx_rate_date,
   credit_type, finance_institution, start_date, end_date, status)
values
  ('cccc0000-0000-0000-0000-00000000c0a1',
   'CA-CCY-USD (วงเงินสกุล USD)', 'CA-CCY-USD', 'MCR',
   (select id from facility_types where code = 'PN' limit 1),
   36500000, 0,
   'USD', 1000000, 36.50, current_date,
   'Revolving', 'BBL',
   current_date - 30, current_date + 335, 'Approved');

-- 2) วงเงินสกุล CNY (หยวน) · Approved · ธนาคาร KBANK
insert into credit_agreements
  (id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, utilization,
   currency, credit_line_foreign, fx_rate, fx_rate_date,
   credit_type, finance_institution, start_date, end_date, status)
values
  ('cccc0000-0000-0000-0000-00000000c0a2',
   'CA-CCY-CNY (วงเงินสกุลหยวน)', 'CA-CCY-CNY', 'MCR',
   (select id from facility_types where code = 'PN' limit 1),
   35700000, 0,
   'CNY', 7000000, 5.10, current_date,
   'Revolving', 'KBANK',
   current_date - 30, current_date + 335, 'Approved');
