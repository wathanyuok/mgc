-- =====================================================================
-- Backfill: repayment_lines.contract_label → เลขที่สัญญาจริง (แทน UUID/ค่าว่างเดิม)
--
--   ของเก่าเก็บ contract_label เป็น UUID (ตอนสร้าง logic ใช้ name ที่ว่าง เลย fallback เป็น id)
--   สคริปต์นี้อัปเดต "เฉพาะแถวที่ contract_label ว่าง หรือเท่ากับ facility_id (UUID)"
--   ให้เป็นเลขที่สัญญาจากตารางต้นทาง · แถวที่ผู้ใช้ตั้ง label เองไว้แล้วจะไม่ถูกแตะ
--
--   รันซ้ำได้ (idempotent)
-- =====================================================================

-- helper เงื่อนไข: contract_label ว่าง หรือเป็น UUID เดียวกับ facility_id
--   (เขียนซ้ำในแต่ละ update เพราะ Postgres update..from ไม่แชร์ตัวแปร)

-- PN
update repayment_lines rl set contract_label = pn.pn_number
from promissory_notes pn
where rl.facility_id = pn.id and coalesce(pn.pn_number,'') <> ''
  and (coalesce(rl.contract_label,'') = '' or rl.contract_label = rl.facility_id::text);

-- Loan
update repayment_lines rl set contract_label = x.loan_no
from loans x where rl.facility_id = x.id and coalesce(x.loan_no,'') <> ''
  and (coalesce(rl.contract_label,'') = '' or rl.contract_label = rl.facility_id::text);

-- Lease / HP (ตาราง leases)
update repayment_lines rl set contract_label = x.lease_no
from leases x where rl.facility_id = x.id and coalesce(x.lease_no,'') <> ''
  and (coalesce(rl.contract_label,'') = '' or rl.contract_label = rl.facility_id::text);

-- Floor Plan
update repayment_lines rl set contract_label = x.fp_no
from floor_plans x where rl.facility_id = x.id and coalesce(x.fp_no,'') <> ''
  and (coalesce(rl.contract_label,'') = '' or rl.contract_label = rl.facility_id::text);

-- Overdraft
update repayment_lines rl set contract_label = x.od_no
from overdrafts x where rl.facility_id = x.id and coalesce(x.od_no,'') <> ''
  and (coalesce(rl.contract_label,'') = '' or rl.contract_label = rl.facility_id::text);

-- Trust Receipt
update repayment_lines rl set contract_label = x.tr_no
from trust_receipts x where rl.facility_id = x.id and coalesce(x.tr_no,'') <> ''
  and (coalesce(rl.contract_label,'') = '' or rl.contract_label = rl.facility_id::text);

-- FX Forward
update repayment_lines rl set contract_label = x.fxf_no
from fx_forwards x where rl.facility_id = x.id and coalesce(x.fxf_no,'') <> ''
  and (coalesce(rl.contract_label,'') = '' or rl.contract_label = rl.facility_id::text);

-- LG / BG
update repayment_lines rl set contract_label = x.lg_no
from letter_guarantees x where rl.facility_id = x.id and coalesce(x.lg_no,'') <> ''
  and (coalesce(rl.contract_label,'') = '' or rl.contract_label = rl.facility_id::text);

-- LC
update repayment_lines rl set contract_label = x.lc_no
from letters_of_credit x where rl.facility_id = x.id and coalesce(x.lc_no,'') <> ''
  and (coalesce(rl.contract_label,'') = '' or rl.contract_label = rl.facility_id::text);

-- ตรวจผล: แถวที่ยังเหลือเป็น UUID (= สัญญาต้นทางไม่มีเลขสัญญาในฐานข้อมูลจริงๆ)
select rl.repayment_id, rl.facility_id, rl.contract_label
from repayment_lines rl
where rl.contract_label = rl.facility_id::text
order by rl.repayment_id;
