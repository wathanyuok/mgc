-- =====================================================================
-- CHECK (อ่านอย่างเดียว · ไม่แก้ข้อมูล): เหลือสัญญาที่โชว์เป็น UUID อีกไหม
--   รันแล้ว "ไม่มีผลลัพธ์" = ไม่เหลือ UUID แล้ว (หายหมด)
-- =====================================================================

-- ① บรรทัดใบตัดชำระที่ contract_label ยังเป็น UUID หรือว่าง (= หน้า list จะโชว์ UUID)
select r.repayment_no, rl.facility_type, rl.facility_id, rl.contract_label
from repayment_lines rl
join repayments r on r.id = rl.repayment_id
where coalesce(rl.contract_label,'') = ''
   or rl.contract_label = rl.facility_id::text
order by r.repayment_no;

-- ② PN ที่ยังไม่มีเลขสัญญา (pn_number ว่าง) — ต้นเหตุที่ทำให้โชว์ UUID
select id, coalesce(nullif(pn_number,''),'(ว่าง)') as pn_number, status
from promissory_notes
where coalesce(pn_number,'') = ''
order by created_at desc;
