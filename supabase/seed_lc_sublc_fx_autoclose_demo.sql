-- =====================================================================
-- Seed: LC สัญญาแม่ + 2 สัญญาย่อย — ทดสอบ (ตาม MoM 30 Sep 2026)
--   1) ปิด/จ่ายทำที่ "ตัวลูก" · ตัวแม่ที่มีลูก → ปุ่ม Pay & Close ถูกล็อก
--   2) ปิดลูกครบทุกตัว → ตัวแม่ปิดอัตโนมัติ
--   3) Sub เลือก FX ได้เฉพาะชุดของแม่ (lc_fx_links) + Note แดงบนหน้า sub
--   4) แท็บ Chassis (LC) — ยกไป TR ตอน Convert
--
-- โครงสร้าง:
--   FX: FXF-DEMO-A (35.00) · FXF-DEMO-B (35.50)  [Active ทั้งคู่ · ชุดของตัวแม่]
--   แม่ LC-DEMO-AUTOCLOSE (Active · amount_foreign=0 เพราะแบ่งครบ) · ผูก FX A+B · chassis 1 คัน
--   ลูก S1 (Active · 150,000 USD) · ผูก FX A · upfront JE แล้ว (กด Pay & Close ได้) · chassis 1 คัน
--   ลูก S2 (Active · 150,000 USD) · ผูก FX B · upfront JE แล้ว (กด Pay & Close ได้) · chassis 1 คัน
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   • เปิดแม่ → ปุ่ม Pay & Close "จาง" (มีลูก) · แท็บ Chassis เห็นรถ
--   • เปิดลูก S1 → แท็บ References: FX เลือกได้แค่ A/B (ชุดแม่) + note แดง · กด Pay & Close ได้
--   • ปิด S1 → แม่ยัง Active (S2 ยังเปิด)
--   • ปิด S2 → เด้ง "ปิดสัญญาแม่อัตโนมัติ" · แม่กลายเป็น Closed
--
-- รันซ้ำได้ (ลบลูกก่อนแม่ · ลบ JE/FX/Chassis ที่อิง id ก่อน)
-- =====================================================================

-- cleanup (idempotent)
delete from journal_entries where source_type in ('LC_FEE','LC_SETTLE')
  and source_id in ('aaaa1111-0000-0000-0000-0000000000c1','aaaa1111-0000-0000-0000-0000000000c2','aaaa1111-0000-0000-0000-0000000000c0');
delete from lc_fx_links   where lc_id in ('aaaa1111-0000-0000-0000-0000000000c0','aaaa1111-0000-0000-0000-0000000000c1','aaaa1111-0000-0000-0000-0000000000c2');
delete from lc_chassis    where lc_id in ('aaaa1111-0000-0000-0000-0000000000c0','aaaa1111-0000-0000-0000-0000000000c1','aaaa1111-0000-0000-0000-0000000000c2');
delete from letters_of_credit where lc_no in ('LC-DEMO-AUTOCLOSE-S1','LC-DEMO-AUTOCLOSE-S2');  -- ลูกก่อน
delete from letters_of_credit where lc_no in ('LC-DEMO-AUTOCLOSE');
delete from fx_forwards   where id in ('aaaa1111-0000-0000-0000-0000000000fa','aaaa1111-0000-0000-0000-0000000000fb');

-- ── FX Forwards (ชุดของตัวแม่) ───────────────────────────────────────
insert into fx_forwards
  (id, fxf_no, name, ca_id, finance_institution, deal_date, transaction_date, maturity_date, value_date,
   term_days, direction, ccy_buy, ccy_sell, currency, notional_amount_foreign, amount_thb,
   amount_buy, amount_sell, spot_rate, forward_rate, swap_points, swap_discount, discount_mode,
   acct_cards, status, remark, created_at, updated_at)
values
  ('aaaa1111-0000-0000-0000-0000000000fa','FXF-DEMO-A','FXF-DEMO-A (Hedge ชุดแม่ LC-AUTOCLOSE)',
   null,'BBL', current_date - 60, current_date - 60, current_date + 120, current_date + 120,
   180,'Buy','USD','THB','USD',150000, 5250000, 150000, 5250000, 34.90, 35.00, 0.10, null, null,
   '[]'::jsonb,'Active','seed · FX ชุดแม่ A · forward 35.00', now(), now()),
  ('aaaa1111-0000-0000-0000-0000000000fb','FXF-DEMO-B','FXF-DEMO-B (Hedge ชุดแม่ LC-AUTOCLOSE)',
   null,'BBL', current_date - 55, current_date - 55, current_date + 125, current_date + 125,
   180,'Buy','USD','THB','USD',150000, 5325000, 150000, 5325000, 35.40, 35.50, 0.10, null, null,
   '[]'::jsonb,'Active','seed · FX ชุดแม่ B · forward 35.50', now(), now());

-- ── A) สัญญาแม่ Active (แบ่งครบ → amount_foreign = 0) ───────────────
insert into letters_of_credit
  (id, lc_no, name, parent_lc_id, ca_id, finance_institution, lc_type,
   beneficiary, applicant, currency,
   amount_foreign, conversion_rate, conversion_date, amount,
   issue_date, transaction_date, expiry_date, term_days,
   estimated_arrival_date, actual_arrival_date, deal_of_lending_days,
   fee_mode, fee_rate, engagement_fee, fee_amount,
   shared_limit_with_tr, reference_contract, reference_fxf_id,
   status, rate_cards, acct_cards, remark, created_by, updated_by)
values
  ('aaaa1111-0000-0000-0000-0000000000c0',
   'LC-DEMO-AUTOCLOSE', 'LC เดโม — แม่ (ปิด auto เมื่อลูกครบ)', null,
   null, 'BBL', 'Sight',
   'Bayerische Motoren Werke AG', 'บริษัท มิลเลนเนียม ออโต้ กรุ๊ป จำกัด', 'USD',
   0, 35.20, current_date - 30, 0,
   current_date - 30, current_date - 30, current_date + 90, 120,
   current_date + 10, null, 60,
   'full_term', 1.50, 0, 0,
   false, null, 'aaaa1111-0000-0000-0000-0000000000fa',
   'Active',
   '[{"id":"rc-1","type":"Fixed","rate":1.5,"condition":0,"start_date":"2026-09-01"}]'::jsonb,
   '[{"id":"ac-1","type":"FEE EXPENSE ACCOUNT","gl":"5511101 ค่าธรรมเนียมธนาคาร"},
     {"id":"ac-2","type":"PREPAID ACCOUNT","gl":"1191405 ค่าใช้จ่ายจ่ายล่วงหน้า-ค่าธรรมเนียม"},
     {"id":"ac-3","type":"CASH / BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"},
     {"id":"ac-4","type":"AP CAR ACCOUNT","gl":"2121206 เจ้าหนี้การค้าต่างประเทศ-Non RPT"},
     {"id":"ac-5","type":"FX GAIN ACCOUNT","gl":"4929103 กำไรจากการปรับปรุงอัตราแลกเปลี่ยนเงินตรา"},
     {"id":"ac-6","type":"FX LOSS ACCOUNT","gl":"5439907 ขาดทุนจากการปรับปรุงอัตราแลกเปลี่ยนเงินตรา"}]'::jsonb,
   'เดโม: ตัวแม่มีลูก 2 ใบ · Pay & Close ต้องถูกล็อก', 'Seed', 'Seed');

-- ── B) สัญญาย่อย S1 (Active · 150,000 · FX = A) ─────────────────────
insert into letters_of_credit
  (id, lc_no, name, parent_lc_id, ca_id, finance_institution, lc_type,
   beneficiary, applicant, currency,
   amount_foreign, conversion_rate, conversion_date, amount,
   issue_date, transaction_date, expiry_date, term_days,
   estimated_arrival_date, actual_arrival_date, deal_of_lending_days,
   fee_mode, fee_rate, engagement_fee, fee_amount,
   shared_limit_with_tr, reference_contract, reference_fxf_id,
   status, rate_cards, acct_cards, remark, created_by, updated_by)
values
  ('aaaa1111-0000-0000-0000-0000000000c1',
   'LC-DEMO-AUTOCLOSE-S1', 'LC-DEMO-AUTOCLOSE-S1', 'aaaa1111-0000-0000-0000-0000000000c0',
   null, 'BBL', 'Sight',
   'Bayerische Motoren Werke AG', 'บริษัท มิลเลนเนียม ออโต้ กรุ๊ป จำกัด', 'USD',
   150000, 35.20, current_date - 10, 5280000,
   current_date - 30, current_date - 10, current_date + 50, 60,
   null, current_date - 10, 60,
   'full_term', 1.50, 0, 79200,
   false, null, 'aaaa1111-0000-0000-0000-0000000000fa',
   'Active',
   '[{"id":"rc-1","type":"Fixed","rate":1.5,"condition":0,"start_date":"2026-09-01"}]'::jsonb,
   '[{"id":"ac-1","type":"FEE EXPENSE ACCOUNT","gl":"5511101 ค่าธรรมเนียมธนาคาร"},
     {"id":"ac-2","type":"PREPAID ACCOUNT","gl":"1191405 ค่าใช้จ่ายจ่ายล่วงหน้า-ค่าธรรมเนียม"},
     {"id":"ac-3","type":"CASH / BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"},
     {"id":"ac-4","type":"AP CAR ACCOUNT","gl":"2121206 เจ้าหนี้การค้าต่างประเทศ-Non RPT"},
     {"id":"ac-5","type":"FX GAIN ACCOUNT","gl":"4929103 กำไรจากการปรับปรุงอัตราแลกเปลี่ยนเงินตรา"},
     {"id":"ac-6","type":"FX LOSS ACCOUNT","gl":"5439907 ขาดทุนจากการปรับปรุงอัตราแลกเปลี่ยนเงินตรา"}]'::jsonb,
   'รับมอบ lot 1 · FX = A · กด Pay & Close ได้', 'Seed', 'Seed');

-- ── C) สัญญาย่อย S2 (Active · 150,000 · FX = B) ─────────────────────
insert into letters_of_credit
  (id, lc_no, name, parent_lc_id, ca_id, finance_institution, lc_type,
   beneficiary, applicant, currency,
   amount_foreign, conversion_rate, conversion_date, amount,
   issue_date, transaction_date, expiry_date, term_days,
   estimated_arrival_date, actual_arrival_date, deal_of_lending_days,
   fee_mode, fee_rate, engagement_fee, fee_amount,
   shared_limit_with_tr, reference_contract, reference_fxf_id,
   status, rate_cards, acct_cards, remark, created_by, updated_by)
values
  ('aaaa1111-0000-0000-0000-0000000000c2',
   'LC-DEMO-AUTOCLOSE-S2', 'LC-DEMO-AUTOCLOSE-S2', 'aaaa1111-0000-0000-0000-0000000000c0',
   null, 'BBL', 'Sight',
   'Bayerische Motoren Werke AG', 'บริษัท มิลเลนเนียม ออโต้ กรุ๊ป จำกัด', 'USD',
   150000, 35.20, current_date - 8, 5280000,
   current_date - 30, current_date - 8, current_date + 52, 60,
   null, current_date - 8, 60,
   'full_term', 1.50, 0, 79200,
   false, null, 'aaaa1111-0000-0000-0000-0000000000fb',
   'Active',
   '[{"id":"rc-1","type":"Fixed","rate":1.5,"condition":0,"start_date":"2026-09-01"}]'::jsonb,
   '[{"id":"ac-1","type":"FEE EXPENSE ACCOUNT","gl":"5511101 ค่าธรรมเนียมธนาคาร"},
     {"id":"ac-2","type":"PREPAID ACCOUNT","gl":"1191405 ค่าใช้จ่ายจ่ายล่วงหน้า-ค่าธรรมเนียม"},
     {"id":"ac-3","type":"CASH / BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"},
     {"id":"ac-4","type":"AP CAR ACCOUNT","gl":"2121206 เจ้าหนี้การค้าต่างประเทศ-Non RPT"},
     {"id":"ac-5","type":"FX GAIN ACCOUNT","gl":"4929103 กำไรจากการปรับปรุงอัตราแลกเปลี่ยนเงินตรา"},
     {"id":"ac-6","type":"FX LOSS ACCOUNT","gl":"5439907 ขาดทุนจากการปรับปรุงอัตราแลกเปลี่ยนเงินตรา"}]'::jsonb,
   'รับมอบ lot 2 · FX = B · กด Pay & Close ได้', 'Seed', 'Seed');

-- ── FX links (ตัวแม่ผูก A+B · ลูกเลือกเฉพาะชุดแม่) ──────────────────
insert into lc_fx_links (lc_id, fxf_id, allocated_amount) values
  ('aaaa1111-0000-0000-0000-0000000000c0','aaaa1111-0000-0000-0000-0000000000fa', null),
  ('aaaa1111-0000-0000-0000-0000000000c0','aaaa1111-0000-0000-0000-0000000000fb', null),
  ('aaaa1111-0000-0000-0000-0000000000c1','aaaa1111-0000-0000-0000-0000000000fa', null),
  ('aaaa1111-0000-0000-0000-0000000000c2','aaaa1111-0000-0000-0000-0000000000fb', null);

-- ── Chassis (ตัวหลักประกัน · เหมือน FP · cap 100%) ─────────────────
insert into lc_chassis (lc_id, chassis_no, engine_no, model, receive_date, amount, chassis_price,
                        status, sort_order, original_location, current_location, location_modified_at)
values
  ('aaaa1111-0000-0000-0000-0000000000c0','WBADEMO0000MAIN01','B58-DEMO-MAIN1','BMW X5 xDrive40i',
   current_date - 10, 4290000, 4290000, 'In Stock', 0, 'MAG Latphrao', 'MAG Latphrao', now()),
  ('aaaa1111-0000-0000-0000-0000000000c1','WBADEMO0000SUB101','B48-DEMO-SUB11','BMW 320i M Sport',
   current_date - 10, 1800000, 1800000, 'In Stock', 0, 'MAG Rama 9', 'MAG Rama 9', now()),
  ('aaaa1111-0000-0000-0000-0000000000c2','WBADEMO0000SUB201','B58-DEMO-SUB21','BMW X7 xDrive40d',
   current_date - 8, 5990000, 5990000, 'In Stock', 0, 'MAG Latphrao', 'MAG Latphrao', now());

-- ── Upfront LC_FEE JE (Posted) ให้สองลูก — hasUpfrontJE ปุ่ม Pay & Close ถึงกดได้ ──
insert into journal_entries
  (id, je_number, source_type, source_id, source_period, je_date, description, total_dr, total_cr,
   status, posted_by, posted_at, is_reversal, remark)
values
  ('aaaa1111-0000-0000-0000-00000000012a', next_je_number(), 'LC_FEE',
   'aaaa1111-0000-0000-0000-0000000000c1', 0, current_date - 10,
   'LC-DEMO-AUTOCLOSE-S1 — ค่าธรรมเนียม L/C (Upfront)', 79200, 79200,
   'Posted', 'seed', now(), false, 'seed upfront fee · ลูก S1'),
  ('aaaa1111-0000-0000-0000-00000000012b', next_je_number(), 'LC_FEE',
   'aaaa1111-0000-0000-0000-0000000000c2', 0, current_date - 8,
   'LC-DEMO-AUTOCLOSE-S2 — ค่าธรรมเนียม L/C (Upfront)', 79200, 79200,
   'Posted', 'seed', now(), false, 'seed upfront fee · ลูก S2');
