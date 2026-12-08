-- 0157 — ช่องทางการชำระคืนหนี้ (payment_method) ที่ระดับสัญญา
-- MoM: NGC ชำระคืน 2 แบบ = bank_statement (Direct Debit / ตัดผ่านบัญชี) · cheque (เช็ค)
-- ต้องระบุตั้งแต่ตอนทำสัญญา/เบิกเงินกู้ · ใช้ตอนสร้าง AP Vendor Bill · default = bank_statement
-- เพิ่มทุกโมดูลที่มีการชำระคืน (installment/interest): PN/Loan/TR/FP/OD/LC/Lease

alter table promissory_notes  add column if not exists payment_method text default 'bank_statement';
alter table loans             add column if not exists payment_method text default 'bank_statement';
alter table trust_receipts    add column if not exists payment_method text default 'bank_statement';
alter table floor_plans       add column if not exists payment_method text default 'bank_statement';
alter table overdrafts        add column if not exists payment_method text default 'bank_statement';
alter table letters_of_credit add column if not exists payment_method text default 'bank_statement';
alter table leases            add column if not exists payment_method text default 'bank_statement';

comment on column promissory_notes.payment_method is 'ช่องทางชำระคืน: bank_statement (Direct Debit) | cheque · ใช้ตอนตั้งหนี้ AP (migration 0157)';
