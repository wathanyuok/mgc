-- ============================================================
-- Seed: LOAN Reconcile — ตัดเกิน + ตัดขาด ในใบเดียว (SELF-CONTAINED)
--   สร้าง MA → CA → Loan (LN-DEMO-RECON) ครบ แล้วผูก Bank Statement + Adjustments
--
-- Loan: เงินต้น 1,000,000 · 2% · TERM 12 · Fix Installment · เริ่มผ่อน 30/09/2026
--   INSTALLMENT (ค่างวด) = 84,238.87 ทุกงวด (เงินต้น+ดอก)
--   งวด 1 : due 31/10/2026 · ค่างวด 84,238.87 → ธนาคารตัด 84,238.87  (ตรง → Bank Confirmed)
--   งวด 2 : due 30/11/2026 · ค่างวด 84,238.87 → ธนาคารตัด 84,500.00  (เกิน 261.13 → ตัดเกิน / Refund Pending)
--   งวด 3 : due 31/12/2026 · ค่างวด 84,238.87 → ธนาคารตัด 84,000.00  (ขาด 238.87 → ตัดขาด / Shortfall Pending)
--
-- ⚠ ต้องรัน migration 0135_facility_shortfall ก่อน (คอลัมน์ shortfall_*)
-- รันซ้ำได้
-- ============================================================

-- ── ลบของเดิม ──
delete from facility_adjustments where facility_id = 'd9d94700-0000-0000-0000-000000000047';
delete from bank_statement_lines
 where facility_type_id = (select id from facility_types where code='LOAN' limit 1)
   and facility_id = 'd9d94700-0000-0000-0000-000000000047'
   and source_period in (1,2,3);
delete from bank_statement_lines where statement_id = 'd9d94700-0000-0000-0000-0000000000b7';
delete from bank_statements      where id           = 'd9d94700-0000-0000-0000-0000000000b7';
delete from loan_schedules where loan_id = 'd9d94700-0000-0000-0000-000000000047';
delete from loans where loan_no = 'LN-DEMO-RECON' or id = 'd9d94700-0000-0000-0000-000000000047';

-- ① MA
insert into master_agreements
  (id, ma_name, finance_institution, subsidiary, status, start_date, end_date, credit_line, utilization,
   guarantee_remark, inactive, remark, created_by, updated_by, created_at, updated_at)
values
  ('d9d94700-0000-0000-0000-0000000000a7','MA-DEMO-LNRECON','BBL','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 1000000,
   'ค้ำประกันเต็มวงเงิน', false, 'seed · MA ต้นสาย Loan Reconcile',
   (select id from app_users order by created_at limit 1),
   (select id from app_users order by created_at limit 1), now(), now())
on conflict (id) do update set status=excluded.status, updated_at=now();

delete from ma_subsidiaries where ma_id = 'd9d94700-0000-0000-0000-0000000000a7';
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('d9d94700-0000-0000-0000-0000000000a7','MGC',50000000,1000000,0);

-- ② CA (ประเภท Loan)
insert into credit_agreements
  (id, ca_name, contract_number, ma_id, subsidiary, facility_type_id,
   credit_line, utilization, currency, credit_type, finance_institution,
   curtailment_option, rollover_max_times, rollover_max_days,
   loan_purpose, reference_contract, remark, guarantee_remark,
   rate_cards, acct_cards, start_date, end_date, status,
   created_by, updated_by, created_at, updated_at)
values
  ('d9d94700-0000-0000-0000-0000000000c7','CA เดโม — วงเงินเงินกู้ (Reconcile)','CA-DEMO-LNRECON',
   'd9d94700-0000-0000-0000-0000000000a7','MGC',
   (select id from facility_types where code='LOAN' limit 1),
   20000000, 1000000, 'THB','Term','BBL', false, 0, 0,
   'วงเงินเงินกู้ระยะยาว — Reconcile demo','REF-CA-LNRECON','seed · CA Loan Reconcile','ค้ำโดย MGC',
   '[{"id":"rc-1","type":"Fixed","rate":2,"condition":0,"overlimit":0,"start_date":"2026-09-01"}]'::jsonb,
   '[{"id":"ac-1","type":"CASH / BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"},
     {"id":"ac-2","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512110 ดอกเบี้ยจ่าย-Short term loan from financial"},
     {"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"}]'::jsonb,
   date '2026-01-01', date '2027-12-31','Approved',
   (select id from app_users order by created_at limit 1),
   (select id from app_users order by created_at limit 1), now(), now())
on conflict (id) do update set status=excluded.status, updated_at=now();

-- ③ Loan (Active) — 1,000,000 · 2% · TERM 12 · Fix Installment → ค่างวด 84,238.87
insert into loans
  (id, loan_no, name, ca_id, finance_institution, po_ref,
   principal, amount, amount_foreign, conversion_date, conversion_rate, currency,
   annual_rate, term_months, start_date, end_date, transaction_date,
   installment_start_date, installment_end_date, pay_eom, payment_timing, payment_type,
   grace_months, installment, residual_value, include_rv_in_installment,
   step_period, step_residual, balloon_option, effective_rate, irr_month,
   allow_prepayment, prepayment_fee_base, rollover_parent_id, payment_freq,
   status, closed_at, closed_reason, remark,
   rate_cards, acct_cards, bank_ref, created_at, updated_at)
values
  ('d9d94700-0000-0000-0000-000000000047','LN-DEMO-RECON','เงินกู้เดโม — Reconcile ตัดเกิน/ตัดขาด',
   'd9d94700-0000-0000-0000-0000000000c7','BBL','PO-LNRECON',
   1000000, 1000000, null, null, null, 'THB',
   2, 12, date '2026-09-01', date '2027-09-29', date '2026-09-01',
   date '2026-09-30', date '2027-09-29', true, 'arrears', 'Fix Installment / Fix Installment & Step payment',
   0, null, 0, true, null, null, null, 2, null,
   'Yes — Full + Partial','Outstanding Principal (หนี้คงเหลือ)', null, 'Monthly',
   'Active', null, null, 'seed · ค่างวด 84,238.87 · งวด2 ตัดเกิน · งวด3 ตัดขาด',
   '[{"id":"rc-1","type":"Fixed","rate":2,"condition":0,"overlimit":0,"start_date":"2026-09-01"}]'::jsonb,
   '[{"id":"ac-1","type":"CASH / BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"},
     {"id":"ac-2","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512110 ดอกเบี้ยจ่าย-Short term loan from financial"},
     {"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"}]'::jsonb,
   'BANKREF-LNRECON', now(), now());

-- ③.1 Loan Schedule (12 งวด) — ตาราง Reconcile อ่านจาก loan_schedules (stored)
--     ค่างวด 84,238.87 ทุกงวด (งวดท้ายปิดเศษ 84,236.61)
insert into loan_schedules
  (loan_id, period, due_date, begin_balance, payment, interest, principal, end_balance, paid, paid_date)
values
  ('d9d94700-0000-0000-0000-000000000047', 1, date '2026-10-31', 1000000, 84238.87, 1698.63, 82540.24, 917459.76, false, null),
  ('d9d94700-0000-0000-0000-000000000047', 2, date '2026-11-30', 917459.76, 84238.87, 1508.15, 82730.71, 834729.05, false, null),
  ('d9d94700-0000-0000-0000-000000000047', 3, date '2026-12-31', 834729.05, 84238.87, 1417.9, 82820.97, 751908.08, false, null),
  ('d9d94700-0000-0000-0000-000000000047', 4, date '2027-01-31', 751908.08, 84238.87, 1277.21, 82961.65, 668946.42, false, null),
  ('d9d94700-0000-0000-0000-000000000047', 5, date '2027-02-28', 668946.42, 84238.87, 1026.33, 83212.54, 585733.89, false, null),
  ('d9d94700-0000-0000-0000-000000000047', 6, date '2027-03-31', 585733.89, 84238.87, 994.95, 83243.92, 502489.96, false, null),
  ('d9d94700-0000-0000-0000-000000000047', 7, date '2027-04-30', 502489.96, 84238.87, 826.01, 83412.86, 419077.11, false, null),
  ('d9d94700-0000-0000-0000-000000000047', 8, date '2027-05-31', 419077.11, 84238.87, 711.86, 83527.01, 335550.1, false, null),
  ('d9d94700-0000-0000-0000-000000000047', 9, date '2027-06-30', 335550.1, 84238.87, 551.59, 83687.28, 251862.82, false, null),
  ('d9d94700-0000-0000-0000-000000000047', 10, date '2027-07-31', 251862.82, 84238.87, 427.82, 83811.05, 168051.77, false, null),
  ('d9d94700-0000-0000-0000-000000000047', 11, date '2027-08-31', 168051.77, 84238.87, 285.46, 83953.41, 84098.36, false, null),
  ('d9d94700-0000-0000-0000-000000000047', 12, date '2027-09-30', 84098.36, 84236.61, 138.24, 84098.36, 0, false, null);

-- ④ Bank Statement (หัว)
insert into bank_statements
  (id, finance_institution, account_no, statement_name, statement_period, source, inactive, remark, created_at, updated_at)
values
  ('d9d94700-0000-0000-0000-0000000000b7','BBL','181-3-11063-0',
   'LN-DEMO-RECON — Overcut + Shortcut','2026-Q4','Manual', false,
   'seed · demo ตัดเกิน(งวด2) + ตัดขาด(งวด3) ของ LN-DEMO-RECON', now(), now());

-- ⑤ Bank Statement Lines · ผูก Loan · source_period (debit = เงินออก)
insert into bank_statement_lines
  (id, statement_id, tx_date, tx_time, txn_code, description, debit, credit, balance,
   source, remark, sort_order, facility_type_id, facility_id, source_period)
values
  ('d9d94700-0000-0000-0000-00000000b701','d9d94700-0000-0000-0000-0000000000b7',
   date '2026-10-31','10:15','TRANSFER','ชำระค่างวด LN-DEMO-RECON งวด 1', 84238.87, 0, -84238.87,
   'Manual','seed · ตรงค่างวด (84,238.87)', 0,
   (select id from facility_types where code='LOAN' limit 1),'d9d94700-0000-0000-0000-000000000047',1),
  ('d9d94700-0000-0000-0000-00000000b702','d9d94700-0000-0000-0000-0000000000b7',
   date '2026-11-30','10:20','TRANSFER','ชำระค่างวด LN-DEMO-RECON งวด 2 (ตัดเกิน)', 84500.00, 0, -168738.87,
   'Manual','seed · ควร 84,238.87 ตัดจริง 84,500.00 → เกิน 261.13', 1,
   (select id from facility_types where code='LOAN' limit 1),'d9d94700-0000-0000-0000-000000000047',2),
  ('d9d94700-0000-0000-0000-00000000b703','d9d94700-0000-0000-0000-0000000000b7',
   date '2026-12-31','10:25','TRANSFER','ชำระค่างวด LN-DEMO-RECON งวด 3 (ตัดขาด)', 84000.00, 0, -252738.87,
   'Manual','seed · ควร 84,238.87 ตัดจริง 84,000.00 → ขาด 238.87', 2,
   (select id from facility_types where code='LOAN' limit 1),'d9d94700-0000-0000-0000-000000000047',3);

-- ⑥ facility_adjustments — งวด 2 (ตัดเกิน) + งวด 3 (ตัดขาด)
insert into facility_adjustments
  (id, facility_type_id, facility_id, period, bank_statement_line_id,
   original_principal, original_interest, original_total,
   adjusted_principal, adjusted_interest, adjusted_total,
   refund_pending, refund_amount, refund_received_date,
   shortfall_pending, shortfall_amount, shortfall_cleared_date,
   reason, notes, je_id, status, created_at)
values
  ('d9d94a00-0000-0000-0000-00000000b7f2',
   (select id from facility_types where code='LOAN' limit 1),'d9d94700-0000-0000-0000-000000000047',
   2, 'd9d94700-0000-0000-0000-00000000b702',
   82730.72, 1508.15, 84238.87,
   82730.72, 1508.15, 84238.87,
   true, 261.13, null,
   false, 0, null,
   'bank_overcut',
   'seed · ธนาคารตัดเกิน 261.13 (84,500.00 − 84,238.87) · รอรับเงินคืน',
   null, 'Posted', now()),
  ('d9d94a00-0000-0000-0000-00000000b7f3',
   (select id from facility_types where code='LOAN' limit 1),'d9d94700-0000-0000-0000-000000000047',
   3, 'd9d94700-0000-0000-0000-00000000b703',
   82820.97, 1417.90, 84238.87,
   82820.97, 1417.90, 84238.87,
   false, 0, null,
   true, 238.87, null,
   'bank_shortcut',
   'seed · ธนาคารตัดขาด 238.87 (84,238.87 − 84,000.00) · ต้องทำจ่ายเพิ่ม → กด "ทำจ่าย/เคลียร์แล้ว"',
   null, 'Posted', now());

-- ⑦ ตรวจผล
select fa.period, fa.original_total,
       fa.refund_pending, fa.refund_amount,
       fa.shortfall_pending, fa.shortfall_amount, fa.reason, fa.status,
       (select loan_no from loans l where l.id = fa.facility_id) as loan
  from facility_adjustments fa
 where fa.facility_id = 'd9d94700-0000-0000-0000-000000000047'
 order by fa.period;
