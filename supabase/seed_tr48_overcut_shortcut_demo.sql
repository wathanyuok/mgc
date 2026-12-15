-- ============================================================
-- Seed: TR-DEMO-48 (ตัวที่เปิดใช้งานจริง) — Reconcile ตัดเกิน + ตัดขาด
--   ผูก bank statement + adjustments เข้ากับ TR ที่มีอยู่แล้ว (lookup จาก tr_no)
--   อิงยอดจากตาราง Schedule Calculate / Reconcile ของ TR-DEMO-48 (เรท 5%→8%):
--     งวด 2 : TOTAL DUE 5,095.89       → แบงก์ตัด 5,200.00    (เกิน 104.11 → ตัดเกิน / Refund)
--     งวด 6 : TOTAL DUE 1,200,263.01   → แบงก์ตัด 1,200,000.00 (ขาด 263.01 → ตัดขาด / Shortfall)
--             (งวดสุดท้าย = เงินต้น 1,200,000 + ดอก 263.01 · แบงก์คืนต้นแต่ลืมตัดดอก)
--
-- ⚠ ต้องรัน migration 0135_facility_shortfall ก่อน · ต้องมี TR-DEMO-48 อยู่แล้ว
-- รันซ้ำได้
-- ============================================================

-- ⓪ DIAGNOSTIC — หา TR ตัวจริง (ยืนยัน tr_no/id)
select id, tr_no, name, amount, status from trust_receipts
 where tr_no ilike '%48%' or name ilike '%48%'
 order by created_at desc;

-- helper: facility_id ของ TR-DEMO-48
--   (coalesce เผื่อ tr_no ไม่ตรงเป๊ะ)

-- ── ลบของเดิม ──
delete from facility_adjustments
 where facility_id = coalesce(
         (select id from trust_receipts where tr_no='TR-DEMO-48-SCHED' limit 1),
         (select id from trust_receipts where tr_no ilike '%48%' order by created_at desc limit 1))
   and period in (2,6) and reason in ('bank_overcut','bank_shortcut');
delete from bank_statement_lines where statement_id = 'b8b84800-0000-0000-0000-0000000000b1';
delete from bank_statements      where id           = 'b8b84800-0000-0000-0000-0000000000b1';

-- ① Bank Statement (หัว)
insert into bank_statements
  (id, finance_institution, account_no, statement_name, statement_period, source, inactive, remark, created_at, updated_at)
values
  ('b8b84800-0000-0000-0000-0000000000b1','BBL','181-3-11063-0',
   'TR-DEMO-48 — Overcut + Shortcut','2026-Q4','Manual', false,
   'seed · demo ตัดเกิน(งวด2) + ตัดขาด(งวด6) ของ TR-DEMO-48', now(), now());

-- ② Bank Statement Lines · ผูก TR-DEMO-48 · source_period
insert into bank_statement_lines
  (id, statement_id, tx_date, tx_time, txn_code, description, debit, credit, balance,
   source, remark, sort_order, facility_type_id, facility_id, source_period)
values
  ('b8b84800-0000-0000-0000-00000000b102','b8b84800-0000-0000-0000-0000000000b1',
   date '2026-08-31','10:20','TRANSFER','จ่ายดอกเบี้ย TR-48 งวด 2 (ตัดเกิน)', 5200.00, 0, -5200.00,
   'Manual','seed · ควร 5,095.89 ตัดจริง 5,200.00 → เกิน 104.11', 0,
   (select id from facility_types where code='TR' limit 1),
   coalesce((select id from trust_receipts where tr_no='TR-DEMO-48-SCHED' limit 1),
            (select id from trust_receipts where tr_no ilike '%48%' order by created_at desc limit 1)), 2),
  ('b8b84800-0000-0000-0000-00000000b106','b8b84800-0000-0000-0000-0000000000b1',
   date '2026-12-01','10:25','TRANSFER','คืนเงินต้น+ดอก TR-48 งวด 6 (ตัดขาด)', 1200000.00, 0, -1205200.00,
   'Manual','seed · ควร 1,200,263.01 ตัดจริง 1,200,000.00 → ขาด 263.01 (ลืมตัดดอก)', 1,
   (select id from facility_types where code='TR' limit 1),
   coalesce((select id from trust_receipts where tr_no='TR-DEMO-48-SCHED' limit 1),
            (select id from trust_receipts where tr_no ilike '%48%' order by created_at desc limit 1)), 6);

-- ③ facility_adjustments — งวด 2 (ตัดเกิน) + งวด 6 (ตัดขาด)
insert into facility_adjustments
  (id, facility_type_id, facility_id, period, bank_statement_line_id,
   original_principal, original_interest, original_total,
   adjusted_principal, adjusted_interest, adjusted_total,
   refund_pending, refund_amount, refund_received_date,
   shortfall_pending, shortfall_amount, shortfall_cleared_date,
   reason, notes, je_id, status, created_at)
values
  ('b8b84a00-0000-0000-0000-00000000b1f2',
   (select id from facility_types where code='TR' limit 1),
   coalesce((select id from trust_receipts where tr_no='TR-DEMO-48-SCHED' limit 1),
            (select id from trust_receipts where tr_no ilike '%48%' order by created_at desc limit 1)),
   2, 'b8b84800-0000-0000-0000-00000000b102',
   0, 5095.89, 5095.89,
   0, 5095.89, 5095.89,
   true, 104.11, null,
   false, 0, null,
   'bank_overcut',
   'seed · ธนาคารตัดเกิน 104.11 (5,200.00 − 5,095.89) · รอรับเงินคืน',
   null, 'Posted', now()),
  ('b8b84a00-0000-0000-0000-00000000b1f6',
   (select id from facility_types where code='TR' limit 1),
   coalesce((select id from trust_receipts where tr_no='TR-DEMO-48-SCHED' limit 1),
            (select id from trust_receipts where tr_no ilike '%48%' order by created_at desc limit 1)),
   6, 'b8b84800-0000-0000-0000-00000000b106',
   1200000, 263.01, 1200263.01,
   1200000, 263.01, 1200263.01,
   false, 0, null,
   true, 263.01, null,
   'bank_shortcut',
   'seed · ธนาคารตัดขาด 263.01 (1,200,263.01 − 1,200,000.00) · ลืมตัดดอก → ต้องทำจ่ายเพิ่ม',
   null, 'Posted', now());

-- ④ ตรวจผล
select fa.period, fa.original_total,
       fa.refund_pending, fa.refund_amount,
       fa.shortfall_pending, fa.shortfall_amount, fa.reason,
       (select tr_no from trust_receipts t where t.id = fa.facility_id) as tr
  from facility_adjustments fa
 where fa.facility_id = coalesce(
         (select id from trust_receipts where tr_no='TR-DEMO-48-SCHED' limit 1),
         (select id from trust_receipts where tr_no ilike '%48%' order by created_at desc limit 1))
   and fa.period in (2,6)
 order by fa.period;
