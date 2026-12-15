-- =====================================================================
-- 0141 — เพิ่ม BANK REFERENCE ให้ 3 โมดูลที่ยังไม่มี (TR / LC / FXF)
--   ให้ครบทุกโมดูลเหมือนกัน (Loan/FP/Lease มีแล้วจาก 0062 · PN/OD/LG ใช้เลขธนาคารเป็น ref อยู่แล้ว)
--   bank_ref = เลขอ้างอิงจากธนาคาร ใช้จับคู่ Bank Statement (เช่น SCB MCL 11 หลัก) · nullable · กรอกภายหลังได้
-- =====================================================================
alter table trust_receipts    add column if not exists bank_ref text;
alter table letters_of_credit add column if not exists bank_ref text;
alter table fx_forwards       add column if not exists bank_ref text;
