-- =====================================================================
-- Fix: PN ที่เอา MCL ไปใส่ในช่อง pn_number ผิด
--   → ย้าย MCL ไปเก็บที่ bank_ref (ที่ถูกต้อง) + ตั้ง pn_number ใหม่เป็น PN-<เลข MCL>
--   → sync contract_label ของ repayment_lines ให้เป็นเลขสัญญาใหม่
--
--   ตัวอย่าง: pn_number "MCL 00011544459 00011"
--     → bank_ref  = "MCL 00011544459 00011"   (MCL ย้ายมาที่นี่)
--     → pn_number = "PN-00011544459-00011"     (เลขสัญญาใหม่ · unique ต่อ MCL)
--
--   auto-link ยังทำงานปกติ เพราะ matchByBankRef จับทั้ง bank_ref และ pn_number
--   รันซ้ำได้ (idempotent — หลังแก้แล้ว pn_number ไม่ขึ้นต้น 'MCL' อีก จึงไม่โดนซ้ำ)
-- =====================================================================

-- ① ย้าย MCL → bank_ref (เฉพาะที่ bank_ref ยังว่าง · กันทับของเดิม) + ตั้ง pn_number ใหม่ พร้อมกัน
with mcl_pns as (
  select id, pn_number as old_mcl
  from promissory_notes
  where pn_number like 'MCL%'
)
update promissory_notes pn
set bank_ref   = case when coalesce(pn.bank_ref,'') = '' then m.old_mcl else pn.bank_ref end,
    pn_number  = 'PN-' || regexp_replace(trim(substring(m.old_mcl from 'MCL\s*(.*)')), '\s+', '-', 'g'),
    updated_at = now()
from mcl_pns m
where pn.id = m.id;

-- ② sync เลขสัญญาที่เก็บไว้ในใบตัดชำระ (contract_label) ให้ตรงเลขสัญญาใหม่
update repayment_lines rl
set contract_label = pn.pn_number
from promissory_notes pn
where rl.facility_id = pn.id
  and (rl.contract_label like 'MCL%'
       or coalesce(rl.contract_label,'') = ''
       or rl.contract_label = rl.facility_id::text);

-- ③ ตรวจผล — pn_number ใหม่ + MCL ที่ย้ายไป bank_ref
select pn_number, bank_ref, status
from promissory_notes
where bank_ref like 'MCL%'
order by pn_number;
