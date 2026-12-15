-- =====================================================================
-- Seed: BS-44 (v2) · ผูกสัญญา+งวดซ้ำข้ามใบ (FR-MST-BS-009)
--
--   MA-BS44 → CA-BS44 → PN-BS44 (= "สัญญา X")
--   + ใบแจ้งยอด A (บัญชี 8888888888 · งวด 2026-06) ที่ผูกบรรทัดกับ PN-BS44 "งวด 3" ไว้แล้ว
--
-- ── วิธีทดสอบ ─────────────────────────────────────────────────────
--   1. เมนู Bank Statement → สร้างใหม่ (= ใบ B)
--   2. ⚠ ใส่เลขบัญชี "หรือ" งวด ให้ต่างจากใบ A
--        (อย่าใช้ 8888888888 + งวด 2026-06 พร้อมกัน ไม่งั้นจะติด error "ใบซ้ำ" ก่อน)
--   3. + Add Manual 1 บรรทัด (ยอดอะไรก็ได้)
--   4. LINKED FACILITY → เลือก PN-BS44 · งวด → 3
--   5. กด Save
--   ✅ ต้องขึ้น error และบันทึกไม่ได้:
--      "งวดนี้ link Bank Line อื่นไปแล้ว — กรุณาลบ link เดิมก่อน หรือเลือกงวดอื่น (facility: P/N, period: 3)"
--   หมายเหตุ: งวดต้องระบุชัด (ไม่เว้นว่าง) ระบบถึงจะตรวจซ้ำ
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- cleanup
delete from bank_statement_lines where statement_id = 'bbbb0044-0000-0000-0000-0000000a4401';
delete from bank_statements      where id          = 'bbbb0044-0000-0000-0000-0000000a4401';
delete from promissory_notes     where pn_number = 'PN-BS44' or id = 'bbbb0044-0000-0000-0000-0000000f4401';
delete from credit_agreements    where contract_number = 'CA-BS44' or id = 'bbbb0044-0000-0000-0000-0000000c4401';
delete from ma_subsidiaries      where ma_id = 'bbbb0044-0000-0000-0000-0000000a4400';
delete from master_agreements    where ma_name = 'MA-BS44' or id = 'bbbb0044-0000-0000-0000-0000000a4400';

-- ① MA + allocation
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('bbbb0044-0000-0000-0000-0000000a4400','BBL','MA-BS44','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('bbbb0044-0000-0000-0000-0000000a4400','MGC',50000000,0,0);

-- ② CA (วง P/N)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('bbbb0044-0000-0000-0000-0000000c4401','bbbb0044-0000-0000-0000-0000000a4400',
   'CA-BS44 (วง P/N)', 'CA-BS44', 'MGC',
   (select id from facility_types where code='PN' limit 1),
   50000000, 'THB', 'Revolving', 'BBL', date '2026-01-01', date '2027-12-31', 'Approved',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"}]'::jsonb);

-- ③ P/N = "สัญญา X" (ขึ้นใน LINKED FACILITY picker)
insert into promissory_notes
  (id, name, pn_number, ca_id, facility_type_id, finance_institution,
   transaction_date, maturity_date, term_days, amount, currency, effective_rate,
   status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('bbbb0044-0000-0000-0000-0000000f4401','PN-BS44','PN-BS44',
   'bbbb0044-0000-0000-0000-0000000c4401',
   (select id from facility_types where code='PN' limit 1), 'BBL',
   current_date - 30, current_date + 60, 90, 3000000, 'THB', 8,
   'Active', 'seed BS-44 v2 · สัญญา X (ผูกใบ A งวด 3 ไว้แล้ว)',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"}]'::jsonb,
   now(), now());

-- ④ ใบแจ้งยอด A — มีอยู่แล้ว ผูก PN-BS44 งวด 3
insert into bank_statements
  (id, finance_institution, account_no, statement_name, statement_period, source, inactive, opening_balance, remark)
values
  ('bbbb0044-0000-0000-0000-0000000a4401','BBL','8888888888','BS A (seed BS-44 v2)','2026-06','Manual',false,0,
   'seed BS-44 v2 · ใบ A ผูก PN-BS44 งวด 3');

-- ⑤ บรรทัดของใบ A ที่ผูก PN-BS44 งวด 3 (source_period = 3)
insert into bank_statement_lines
  (id, statement_id, tx_date, tx_time, txn_code, description, debit, credit, balance,
   source, remark, sort_order, facility_type_id, facility_id, source_period)
values
  ('bbbb0044-0000-0000-0000-0000000e4401','bbbb0044-0000-0000-0000-0000000a4401',
   current_date - 5, '10:00', 'TR', 'ชำระงวด 3 — PN-BS44', 0, 250000, 250000,
   'Manual', 'seed · ผูก X งวด 3', 0,
   (select id from facility_types where code='PN' limit 1),
   'bbbb0044-0000-0000-0000-0000000f4401', 3);

-- ⑥ ตรวจผล — คาดหวัง: 3 · PN · PN-BS44 · BS A (seed BS-44 v2)
select bsl.source_period, ft.code as facility, p.pn_number, bs.statement_name, bs.account_no, bs.statement_period
from bank_statement_lines bsl
join bank_statements bs on bs.id = bsl.statement_id
left join facility_types ft on ft.id = bsl.facility_type_id
left join promissory_notes p on p.id = bsl.facility_id
where bsl.id = 'bbbb0044-0000-0000-0000-0000000e4401';
