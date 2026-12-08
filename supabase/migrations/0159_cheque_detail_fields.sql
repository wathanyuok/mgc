-- 0159 — ข้อมูลเช็คตอนตัดชำระ (MoM screen-capture 56)
-- เลขที่เช็คไม่ unique เดี่ยว ต้องมี รหัสธนาคาร(3) + รหัสสาขา(4) + เลขเช็ค + วันที่หน้าเช็ค + ยอดหน้าเช็ค
-- เพิ่มที่ ap_cheque_requests (เดิมมี cheque_no, issued_date แล้ว · issued_date = วันที่หน้าเช็ค)

alter table ap_cheque_requests add column if not exists bank_code    text;
alter table ap_cheque_requests add column if not exists branch_code  text;
alter table ap_cheque_requests add column if not exists check_amount numeric(18,2);

comment on column ap_cheque_requests.bank_code    is 'รหัสธนาคาร 3 หลัก (เช็ค) · Migration 0159';
comment on column ap_cheque_requests.branch_code  is 'รหัสสาขา 4 หลัก (เช็ค) · Migration 0159';
comment on column ap_cheque_requests.check_amount is 'ยอดหน้าเช็ค · ยอดตัดรวมต้องไม่เกินนี้ · Migration 0159';
