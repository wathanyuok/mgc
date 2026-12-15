-- =====================================================================
-- Seed: ทดสอบ "เช็ก Chassis/สินทรัพย์ซ้ำตั้งแต่กดส่งขออนุมัติ" — ครบทุกเคส
--   ครอบ HP · Leasing · Leasing Other · แบงก์เดียวกัน(บล็อก) · ต่างแบงก์(เตือน)
--
--   bank ของสัญญาเช่าอ่านจาก CA.finance_institution (ของอีกสัญญา) เทียบกับ vendor (ของสัญญาปัจจุบัน)
--   Leasing Other ไม่มีแบงก์ — เทียบด้วย ASSET NAME แทน (Active=บล็อก · Draft=เตือน)
--
-- ┌─ เคส ─────────────┬ สัญญา Active (ถือครอง) ┬ สัญญา Draft (ทดสอบส่ง) ┬ ผลที่คาดหวังตอนส่งขออนุมัติ ─┐
-- │ 1 HP ซ้ำ แบงก์เดียว │ HP-DUP-02  (KBANK)      │ HP-DUP-01  (KBANK)      │ ❌ บล็อก                     │
-- │ 2 Leasing ซ้ำ แบงก์  │ LSE-DUP-02 (KBANK)      │ LSE-DUP-01 (KBANK)      │ ❌ บล็อก                     │
-- │ 3 Leasing Other ซ้ำ │ LSO-DUP-02 (asset A)    │ LSO-DUP-01 (asset A)    │ ❌ บล็อก (สินทรัพย์ซ้ำ)       │
-- │ 4 Leasing ต่างแบงก์  │ LSE-WARN-02 (KBANK)     │ LSE-WARN-01 (BBL)       │ ⚠️ เตือน แต่ส่งต่อได้          │
-- └───────────────────┴────────────────────────┴────────────────────────┴────────────────────────────┘
--
-- ── วิธีทดสอบ ─────────────────────────────────────────────────────────
--   เคส 1-3: เปิดสัญญา Draft → Save → "ส่งขออนุมัติ"
--            ✅ ต้องถูกบล็อก + toast "ส่งขออนุมัติไม่ได้ — รถ/สินทรัพย์ ... มีผลแล้ว"
--   เคส 4  : เปิด LSE-WARN-01 → Save → "ส่งขออนุมัติ"
--            ✅ ส่งผ่านได้ (แต่ตอน Save มี toast เตือนต่างแบงก์)
--
-- idempotent — รันซ้ำได้
-- =====================================================================

delete from leases where lease_no in
  ('HP-DUP-01','HP-DUP-02','LSE-DUP-01','LSE-DUP-02','LSO-DUP-01','LSO-DUP-02','LSE-WARN-01','LSE-WARN-02');
delete from credit_agreements where contract_number = 'CA-CHASSIS-GUARD';
delete from master_agreements where ma_name = 'MA-CHASSIS-GUARD';

-- ── ① MA + CA (KBANK · facility LEASE) ───────────────────────────────
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('dd000000-0000-0000-0000-0000000000a1','KBANK','MA-CHASSIS-GUARD','MGC','Approved',
   date '2026-01-01', date '2028-12-31', 50000000, 0);

insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('dd000000-0000-0000-0000-0000000000c1','dd000000-0000-0000-0000-0000000000a1',
   'CA-CHASSIS-GUARD (วง Lease · KBANK)','CA-CHASSIS-GUARD','MGC',
   (select id from facility_types where code='LEASE' limit 1),
   50000000,'THB','Non-Revolving','KBANK', date '2026-01-01', date '2028-12-31','Approved',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[]'::jsonb);

-- ── ② สัญญาทดสอบ ─────────────────────────────────────────────────────
insert into leases (
  id, lease_no, ca_id, mode, use_bank_loan,
  asset_type, asset_name, vendor,
  vehicle_price, down_payment, net_vehicle_cost, principal,
  annual_rate, term_months, start_date,
  balloon_amount, balloon_pattern, upfront_payment,
  grace_periods, prepaid_periods, discount_rate,
  vat_rate, payment_frequency, payment_type, pay_eom,
  contract_date, chassis_no,
  status, acct_cards, remark
)
values
  -- 1) HP · แบงก์เดียวกัน (KBANK) · chassis DUPHP000001
  ('dd000000-0000-0000-0000-000000000012','HP-DUP-02',
   'dd000000-0000-0000-0000-0000000000c1','hp', true,
   'รถยนต์','รถทดสอบ HP guard (Toyota)','KBANK',
   1200000,0,1200000,1200000, 5,24,current_date-10, 0,null,0, 0,0,5,
   7,'Monthly','ชำระปลายงวด',true, current_date-10,'DUPHP000001',
   'Active','[]'::jsonb,'seed · HP · ถือรถอยู่ (Active)'),
  ('dd000000-0000-0000-0000-000000000011','HP-DUP-01',
   'dd000000-0000-0000-0000-0000000000c1','hp', true,
   'รถยนต์','รถทดสอบ HP guard (Toyota)','KBANK',
   1200000,0,1200000,1200000, 5,24,current_date-5, 0,null,0, 0,0,5,
   7,'Monthly','ชำระปลายงวด',true, current_date-5,'DUPHP000001',
   'Draft','[]'::jsonb,'seed · HP · กดส่งขออนุมัติใบนี้ → ต้องบล็อก'),

  -- 2) Leasing · แบงก์เดียวกัน (KBANK) · chassis DUPLSE00001
  ('dd000000-0000-0000-0000-000000000002','LSE-DUP-02',
   'dd000000-0000-0000-0000-0000000000c1','lease', true,
   'รถยนต์','รถทดสอบ Lease guard (BMW 320i)','KBANK',
   1500000,0,1500000,1500000, 5,24,current_date-10, 0,null,0, 0,0,5,
   7,'Monthly','ชำระปลายงวด',true, current_date-10,'DUPLSE00001',
   'Active','[]'::jsonb,'seed · Leasing · ถือรถอยู่ (Active)'),
  ('dd000000-0000-0000-0000-000000000001','LSE-DUP-01',
   'dd000000-0000-0000-0000-0000000000c1','lease', true,
   'รถยนต์','รถทดสอบ Lease guard (BMW 320i)','KBANK',
   1500000,0,1500000,1500000, 5,24,current_date-5, 0,null,0, 0,0,5,
   7,'Monthly','ชำระปลายงวด',true, current_date-5,'DUPLSE00001',
   'Draft','[]'::jsonb,'seed · Leasing · กดส่งขออนุมัติใบนี้ → ต้องบล็อก'),

  -- 3) Leasing Other · สินทรัพย์เดียวกัน (NetSuite FA · ไม่มีแบงก์) · asset "อาคารทดสอบ guard A"
  ('dd000000-0000-0000-0000-000000000022','LSO-DUP-02',
   null,'other', false,
   'อาคาร','อาคารทดสอบ guard A','บริษัท เอ.พี. พร็อพเพอร์ตี้ จำกัด',
   0,0,0,3000000, 0,36,current_date-10, 0,null,0, 0,0,5,
   0,'Monthly','ชำระปลายงวด',true, current_date-10,'000',
   'Active','[]'::jsonb,'seed · Leasing Other · ถือสินทรัพย์อยู่ (Active)'),
  ('dd000000-0000-0000-0000-000000000021','LSO-DUP-01',
   null,'other', false,
   'อาคาร','อาคารทดสอบ guard A','บริษัท เอ.พี. พร็อพเพอร์ตี้ จำกัด',
   0,0,0,3000000, 0,36,current_date-5, 0,null,0, 0,0,5,
   0,'Monthly','ชำระปลายงวด',true, current_date-5,'000',
   'Draft','[]'::jsonb,'seed · Leasing Other · กดส่งขออนุมัติใบนี้ → ต้องบล็อก (สินทรัพย์ซ้ำ)'),

  -- 4) Leasing · ต่างแบงก์ (Active=KBANK · Draft vendor=BBL) · chassis DUPWARN0001 → เตือนแต่ส่งได้
  ('dd000000-0000-0000-0000-000000000032','LSE-WARN-02',
   'dd000000-0000-0000-0000-0000000000c1','lease', true,
   'รถยนต์','รถทดสอบ warn (Benz C200)','KBANK',
   2000000,0,2000000,2000000, 5,24,current_date-10, 0,null,0, 0,0,5,
   7,'Monthly','ชำระปลายงวด',true, current_date-10,'DUPWARN0001',
   'Active','[]'::jsonb,'seed · ต่างแบงก์ · ถือรถอยู่ (Active · KBANK)'),
  ('dd000000-0000-0000-0000-000000000031','LSE-WARN-01',
   'dd000000-0000-0000-0000-0000000000c1','lease', true,
   'รถยนต์','รถทดสอบ warn (Benz C200)','BBL',
   2000000,0,2000000,2000000, 5,24,current_date-5, 0,null,0, 0,0,5,
   7,'Monthly','ชำระปลายงวด',true, current_date-5,'DUPWARN0001',
   'Draft','[]'::jsonb,'seed · ต่างแบงก์ (vendor=BBL) · กดส่งขออนุมัติ → เตือนแต่ส่งได้');

-- ── ตรวจผล ───────────────────────────────────────────────────────────
select lease_no, status, mode, chassis_no, asset_name, vendor,
       (select finance_institution from credit_agreements c where c.id = l.ca_id) as ca_bank
from leases l
where lease_no in ('HP-DUP-01','HP-DUP-02','LSE-DUP-01','LSE-DUP-02',
                   'LSO-DUP-01','LSO-DUP-02','LSE-WARN-01','LSE-WARN-02')
order by lease_no;
