-- =====================================================================
-- 0155 — COA: เก็บ NetSuite Account Internal ID (map account_code → NetSuite id)
--   JE push (F4) ช่อง cgljv_account ต้องใช้ "Internal ID ของบัญชี" ฝั่ง NetSuite
--   L&L เก็บแค่ account_code → ต้องเก็บ netsuite_account_id ที่ sync มาจาก NetSuite
--   (ล้อ Financial Segment ที่มี netsuite_subsidiary_id/_department_id/...)
--   รันซ้ำได้ (idempotent)
-- =====================================================================
alter table gl_accounts add column if not exists netsuite_account_id text;

comment on column gl_accounts.netsuite_account_id is
  'Internal ID ของบัญชีฝั่ง NetSuite — sync มาจาก NetSuite (by code + company) · ใช้ตอน push JE (F4 cgljv_account)';
