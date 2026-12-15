-- =====================================================================
-- Reset LSE-DEMO-TRANSFER — ลบใบโอน + ประวัติการโอน (ให้ทีมกด Asset Transfer เองใหม่)
--
--   ลบ: journal_entries (LEASE_TRANSFER) → je_lines หายตาม cascade
--       lease_asset_transfers (ประวัติ) → การ์ด "โอนสินทรัพย์แล้ว" กลับเป็น 0
--   สัญญายังเป็น Active เหมือนเดิม · ปุ่ม Asset Transfer กดได้
--
--   เปลี่ยน lease_no ด้านล่างเป็นสัญญาอื่นได้ · รันซ้ำได้ (idempotent)
-- =====================================================================

-- ① ลบประวัติการโอน (ก่อน JE เผื่อมี FK)
delete from lease_asset_transfers
where lease_id in (select id from leases where lease_no = 'LSE-DEMO-TRANSFER');

-- ② ลบใบสำคัญโอน (+ je_lines ตาม cascade)
delete from journal_entries
where source_type = 'LEASE_TRANSFER'
  and source_id in (select id from leases where lease_no = 'LSE-DEMO-TRANSFER');

-- ③ ตรวจผล — ควรเหลือ transfer JE = 0 · ประวัติ = 0
select l.lease_no, l.status,
       (select count(*) from journal_entries j
        where j.source_type='LEASE_TRANSFER' and j.source_id=l.id) as transfer_je,
       (select count(*) from lease_asset_transfers t where t.lease_id=l.id) as transfer_rows
from leases l where l.lease_no = 'LSE-DEMO-TRANSFER';
