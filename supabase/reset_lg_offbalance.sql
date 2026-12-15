-- =====================================================================
-- Reset LG off-balance — ลบใบ off-balance เดิม + ตั้งสถานะกลับ Draft
--   เพื่อให้ทดสอบ LG-28 ใหม่ได้ (คนกดส่งขออนุมัติ → อนุมัติ Active เอง
--   แล้วระบบลง off-balance ให้อัตโนมัติอีกครั้ง)
--
--   je_lines มี ON DELETE CASCADE → ลบ journal_entries แล้ว lines หายเอง
--   เปลี่ยน lg_no ด้านล่างเป็นสัญญาที่ต้องการ reset ได้
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- ① ลบใบ off-balance (+ lines ตาม cascade)
delete from journal_entries
  where source_type = 'LG_ISSUE_OFFBALANCE'
    and source_id in (select id from letter_guarantees where lg_no = 'LG-DEMO-SEED');

-- ② ตั้งสถานะกลับ Draft + ล้างประวัติการอนุมัติ (ให้เริ่ม flow ใหม่สะอาด)
update letter_guarantees
set status = 'Draft',
    submitted_by = null, submitted_at = null,
    approved_by  = null, approved_at  = null,
    rejection_reason = null,
    updated_at = now()
where lg_no = 'LG-DEMO-SEED';

-- ③ ตรวจผล — ควรเหลือ off-balance JE = 0 · status = Draft
select l.lg_no, l.status, l.amount,
       (select count(*) from journal_entries j
        where j.source_type='LG_ISSUE_OFFBALANCE' and j.source_id=l.id) as offbal_je
from letter_guarantees l where l.lg_no = 'LG-DEMO-SEED';
