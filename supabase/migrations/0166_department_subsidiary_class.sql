-- 0166_department_subsidiary_class.sql
-- เพิ่ม subsidiary_id (กรองตามบริษัท) + class_id (Class อิงตาม Department) ให้ departments
-- โหลด Class จริงจากไฟล์ (Mobility retail / Aftersales and maintenance service / Center) · netsuite_class_id รอไฟล์ Class จริง

begin;

alter table departments add column if not exists subsidiary_id uuid references subsidiaries(id) on delete set null;
alter table departments add column if not exists class_id uuid references classes(id) on delete set null;
create index if not exists idx_departments_subsidiary on departments(subsidiary_id);

-- Class จริงจากไฟล์ (upsert by code · ไม่มี netsuite id รอไฟล์ Class แยก)
insert into classes (code, name) values
  ('AFTERSALES_SVC', 'Aftersales and maintenance service'),
  ('CENTER', 'Center'),
  ('MOBILITY_RETAIL', 'Mobility retail')
on conflict (code) do update set name = excluded.name, active = true;

-- backfill subsidiary_id + class_id ต่อแผนก (จากไฟล์)
update departments set subsidiary_id=null, class_id=null where code='00000';
update departments set subsidiary_id=(select id from subsidiaries where code='XMT'), class_id=(select id from classes where code='MOBILITY_RETAIL') where code='XMT-10001';
update departments set subsidiary_id=(select id from subsidiaries where code='XMT'), class_id=(select id from classes where code='AFTERSALES_SVC') where code='XMT-20001';
update departments set subsidiary_id=(select id from subsidiaries where code='XMP'), class_id=(select id from classes where code='CENTER') where code='XMP-30001';
update departments set subsidiary_id=(select id from subsidiaries where code='XMP'), class_id=(select id from classes where code='AFTERSALES_SVC') where code='XMP-20001';
update departments set subsidiary_id=(select id from subsidiaries where code='XMT'), class_id=(select id from classes where code='MOBILITY_RETAIL') where code='XMT-30001';
update departments set subsidiary_id=(select id from subsidiaries where code='XMP'), class_id=(select id from classes where code='MOBILITY_RETAIL') where code='XMP-10001';
update departments set subsidiary_id=(select id from subsidiaries where code='MGC'), class_id=null where code='MGC-10001';
update departments set subsidiary_id=(select id from subsidiaries where code='ZMP'), class_id=null where code='ZMP-00000';
update departments set subsidiary_id=(select id from subsidiaries where code='XMP'), class_id=(select id from classes where code='AFTERSALES_SVC') where code='XMP-20002';
update departments set subsidiary_id=(select id from subsidiaries where code='XMP'), class_id=(select id from classes where code='AFTERSALES_SVC') where code='XMP-20003';
update departments set subsidiary_id=(select id from subsidiaries where code='XMP'), class_id=(select id from classes where code='MOBILITY_RETAIL') where code='XMP-30002';
update departments set subsidiary_id=(select id from subsidiaries where code='XMP'), class_id=(select id from classes where code='CENTER') where code='XMP-30003';
update departments set subsidiary_id=(select id from subsidiaries where code='ZMP'), class_id=(select id from classes where code='MOBILITY_RETAIL') where code='ZMP-10001';
update departments set subsidiary_id=(select id from subsidiaries where code='ZMP'), class_id=(select id from classes where code='AFTERSALES_SVC') where code='ZMP-20001';
update departments set subsidiary_id=(select id from subsidiaries where code='ZMP'), class_id=(select id from classes where code='CENTER') where code='ZMP-30003';

commit;
