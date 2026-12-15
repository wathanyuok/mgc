-- =====================================================================
-- Seed: LC-31 — เลือกอัตราจาก FX Forward ตอน Pay & Close
--
--   FXF-DEMO-LC31 : Active · Buy USD 150,000 @ forward 35.00  (ไว้ให้ผูก)
--   LC-DEMO-LC31  : Active · USD 150,000 @ 35.20 · ลงค่าธรรมเนียมแล้ว
--                   ยัง "ไม่ผูก FX" (ไม่มี lc_fx_links) → Pay & Close จะบอกให้ไปผูก
--
-- ── ทดสอบ ───────────────────────────────────────────────────────────
--   ข้อ 1: เปิด LC-DEMO-LC31 → กด Pay & Close → ตารางจัดสรร FX ว่าง
--          + ข้อความ "ยังไม่ผูก FX — ไปผูกที่แท็บ References ก่อน หรือใช้ Spot ทั้งก้อน"
--   ข้อ 2: ปิด dialog → แท็บ References → เพิ่ม FX = FXF-DEMO-LC31 → บันทึก
--          → กด Pay & Close อีกครั้ง → แถว FX โผล่ + อัตรา 35.00 เติมอัตโนมัติ
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- cleanup
delete from journal_entries where source_type in ('LC_FEE','LC_SETTLE','LC_FEE_RECOG')
  and source_id = 'cccc0001-0000-0000-0000-0000000031c1';
delete from lc_fx_links where lc_id = 'cccc0001-0000-0000-0000-0000000031c1';
delete from letters_of_credit where lc_no = 'LC-DEMO-LC31';
delete from fx_forwards where id = 'cccc0001-0000-0000-0000-0000000031fa' or fxf_no = 'FXF-DEMO-LC31';

-- ① FX Forward (Active · ไว้ให้ผูกตอนทดสอบข้อ 2)
insert into fx_forwards
  (id, fxf_no, name, ca_id, finance_institution, deal_date, transaction_date, maturity_date, value_date,
   term_days, direction, ccy_buy, ccy_sell, currency, notional_amount_foreign, amount_thb,
   amount_buy, amount_sell, spot_rate, forward_rate, swap_points, swap_discount, discount_mode,
   acct_cards, status, remark, created_at, updated_at)
values
  ('cccc0001-0000-0000-0000-0000000031fa','FXF-DEMO-LC31','FXF-DEMO-LC31 (Hedge LC-31)',
   null,'BBL', current_date - 50, current_date - 50, current_date + 130, current_date + 130,
   180,'Buy','USD','THB','USD',150000, 5250000, 150000, 5250000, 34.90, 35.00, 0.10, null, null,
   '[]'::jsonb,'Active','seed · FX สำหรับ LC-31 · forward 35.00', now(), now());

-- ② L/C (Active · ของมาถึงแล้ว · ลงค่าธรรมเนียมแล้ว · ยังไม่ผูก FX)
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
  ('cccc0001-0000-0000-0000-0000000031c1',
   'LC-DEMO-LC31', 'LC เดโม — ทดสอบเลือกอัตราจาก FX', null,
   null, 'BBL', 'Sight',
   'Bayerische Motoren Werke AG', 'บริษัท มิลเลนเนียม ออโต้ กรุ๊ป จำกัด', 'USD',
   150000, 35.20, current_date - 10, 5280000,
   current_date - 30, current_date - 30, current_date + 60, 90,
   current_date - 8, current_date - 5, 60,
   'full_term', 1.50, 0, 79200,
   false, null, null,
   'Active', '[]'::jsonb, '[]'::jsonb,
   'seed · LC-31 · ยังไม่ผูก FX → Pay & Close จะบอกให้ไปผูกที่ References', 'Seed', 'Seed');

-- ③ Upfront Fee JE (gate ของ Active operations — ต้อง Posted ถึงจะกด Pay & Close ได้)
insert into journal_entries
  (id, je_number, source_type, source_id, source_period, je_date, description, total_dr, total_cr,
   status, posted_by, posted_at, is_reversal, remark)
values
  ('cccc0001-0000-0000-0000-00000031012a', next_je_number(), 'LC_FEE',
   'cccc0001-0000-0000-0000-0000000031c1', 0, current_date - 8,
   'LC-DEMO-LC31 — ค่าธรรมเนียม L/C (Upfront)', 79200, 79200,
   'Posted', 'seed', now(), false, 'seed upfront fee · LC-31');

-- ④ ตรวจผล — LC Active · ยังไม่ผูก FX (fx_links = 0) · มี FXF ให้ผูก
select l.lc_no, l.status, l.currency, l.amount_foreign,
       (select count(*) from lc_fx_links x where x.lc_id = l.id) as fx_links,
       (select fxf_no from fx_forwards f where f.id='cccc0001-0000-0000-0000-0000000031fa') as fxf_to_link
from letters_of_credit l where l.lc_no = 'LC-DEMO-LC31';
