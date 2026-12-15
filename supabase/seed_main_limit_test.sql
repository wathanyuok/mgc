-- =====================================================================
-- Seed: ทดสอบ "วงเงินหลัก (Main) — Σ ยอดใช้จริง (Utilization) ทุกบริษัท ≤ วงเงิน Main"
--   CR MA #2 (บล็อกตอน Save ถ้าเกิน) + #3 (คำเตือน)
--
--   กติกา: จัดสรรวงเงินย่อยรวมกันเกิน Main ได้ (วงเงินใช้ร่วม) แต่ "ยอดเบิกจริงรวมทุกบริษัท"
--          ใต้ MA เดียวกัน ต้องไม่เกินวงเงินหลัก · ตรวจตอนบันทึก/เบิกธุรกรรม
--
-- ── 2 เคส ────────────────────────────────────────────────────────────
--   [A] MA-MAIN-BLOCK  Main = 1,000,000 · เบิกไปแล้วรวม 900,000 (MAC 600k + MGC 300k)
--        → เปิดตั๋วใหม่ 200,000 = ยังอยู่ในวงเงินย่อยของตัวเอง แต่ทำให้ Σ รวม = 1,100,000 > Main → 🚫 บล็อก
--   [B] MA-MAIN-OK     Main = 5,000,000 · เบิกไปแล้ว 600,000
--        → เปิดตั๋วใหม่ 1,000,000 = Σ รวม 1,600,000 < Main → ✅ ผ่าน
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   [A-บล็อก] เมนู Promissory Note → สร้างใหม่
--             • Credit Agreement = CA-MAINBLK-MAC (วง P/N · MAC) หรือ CA-MAINBLK-MGC
--             • AMOUNT = 200,000 · กรอกวันที่/เทอมให้ครบ → กด Save
--             ✅ ต้องถูกบล็อก: "เกินวงเงินหลัก (Main) — วงเงินหลัก 1,000,000.00 · ยอดเบิกรวมทุกบริษัท 900,000.00 ·
--                คงเหลือ 100,000.00 · รายการนี้ 200,000.00 จะทำให้ยอดเบิกรวมเกินวงเงินหลัก (วงเงินใช้ร่วม ...)"
--             (ลอง 100,000 = Σ 1,000,000 พอดี → ผ่าน · 100,000.01 ขึ้นไป → บล็อก)
--   [B-ผ่าน]  เมนู Promissory Note → สร้างใหม่ · CA = CA-MAINOK-MAC · AMOUNT = 1,000,000 → Save
--             ✅ บันทึกผ่าน (Σ 1,600,000 < Main 5,000,000)
--
-- idempotent รันซ้ำได้
-- =====================================================================

-- ── ล้างของเดิม ──────────────────────────────────────────────────────
-- ลบ PN ทั้งหมดใต้ CA ทดสอบ (รวมตั๋ว junk ที่เผลอสร้างตอนเทส) เพื่อ reset utilization ให้สะอาด
delete from promissory_notes where ca_id in (
  'ab000000-0000-0000-0000-0000000000c1',
  'ab000000-0000-0000-0000-0000000000c2',
  'ab000000-0000-0000-0000-0000000000c3'
);
delete from promissory_notes where pn_number in ('PN-MAINBLK-MAC','PN-MAINBLK-MGC','PN-MAINOK-MAC');
delete from credit_agreements where contract_number in ('CA-MAINBLK-MAC','CA-MAINBLK-MGC','CA-MAINOK-MAC');
delete from ma_subsidiaries where ma_id in
  (select id from master_agreements where ma_name in ('MA-MAIN-BLOCK','MA-MAIN-OK'));
delete from master_agreements where ma_name in ('MA-MAIN-BLOCK','MA-MAIN-OK');

-- ── ① Master Agreements (วงเงินหลัก Main) ────────────────────────────
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  -- Main 1,000,000 — ใช้ทดสอบบล็อก
  ('ab000000-0000-0000-0000-0000000000a1','KBANK','MA-MAIN-BLOCK','MAC','Approved', date '2026-01-01', date '2028-12-31', 1000000, 0),
  -- Main 5,000,000 — ใช้ทดสอบผ่าน
  ('ab000000-0000-0000-0000-0000000000a2','KBANK','MA-MAIN-OK',   'MAC','Approved', date '2026-01-01', date '2028-12-31', 5000000, 0);

-- ตารางจัดสรรวงเงินย่อยรายบริษัท (รวมกันเกิน Main ได้ — วงเงินใช้ร่วม)
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order) values
  -- MA-MAIN-BLOCK: MAC + MGC คนละ 1,000,000 (Σ จัดสรร 2,000,000 > Main 1,000,000 · ตั้งใจ)
  ('ab000000-0000-0000-0000-0000000000a1','MAC',1000000,0,0),
  ('ab000000-0000-0000-0000-0000000000a1','MGC',1000000,0,1),
  -- MA-MAIN-OK: MAC 5,000,000
  ('ab000000-0000-0000-0000-0000000000a2','MAC',5000000,0,0);

-- ── ② Credit Agreements (วงเงินย่อย · facility P/N) ───────────────────
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  -- A · MAC (วงเงินย่อย 1,000,000)
  ('ab000000-0000-0000-0000-0000000000c1','ab000000-0000-0000-0000-0000000000a1',
   'CA-MAINBLK-MAC (วง P/N · MAC)','CA-MAINBLK-MAC','MAC',
   (select id from facility_types where code='PN' limit 1),
   1000000,'THB','Revolving','KBANK', date '2026-01-01', date '2028-12-31','Approved',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},
     {"id":"ac-3","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb),
  -- A · MGC (วงเงินย่อย 1,000,000)
  ('ab000000-0000-0000-0000-0000000000c2','ab000000-0000-0000-0000-0000000000a1',
   'CA-MAINBLK-MGC (วง P/N · MGC)','CA-MAINBLK-MGC','MGC',
   (select id from facility_types where code='PN' limit 1),
   1000000,'THB','Revolving','KBANK', date '2026-01-01', date '2028-12-31','Approved',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},
     {"id":"ac-3","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb),
  -- B · MAC (วงเงินย่อย 5,000,000)
  ('ab000000-0000-0000-0000-0000000000c3','ab000000-0000-0000-0000-0000000000a2',
   'CA-MAINOK-MAC (วง P/N · MAC)','CA-MAINOK-MAC','MAC',
   (select id from facility_types where code='PN' limit 1),
   5000000,'THB','Revolving','KBANK', date '2026-01-01', date '2028-12-31','Approved',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},
     {"id":"ac-3","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb);

-- ── ③ P/N ที่เบิกไปแล้ว (สร้าง Utilization จริง) · Active ────────────
insert into promissory_notes
  (id, name, pn_number, ca_id, facility_type_id, finance_institution,
   transaction_date, maturity_date, term_days, amount, currency, effective_rate,
   chassis_list, status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  -- A · MAC เบิก 600,000
  ('ab000000-0000-0000-0000-0000000000f1','PN-MAINBLK-MAC','PN-MAINBLK-MAC',
   'ab000000-0000-0000-0000-0000000000c1',
   (select id from facility_types where code='PN' limit 1),'KBANK',
   current_date - 10, current_date + 50, 60, 600000,'THB',8,
   '[]'::jsonb,'Active','seed · MAC เบิก 600,000 (Utilization)',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},{"id":"ac-3","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb,
   now(), now()),
  -- A · MGC เบิก 300,000
  ('ab000000-0000-0000-0000-0000000000f2','PN-MAINBLK-MGC','PN-MAINBLK-MGC',
   'ab000000-0000-0000-0000-0000000000c2',
   (select id from facility_types where code='PN' limit 1),'KBANK',
   current_date - 8, current_date + 52, 60, 300000,'THB',8,
   '[]'::jsonb,'Active','seed · MGC เบิก 300,000 (Utilization) · Σ รวม = 900,000',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},{"id":"ac-3","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb,
   now(), now()),
  -- B · MAC เบิก 600,000 (Main 5M เหลือเยอะ)
  ('ab000000-0000-0000-0000-0000000000f3','PN-MAINOK-MAC','PN-MAINOK-MAC',
   'ab000000-0000-0000-0000-0000000000c3',
   (select id from facility_types where code='PN' limit 1),'KBANK',
   current_date - 5, current_date + 55, 60, 600000,'THB',8,
   '[]'::jsonb,'Active','seed · MAC เบิก 600,000 · Main 5,000,000 เปิดตั๋วใหม่ได้อีกเยอะ',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},{"id":"ac-3","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb,
   now(), now());

-- ── ตรวจผล ───────────────────────────────────────────────────────────
select m.ma_name, m.credit_line as main_limit,
       sum(p.amount) as used_all,
       m.credit_line - sum(p.amount) as main_remaining
from master_agreements m
join credit_agreements c on c.ma_id = m.id
join promissory_notes p on p.ca_id = c.id and p.status = 'Active'
where m.ma_name in ('MA-MAIN-BLOCK','MA-MAIN-OK')
group by m.ma_name, m.credit_line
order by m.ma_name;
-- คาดหวัง:
--   MA-MAIN-BLOCK · main 1,000,000 · used 900,000 · remaining 100,000  → เปิดตั๋ว > 100,000 = บล็อก
--   MA-MAIN-OK    · main 5,000,000 · used 600,000 · remaining 4,400,000 → เปิดตั๋วใหม่ได้สบาย
