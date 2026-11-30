-- ============================================================
-- LC Bank Confirm (MoM 30Sep2026 — ไฟล์ screen-capture (53) บรรทัด 5697)
--   flow 2 สเต็ปตอนรับฝาก LC: รับ LC → "Bank Confirm" (ธนาคารยืนยันเอกสารครบ)
--   ใช้เฉพาะ sub-LC (ตัวลูก) · หน้า Notification ดึง sub-LC ที่ยังไม่ confirm มาเตือน
-- ============================================================
alter table letters_of_credit add column if not exists bank_confirmed boolean not null default false;
alter table letters_of_credit add column if not exists bank_confirmed_at date;
alter table letters_of_credit add column if not exists bank_confirmed_by text;

-- ดัชนีช่วย noti: หา sub-LC ที่ยังไม่ confirm เร็วขึ้น
create index if not exists idx_loc_bank_confirm_pending
  on letters_of_credit (parent_lc_id)
  where parent_lc_id is not null and bank_confirmed = false;
