-- =====================================================================
-- Seed: BS-44 — ผูกสัญญา+งวดซ้ำข้ามใบ (FR-MST-BS-009 · UC-LEASE-008 AC-7)
--   MA-DEMO-BS44 → CA-DEMO-BS44 → PN-DEMO-BS44 (= "สัญญา X")
--   + ใบแจ้งยอด A (BS-DEMO-BS44-A) ที่ "ผูก X งวด 3" ไว้แล้ว
--
-- เคสทดสอบ: เปิดใบแจ้งยอด B (ใบใหม่) → ผูกบรรทัดกับ X งวด 3 เหมือนกัน → Save
-- Expected: บันทึกไม่ได้ · ขึ้น "งวดนี้ link Bank Line อื่นไปแล้ว — กรุณาลบ link เดิมก่อน ..."
--
-- ── วิธีทดสอบ (เทสบน DEV ได้เลย) ──
--   1. เมนู Bank Statement → "สร้างใหม่"  (= ใบ B)
--   2. ⚠ ใส่เลขบัญชี "หรือ" งวด ให้ต่างจากใบ A (อย่าใช้ 9999999999 + งวด 2026-05 พร้อมกัน
--      ไม่งั้นจะติด error "ใบซ้ำ" ก่อน ไม่ถึงด่านตรวจ facility+งวดซ้ำ)
--      แล้ว + Add Manual 1 บรรทัด (ใส่ยอดอะไรก็ได้)
--   3. ช่อง LINKED FACILITY → เลือก "PN-DEMO-BS44" (= สัญญา X)
--   4. ช่อง REPAYMENT/งวด → งวด 3  (source_period = 3)
--   5. กด Save
--   ✅ ต้องขึ้น error: "งวดนี้ link Bank Line อื่นไปแล้ว — กรุณาลบ link เดิมก่อน หรือเลือกงวดอื่น
--        (facility: P/N, period: 3)"  และบันทึกไม่ได้
--   หมายเหตุ: งวดต้องระบุชัด (ไม่เว้นว่าง) ระบบถึงจะตรวจซ้ำ
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- ── ลบของเดิม (ตาม id seed) ──
delete from bank_statement_lines where statement_id = 'c7c70000-0000-0000-0000-00000b544501';
delete from bank_statements      where id          = 'c7c70000-0000-0000-0000-00000b544501';
delete from promissory_notes     where pn_number = 'PN-DEMO-BS44' or id = 'c7c70000-0000-0000-0000-00000b544f01';
delete from credit_agreements    where contract_number = 'CA-DEMO-BS44' or id = 'c7c70000-0000-0000-0000-00000b544c01';
delete from ma_subsidiaries      where ma_id = 'c7c70000-0000-0000-0000-00000b544a01';
delete from master_agreements    where ma_name = 'MA-DEMO-BS44' or id = 'c7c70000-0000-0000-0000-00000b544a01';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('c7c70000-0000-0000-0000-00000b544a01','BBL','MA-DEMO-BS44','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('c7c70000-0000-0000-0000-00000b544a01','MGC',50000000,0,0);

-- ② CA (วง P/N)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('c7c70000-0000-0000-0000-00000b544c01','c7c70000-0000-0000-0000-00000b544a01',
   'CA-DEMO-BS44 (วง P/N)', 'CA-DEMO-BS44', 'MGC',
   (select id from facility_types where code='PN' limit 1),
   50000000, 'THB', 'Revolving', 'BBL', date '2026-01-01', date '2027-12-31', 'Approved',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"}]'::jsonb);

-- ③ P/N = "สัญญา X" (ต้องขึ้นใน LINKED FACILITY picker)
insert into promissory_notes
  (id, name, pn_number, ca_id, facility_type_id, finance_institution,
   transaction_date, maturity_date, term_days, amount, currency, effective_rate,
   status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('c7c70000-0000-0000-0000-00000b544f01','PN-DEMO-BS44','PN-DEMO-BS44',
   'c7c70000-0000-0000-0000-00000b544c01',
   (select id from facility_types where code='PN' limit 1), 'BBL',
   current_date - 30, current_date + 60, 90, 3000000, 'THB', 8,
   'Active', 'seed BS-44 · สัญญา X (ผูกใบ A งวด 3 ไว้แล้ว)',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"}]'::jsonb,
   now(), now());

-- ④ ใบแจ้งยอด A — มีอยู่แล้วและผูก X งวด 3
insert into bank_statements
  (id, finance_institution, account_no, statement_name, statement_period, source, inactive, opening_balance, remark)
values
  ('c7c70000-0000-0000-0000-00000b544501','BBL','9999999999','BS A (seed BS-44)','2026-05','Manual',false,0,
   'seed BS-44 · ใบ A ผูก PN-DEMO-BS44 งวด 3');

-- ⑤ บรรทัดของใบ A ที่ผูก X งวด 3 (source_period = 3)
insert into bank_statement_lines
  (id, statement_id, tx_date, tx_time, txn_code, description, debit, credit, balance,
   source, remark, sort_order, facility_type_id, facility_id, source_period)
values
  ('c7c70000-0000-0000-0000-00000b544e01','c7c70000-0000-0000-0000-00000b544501',
   current_date - 5, '10:00', 'TR', 'ชำระงวด 3 — PN-DEMO-BS44', 0, 250000, 250000,
   'Manual', 'seed · ผูก X งวด 3', 0,
   (select id from facility_types where code='PN' limit 1),
   'c7c70000-0000-0000-0000-00000b544f01', 3);

-- ⑥ ตรวจผล
select bsl.source_period, ft.code as facility, p.pn_number, bs.statement_name
from bank_statement_lines bsl
join bank_statements bs on bs.id = bsl.statement_id
left join facility_types ft on ft.id = bsl.facility_type_id
left join promissory_notes p on p.id = bsl.facility_id
where bsl.id = 'c7c70000-0000-0000-0000-00000b544e01';
-- คาดหวัง: 3 · PN · PN-DEMO-BS44 · BS A (seed BS-44)
-- → ไปสร้างใบ B ผูก PN-DEMO-BS44 งวด 3 แล้ว Save = โดนบล็อก "งวดนี้ link Bank Line อื่นไปแล้ว"
