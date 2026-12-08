-- 0160_mock_guarantor_signatory.sql
-- เติมชื่อ "ผู้มีอำนาจลงนาม" (mock) ให้ผู้ค้ำประกันประเภทนิติบุคคลที่ยังว่าง
-- หรือเป็นค่า junk สั้น ๆ (เช่น s / ห / 2 / ss) — ใช้กับข้อมูล demo เท่านั้น
-- รันซ้ำได้ (idempotent-ish): เติมเฉพาะแถวที่ยังเข้าเงื่อนไข "ว่าง/junk"
-- ปรับหรือลบชื่อภายหลังได้ ไม่กระทบโครงสร้าง

do $$
declare
  pool text[] := array[
    'นายสมชาย ใจดี',
    'นางสาวสุดา รักงาน',
    'นายวิชัย พัฒนาการ',
    'นางมาลี ศรีสุข',
    'นายธนากร มั่งมีทรัพย์',
    'นางสาวปิยะดา วงศ์ทอง'
  ];
begin
  -- MA guarantors
  with tgt as (
    select id, row_number() over (order by id) rn
    from ma_guarantors
    where type = 'นิติบุคคลค้ำประกัน'
      and (name is null or length(trim(name)) <= 2)
  )
  update ma_guarantors g
  set name = pool[((t.rn - 1) % array_length(pool, 1)) + 1]
  from tgt t
  where g.id = t.id;

  -- CA guarantors (เริ่ม index ต่อเพื่อให้ชื่อหลากหลายขึ้นเล็กน้อย)
  with tgt as (
    select id, row_number() over (order by id) + 3 rn
    from ca_guarantors
    where type = 'นิติบุคคลค้ำประกัน'
      and (name is null or length(trim(name)) <= 2)
  )
  update ca_guarantors g
  set name = pool[((t.rn - 1) % array_length(pool, 1)) + 1]
  from tgt t
  where g.id = t.id;
end $$;
