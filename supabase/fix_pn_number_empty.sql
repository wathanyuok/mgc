-- =====================================================================
-- Fix: PN ที่ไม่มี pn_number (ว่าง/null) → หน้า Repayment โชว์เป็น UUID
--   ตั้งเลขสัญญาใหม่ให้เป็น PN-<8 ตัวแรกของ id> (unique · ไม่ชนของเดิม)
--   แล้ว sync contract_label ของ repayment_lines ให้ตรง
--
--   รันซ้ำได้ (idempotent — หลังตั้งแล้ว pn_number ไม่ว่างอีก จึงไม่โดนซ้ำ)
-- =====================================================================

-- ① ตั้ง pn_number ให้ PN ที่ยังว่าง = 'PN-' + 8 ตัวแรกของ id (ตัวพิมพ์ใหญ่)
update promissory_notes
set pn_number = 'PN-' || upper(left(replace(id::text, '-', ''), 8)),
    updated_at = now()
where coalesce(pn_number, '') = '';

-- ② sync เลขสัญญาในใบตัดชำระ (contract_label) ให้ตรง pn_number ใหม่
--    (เฉพาะแถวที่ว่าง หรือเก็บ UUID เท่ากับ facility_id)
update repayment_lines rl
set contract_label = pn.pn_number
from promissory_notes pn
where rl.facility_id = pn.id
  and (coalesce(rl.contract_label, '') = '' or rl.contract_label = rl.facility_id::text);

-- ③ ตรวจผล — PN ที่เพิ่งตั้งเลขใหม่
select id, pn_number, status
from promissory_notes
where pn_number like 'PN-%'
order by updated_at desc
limit 20;
