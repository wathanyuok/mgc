-- ============================================================
-- Seed: PN00051 — Reconcile ครบทั้ง "ตัดเกิน" + "ตัดขาด" ในใบเดียว
--   facility_id = lookup จาก pn_number = 'PN00051'
--
-- อิงยอด Reconcile ของ PN00051 (P/N จ่ายดอกรายงวด · เงินต้นคืนงวดสุดท้าย):
--   งวด 1 : due 30/09/2026 · TOTAL DUE 27.40        → ธนาคารตัด 27.40     (ตรง → Bank Confirmed)
--   งวด 2 : due 31/10/2026 · TOTAL DUE 424.66       → ธนาคารตัด 450.00    (เกิน 25.34  → ตัดเกิน / Refund Pending)
--   งวด 3 : due 27/11/2026 · TOTAL DUE 100,369.86   → ธนาคารตัด 100,000.00 (ขาด 369.86 → ตัดขาด / Shortfall Pending)
--
-- ผลบนหน้า Reconcile:
--   • งวด 2 → การ์ด "💰 Refund Pending" + ปุ่ม "ได้รับแล้ว"       (refund_pending = true)
--   • งวด 3 → การ์ด "⚠️ ตัดขาด · รอดำเนินการ" + ปุ่ม "ทำจ่าย/เคลียร์แล้ว" (shortfall_pending = true)
--
-- ⚠ ต้องรัน migration 0135_facility_shortfall ก่อน (คอลัมน์ shortfall_*)
-- SELF-CONTAINED · รันซ้ำได้ (ลบของเดิมก่อน)
-- ============================================================

-- ⓪ DIAGNOSTIC — ยืนยันว่ามี PN00051
select id, pn_number, name, status from promissory_notes
 where pn_number ilike '%00051%' or name ilike '%00051%'
 order by created_at desc;

-- helper: facility_id ของ PN00051
--   (ใช้ซ้ำหลายที่ผ่าน subquery coalesce เผื่อชื่อ/เลขไม่ตรงเป๊ะ)

-- ── ลบของเดิม (รันซ้ำได้) ──
-- 1) ลบ adjustment demo เดิมของ PN00051 งวด 2-3
delete from facility_adjustments
 where facility_id = coalesce(
         (select id from promissory_notes where pn_number='PN00051' limit 1),
         (select id from promissory_notes where name='PN00051' limit 1),
         (select id from promissory_notes where pn_number ilike '%00051%' order by created_at desc limit 1))
   and period in (2,3)
   and reason in ('bank_overcut','bank_shortcut');
-- 2) ลบ bank lines ของ PN00051 งวด 1-3 จาก "ทุก statement" (กันชน unique key กับ seed เดิม เช่น ...b1)
delete from bank_statement_lines
 where facility_type_id = (select id from facility_types where code='PN' limit 1)
   and facility_id = coalesce(
         (select id from promissory_notes where pn_number='PN00051' limit 1),
         (select id from promissory_notes where name='PN00051' limit 1),
         (select id from promissory_notes where pn_number ilike '%00051%' order by created_at desc limit 1))
   and source_period in (1,2,3);
-- 3) ลบ statement demo เดิม (...b1 จาก seed reconcile/refund) + ของไฟล์นี้ (...c2) ทิ้งให้สะอาด
delete from bank_statement_lines where statement_id in ('d9d9bc00-0000-0000-0000-0000000000b1','d9d9bc00-0000-0000-0000-0000000000c2');
delete from bank_statements      where id           in ('d9d9bc00-0000-0000-0000-0000000000b1','d9d9bc00-0000-0000-0000-0000000000c2');

-- ① Bank Statement (หัว)
insert into bank_statements
  (id, finance_institution, account_no, statement_name, statement_period, source, inactive, remark, created_at, updated_at)
values
  ('d9d9bc00-0000-0000-0000-0000000000c2','BBL','181-3-11063-0',
   'PN00051 — Overcut + Shortcut Demo','2026-Q4','Manual', false,
   'seed · demo Reconcile ตัดเกิน(งวด2) + ตัดขาด(งวด3) ของ PN00051', now(), now());

-- ② Bank Statement Lines · ผูก PN00051 · ระบุ source_period
insert into bank_statement_lines
  (id, statement_id, tx_date, tx_time, txn_code, description, debit, credit, balance,
   source, remark, sort_order, facility_type_id, facility_id, source_period)
values
  -- งวด 1 : ตรง → Bank Confirmed
  ('d9d9bc00-0000-0000-0000-00000000c201','d9d9bc00-0000-0000-0000-0000000000c2',
   date '2026-09-30','10:15','TRANSFER','จ่ายดอกเบี้ย PN00051 งวด 1', 0, 27.40, 27.40,
   'Manual','seed · ตรง TOTAL DUE งวด 1 (27.40)', 0,
   (select id from facility_types where code='PN' limit 1),
   coalesce((select id from promissory_notes where pn_number='PN00051' limit 1),
            (select id from promissory_notes where name='PN00051' limit 1),
            (select id from promissory_notes where pn_number ilike '%00051%' order by created_at desc limit 1)), 1),
  -- งวด 2 : ตัดเกิน 25.34 → Refund Pending
  ('d9d9bc00-0000-0000-0000-00000000c202','d9d9bc00-0000-0000-0000-0000000000c2',
   date '2026-10-31','10:20','TRANSFER','จ่ายดอกเบี้ย PN00051 งวด 2 (ตัดเกิน)', 0, 450.00, 477.40,
   'Manual','seed · ควร 424.66 ตัดจริง 450.00 → เกิน 25.34', 1,
   (select id from facility_types where code='PN' limit 1),
   coalesce((select id from promissory_notes where pn_number='PN00051' limit 1),
            (select id from promissory_notes where name='PN00051' limit 1),
            (select id from promissory_notes where pn_number ilike '%00051%' order by created_at desc limit 1)), 2),
  -- งวด 3 : ตัดขาด 369.86 → Shortfall Pending
  ('d9d9bc00-0000-0000-0000-00000000c203','d9d9bc00-0000-0000-0000-0000000000c2',
   date '2026-11-27','10:25','TRANSFER','จ่ายเงินต้น+ดอกเบี้ย PN00051 งวด 3 (ตัดขาด)', 0, 100000.00, 100477.40,
   'Manual','seed · ควร 100,369.86 ตัดจริง 100,000.00 → ขาด 369.86', 2,
   (select id from facility_types where code='PN' limit 1),
   coalesce((select id from promissory_notes where pn_number='PN00051' limit 1),
            (select id from promissory_notes where name='PN00051' limit 1),
            (select id from promissory_notes where pn_number ilike '%00051%' order by created_at desc limit 1)), 3);

-- ③ facility_adjustments — งวด 2 (ตัดเกิน) + งวด 3 (ตัดขาด)
insert into facility_adjustments
  (id, facility_type_id, facility_id, period, bank_statement_line_id,
   original_principal, original_interest, original_total,
   adjusted_principal, adjusted_interest, adjusted_total,
   refund_pending, refund_amount, refund_received_date,
   shortfall_pending, shortfall_amount, shortfall_cleared_date,
   reason, notes, je_id, status, created_at)
values
  -- งวด 2 — ตัดเกิน (Refund Pending)
  ('d9d9ba00-0000-0000-0000-00000000c2f2',
   (select id from facility_types where code='PN' limit 1),
   coalesce((select id from promissory_notes where pn_number='PN00051' limit 1),
            (select id from promissory_notes where name='PN00051' limit 1),
            (select id from promissory_notes where pn_number ilike '%00051%' order by created_at desc limit 1)),
   2, 'd9d9bc00-0000-0000-0000-00000000c202',
   0, 424.66, 424.66,
   0, 424.66, 424.66,
   true, 25.34, null,
   false, 0, null,
   'bank_overcut',
   'seed · ธนาคารตัดเกิน 25.34 (450.00 − 424.66) · รอรับเงินคืน → กด "ได้รับแล้ว" เพื่อเคลียร์',
   null, 'Posted', now()),
  -- งวด 3 — ตัดขาด (Shortfall Pending)
  ('d9d9ba00-0000-0000-0000-00000000c3f3',
   (select id from facility_types where code='PN' limit 1),
   coalesce((select id from promissory_notes where pn_number='PN00051' limit 1),
            (select id from promissory_notes where name='PN00051' limit 1),
            (select id from promissory_notes where pn_number ilike '%00051%' order by created_at desc limit 1)),
   3, 'd9d9bc00-0000-0000-0000-00000000c203',
   100000, 369.86, 100369.86,
   100000, 369.86, 100369.86,
   false, 0, null,
   true, 369.86, null,
   'bank_shortcut',
   'seed · ธนาคารตัดขาด 369.86 (100,369.86 − 100,000.00) · ต้องทำจ่ายเพิ่ม → กด "ทำจ่าย/เคลียร์แล้ว" เพื่อปิดสถานะ',
   null, 'Posted', now());

-- ④ ตรวจผล
select fa.period, fa.original_total,
       fa.refund_pending, fa.refund_amount,
       fa.shortfall_pending, fa.shortfall_amount,
       fa.reason, fa.status,
       (select pn_number from promissory_notes p where p.id = fa.facility_id) as pn
  from facility_adjustments fa
 where fa.facility_id = coalesce(
         (select id from promissory_notes where pn_number='PN00051' limit 1),
         (select id from promissory_notes where name='PN00051' limit 1),
         (select id from promissory_notes where pn_number ilike '%00051%' order by created_at desc limit 1))
   and fa.period in (2,3)
 order by fa.period;
