-- =====================================================================
-- Reset JE-40 · ล้างผลการตีราคา FXF-JE40 เพื่อกดลงบัญชีใหม่ได้
--
--   ลบ: ใบสำคัญตีราคา + ใบกลับรายการ (source_type='FX_VALUATION')
--       และแถวการตีราคาใน fx_valuations (ตัวกันลงซ้ำงวดเดิม)
--   คง: ตัวสัญญา FXF-JE40 ไว้ · สถานะยัง Active → เปิดแท็บ Fair Value กดลงใหม่ได้เลย
--
--   รันซ้ำได้ (idempotent) · กดลงบัญชีแล้วอยากลองใหม่ ก็รันไฟล์นี้อีกรอบ
-- =====================================================================

-- ลบใบสำคัญตีราคา + ใบกลับรายการของ FXF-JE40 (je_lines ลบตาม cascade)
delete from journal_entries
  where source_type = 'FX_VALUATION'
    and source_id = 'eeee0040-0000-0000-0000-0000000040f1';

-- ลบแถวการตีราคา (ตัวที่ assertNoValuationJE ใช้กันลงซ้ำงวดเดิม)
delete from fx_valuations
  where fxf_id = 'eeee0040-0000-0000-0000-0000000040f1';

-- ตรวจผล: ต้องไม่เหลือใบสำคัญ/แถวตีราคาของสัญญานี้ และสัญญายัง Active
select 'journal_entries' as tbl, count(*) as rows
  from journal_entries
  where source_type = 'FX_VALUATION' and source_id = 'eeee0040-0000-0000-0000-0000000040f1'
union all
select 'fx_valuations', count(*)
  from fx_valuations where fxf_id = 'eeee0040-0000-0000-0000-0000000040f1'
union all
select 'fxf status = ' || status, 1
  from fx_forwards where id = 'eeee0040-0000-0000-0000-0000000040f1';
