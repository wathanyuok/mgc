-- =====================================================================
-- Seed: ทดสอบ Bank Statement auto-link กับ sub-LC (lot)
--   auto-link จับคู่ด้วย BANK REFERENCE (MCL) → ต้องมี bank_ref ในแต่ละ sub-LC ถึงจะแมตช์
--
--   LCBS-001      (แม่)  bank_ref = MCL1000001
--   LCBS-001-S1   (lot)  bank_ref = MCL1000002
--   LCBS-001-S2   (lot)  bank_ref = MCL1000003
--   Bank Statement KBANK 3 บรรทัด: MCL1000001 / MCL1000002 / MCL1000003 (ยังไม่ผูก)
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   เปิด Bank Statement "Kbank Nov 2026 (seed sub-LC)" → กด "หา link อัตโนมัติ"
--   ✅ ทั้ง 3 บรรทัดต้องผูกเข้า LC: MCL1000001→LCBS-001 · MCL1000002→LCBS-001-S1 · MCL1000003→LCBS-001-S2
--   (เทียบกับของจริงที่ sub-LC ไม่มี bank_ref → บรรทัด lot จะไม่มา · seed นี้ใส่ bank_ref ให้แล้ว)
--
-- idempotent รันซ้ำได้
-- =====================================================================

delete from bank_statement_lines where statement_id = 'bbbb0ca0-0000-0000-0000-0000000000a1';
delete from bank_statements      where id          = 'bbbb0ca0-0000-0000-0000-0000000000a1';
delete from letters_of_credit    where lc_no in ('LCBS-001','LCBS-001-S1','LCBS-001-S2');

-- ── ① LC แม่ + 2 sub-LC (ใส่ bank_ref ครบ) ───────────────────────────
insert into letters_of_credit
  (id, lc_no, name, parent_lc_id, ca_id, finance_institution, lc_type,
   beneficiary, applicant, currency,
   amount_foreign, conversion_rate, conversion_date, amount,
   issue_date, transaction_date, expiry_date, term_days,
   estimated_arrival_date, actual_arrival_date, deal_of_lending_days,
   fee_mode, fee_rate, engagement_fee, fee_amount,
   shared_limit_with_tr, reference_contract, reference_fxf_id,
   status, rate_cards, acct_cards, bank_ref, remark, created_by, updated_by)
values
  -- LC แม่
  ('bbbb0ca0-0000-0000-0000-0000000000f0',
   'LCBS-001','LCBS-001', null, null, 'KBANK', 'L/C (Documentary Credit)',
   'Ming1','MGC Asia','THB',
   1000000, 1, current_date, 1000000,
   current_date, current_date, current_date + 90, 90,
   null, current_date, 60,
   'full_term', 1.50, 0, 0,
   false, null, null,
   'Active', '[]'::jsonb, '[]'::jsonb, 'MCL1000001',
   'seed · LC แม่ · bank_ref MCL1000001', 'Seed', 'Seed'),
  -- sub-LC #1
  ('bbbb0ca0-0000-0000-0000-0000000000f1',
   'LCBS-001-S1','LCBS-001-S1', 'bbbb0ca0-0000-0000-0000-0000000000f0', null, 'KBANK', 'L/C (Documentary Credit)',
   'Ming1','MGC Asia','THB',
   500000, 1, current_date, 500000,
   current_date, current_date, current_date + 60, 60,
   null, current_date, 60,
   'full_term', 1.50, 0, 0,
   false, null, null,
   'Draft', '[]'::jsonb, '[]'::jsonb, 'MCL1000002',
   'seed · lot 1 · bank_ref MCL1000002', 'Seed', 'Seed'),
  -- sub-LC #2
  ('bbbb0ca0-0000-0000-0000-0000000000f2',
   'LCBS-001-S2','LCBS-001-S2', 'bbbb0ca0-0000-0000-0000-0000000000f0', null, 'KBANK', 'L/C (Documentary Credit)',
   'Ming1','MGC Asia','THB',
   200000, 1, current_date, 200000,
   current_date, current_date, current_date + 60, 60,
   null, current_date, 60,
   'full_term', 1.50, 0, 0,
   false, null, null,
   'Draft', '[]'::jsonb, '[]'::jsonb, 'MCL1000003',
   'seed · lot 2 · bank_ref MCL1000003', 'Seed', 'Seed');

-- ── ② Bank Statement KBANK + 3 บรรทัด (ยังไม่ผูก facility) ───────────
insert into bank_statements
  (id, finance_institution, account_no, statement_name, statement_period, source, inactive, opening_balance, remark)
values
  ('bbbb0ca0-0000-0000-0000-0000000000a1','KBANK','112233445566','Kbank Nov 2026 (seed sub-LC)','2026-11','Manual',false,0,
   'seed · ทดสอบ auto-link sub-LC ด้วย bank_ref MCL');

insert into bank_statement_lines
  (id, statement_id, tx_date, tx_time, txn_code, description, debit, credit, balance, source, remark, sort_order)
values
  ('bbbb0ca0-0000-0000-0000-0000000000e1','bbbb0ca0-0000-0000-0000-0000000000a1', date '2026-11-01','09:00','X1','MCL1000001', 0, 300000, 300000,'Manual','', 0),
  ('bbbb0ca0-0000-0000-0000-0000000000e2','bbbb0ca0-0000-0000-0000-0000000000a1', date '2026-11-02','09:00','X2','MCL1000002', 0, 500000, 800000,'Manual','', 1),
  ('bbbb0ca0-0000-0000-0000-0000000000e3','bbbb0ca0-0000-0000-0000-0000000000a1', date '2026-11-02','10:00','X3','MCL1000003', 0, 200000, 1000000,'Manual','', 2);

-- ── ตรวจผล ───────────────────────────────────────────────────────────
select lc_no, status, bank_ref,
       case when parent_lc_id is null then 'แม่' else 'lot' end as kind
from letters_of_credit where lc_no like 'LCBS-001%'
order by lc_no;
-- คาดหวัง: LCBS-001(แม่·MCL1000001) · LCBS-001-S1(lot·MCL1000002) · LCBS-001-S2(lot·MCL1000003)
