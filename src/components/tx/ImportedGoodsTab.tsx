import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, Input, Modal, NumInput } from '@/components/ui';
import { ThTip } from '@/components/tx/TipHelpers';
import { useReadOnly } from '@/lib/readonly';
import { type ImportedGoodsRow } from '@/types/database';

// Mock NetSuite Purchase / Vendor Bill (Imported Goods with B/L)
// ใช้ร่วมกันทั้ง T/R และ L/C — ระบบจริงจะดึงใบแจ้งหนี้ผู้ขาย + ใบตราส่งจากระบบจัดซื้อ
export const MOCK_PURCHASE_ORDERS: {
  id: string;
  reference_no: string;
  description: string;
  vendor: string;
  origin: string;
  import_code: string;
  amount_foreign: number;
  currency: string;
  bl_date: string;
}[] = [
  { id: 'po-1', reference_no: 'INV-IMP-2023-0421', description: 'Auto parts (BMW Series)', vendor: 'BMW (Thailand) Co., Ltd.', origin: 'Germany', import_code: 'A012-6600421', amount_foreign: 122727.27, currency: 'USD', bl_date: '10/10/2023' },
  { id: 'po-2', reference_no: 'INV-IMP-2024-0188', description: 'Engine components X5', vendor: 'BMW AG (Munich)', origin: 'Germany', import_code: 'A012-6600188', amount_foreign: 89500.00, currency: 'EUR', bl_date: '15/3/2024' },
  { id: 'po-3', reference_no: 'INV-IMP-2024-0245', description: 'Brake systems batch', vendor: 'Continental AG', origin: 'Germany', import_code: 'A012-6600245', amount_foreign: 45200.50, currency: 'EUR', bl_date: '22/5/2024' },
  { id: 'po-4', reference_no: 'INV-IMP-2024-0301', description: 'Transmission units', vendor: 'ZF Friedrichshafen AG', origin: 'Germany', import_code: 'A012-6600301', amount_foreign: 156800.00, currency: 'EUR', bl_date: '8/7/2024' },
  { id: 'po-5', reference_no: 'INV-IMP-2024-0354', description: 'Body panels (X7 LCI)', vendor: 'BMW (Thailand) Co., Ltd.', origin: 'Germany', import_code: 'A012-6600354', amount_foreign: 78900.00, currency: 'USD', bl_date: '18/8/2024' },
  { id: 'po-6', reference_no: 'INV-IMP-2024-0412', description: 'Electronics & wiring harness', vendor: 'Bosch Mobility', origin: 'Germany', import_code: 'A012-6600412', amount_foreign: 34500.00, currency: 'EUR', bl_date: '5/9/2024' },
  { id: 'po-7', reference_no: 'INV-IMP-2024-0467', description: 'Tires (Run-flat) — Pirelli', vendor: 'Pirelli Tyres', origin: 'Italy', import_code: 'A012-6600467', amount_foreign: 28700.75, currency: 'EUR', bl_date: '20/9/2024' },
  { id: 'po-8', reference_no: 'INV-IMP-2024-0521', description: 'Spare parts catalog (mixed)', vendor: 'Mahle GmbH', origin: 'Germany', import_code: 'A012-6600521', amount_foreign: 19500.00, currency: 'EUR', bl_date: '2/10/2024' },
];

/**
 * แท็บรายการสินค้านำเข้า — ใช้ร่วมกันระหว่าง T/R และ L/C
 *  - T/R: table='tr_imported_goods', parentField='tr_id'
 *  - L/C: table='lc_imported_goods', parentField='lc_id', showImportCode (เพิ่มคอลัมน์ Import Code ตาม MoM 30Sep2026)
 */
export function ImportedGoodsTab({
  goods,
  onChange,
  currency,
  table,
  parentField,
  parentId,
  showImportCode = false,
}: {
  goods: ImportedGoodsRow[];
  onChange: (n: ImportedGoodsRow[]) => void;
  /** สกุลเงินของสัญญา — ใช้กันไม่ให้เลือกสินค้าคนละสกุลมาบวกรวมกัน */
  currency: string;
  /** ตารางฐานข้อมูลของแต่ละเอกสาร */
  table: 'tr_imported_goods' | 'lc_imported_goods';
  /** คอลัมน์ FK ที่ชี้กลับไปเอกสารแม่ */
  parentField: 'tr_id' | 'lc_id';
  /** รหัสเอกสารที่เปิดอยู่ — ใช้ยกเว้นตัวเองตอนตรวจว่าใบกำกับถูกผูกกับสัญญาอื่นแล้วหรือยัง */
  parentId?: string;
  /** แสดงคอลัมน์ Import Code (สีแดง · รอ Reconfirm) — ใช้เฉพาะ L/C */
  showImportCode?: boolean;
}) {
  const ro = useReadOnly();
  const [lookupOpen, setLookupOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // ใบกำกับที่ถูกผูกกับสัญญาอื่นไปแล้ว — 1 ใบต่อ 1 สัญญา
  const { data: refsUsedElsewhere = new Set<string>() } = useQuery({
    queryKey: [`${table}-used-refs`, parentId ?? 'new'],
    queryFn: async () => {
      const { data } = await supabase.from(table).select(`reference_no, ${parentField}`);
      const out = new Set<string>();
      for (const r of (data ?? []) as any[]) {
        if (parentId && r[parentField] === parentId) continue;
        if (r.reference_no) out.add(r.reference_no);
      }
      return out;
    },
  });

  const usedRefs = new Set(goods.map((g) => g.reference_no));
  const filtered = MOCK_PURCHASE_ORDERS.filter((p) => {
    if (usedRefs.has(p.reference_no)) return false;
    // ผลรวมสินค้าถูกนำไปเทียบกับยอดสัญญา จึงต้องเป็นสกุลเดียวกันทั้งหมด
    if (p.currency !== currency) return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      p.reference_no.toLowerCase().includes(q) ||
      p.description.toLowerCase().includes(q) ||
      p.vendor.toLowerCase().includes(q)
    );
  });

  const toggleSelect = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const onConfirm = () => {
    const picked = MOCK_PURCHASE_ORDERS.filter((p) => selected.has(p.id)).map<ImportedGoodsRow>((p) => ({
      id: crypto.randomUUID(),
      reference_no: p.reference_no,
      description: p.description,
      vendor: p.vendor,
      import_code: showImportCode ? p.import_code : null,
      amount_foreign: p.amount_foreign,
      sort_order: 0,
    }));
    onChange([...goods, ...picked]);
    setSelected(new Set());
    setLookupOpen(false);
    setSearch('');
  };

  // ลบทันทีที่กดเป็นเรื่องเสี่ยง — ยกเลิกเองไม่ได้ ต้องกรอกใหม่ทั้งแถว
  const remove = (i: number) => {
    const g = goods[i];
    if (!window.confirm(`เอารายการ ${g.reference_no || '(ไม่มีเลขที่)'} ออกจากสัญญานี้?`)) return;
    onChange(goods.filter((_, j) => j !== i));
  };
  const patch = (i: number, p: Partial<ImportedGoodsRow>) =>
    onChange(goods.map((g, j) => (j === i ? { ...g, ...p } : g)));
  // เพิ่มแถวเอง — สินค้าบางรายการยังไม่มีใบสั่งซื้อในระบบให้ค้นหา
  const addBlank = () => onChange([...goods, {
    id: crypto.randomUUID(), reference_no: '', description: null, vendor: null,
    import_code: null, amount_foreign: 0, sort_order: goods.length,
  }]);
  const total = goods.reduce((s, g) => s + g.amount_foreign, 0);
  const colCount = (showImportCode ? 5 : 4) + (ro ? 0 : 1);

  return (
    <div>
      <div className="mb-3 flex justify-between items-center gap-3">
        <p className="text-[11px] text-muted italic">
          📌 รายการสินค้านำเข้าดึงจากระบบจัดซื้อ (ใบแจ้งหนี้ผู้ขาย + ใบตราส่ง) ·
          ใบกำกับ 1 ใบผูกได้กับสัญญาเดียวเท่านั้น · เลือกได้เฉพาะสกุล <strong>{currency}</strong> ให้ตรงกับสัญญา
        </p>
        {!ro && (
          <div className="flex gap-2 shrink-0">
            <Button onClick={addBlank} title="เพิ่มแถวเปล่าแล้วกรอกเอง">
              <Plus className="w-4 h-4" /> เพิ่มแถวเอง
            </Button>
            <Button variant="primary" onClick={() => setLookupOpen(true)}>
              🔍 ค้นหาสินค้านำเข้า
            </Button>
          </div>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <ThTip>Reference No.</ThTip>
              <ThTip>Description</ThTip>
              <ThTip>Vendor</ThTip>
              {showImportCode && <th className="text-danger">Import Code 🔴</th>}
              <ThTip align="right">Amount ({currency})</ThTip>
              {!ro && <ThTip>Action</ThTip>}
            </tr>
          </thead>
          <tbody>
            {goods.length === 0 && (
              <tr>
                <td colSpan={colCount} className="text-center text-muted py-6 italic">
                  ยังไม่มีสินค้านำเข้า — กด <strong>🔍 ค้นหาสินค้านำเข้า</strong> หรือ <strong>เพิ่มแถวเอง</strong>
                </td>
              </tr>
            )}
            {goods.map((g, i) => {
              // เตือนถ้าใบกำกับนี้ถูกผูกกับสัญญาอื่นอยู่แล้ว (ตรวจจากฐานข้อมูล ไม่ใช่แค่ในหน้านี้)
              const clash = !!g.reference_no && refsUsedElsewhere.has(g.reference_no);
              return (
                <tr key={g.id} className={clash ? 'bg-red-50' : ''}>
                  <td className="font-mono text-xs">
                    <Input
                      value={g.reference_no}
                      onChange={(e) => patch(i, { reference_no: e.target.value })}
                      placeholder="INV-IMP-..."
                      className={clash ? 'border-red-400' : ''}
                    />
                    {clash && (
                      <p className="text-[10px] text-danger mt-0.5">⚠ ใบกำกับนี้ถูกผูกกับสัญญาอื่นแล้ว</p>
                    )}
                  </td>
                  <td>
                    <Input
                      value={g.description ?? ''}
                      onChange={(e) => patch(i, { description: e.target.value || null })}
                      placeholder="รายละเอียดสินค้า"
                    />
                  </td>
                  <td>
                    <Input
                      value={g.vendor ?? ''}
                      onChange={(e) => patch(i, { vendor: e.target.value || null })}
                      placeholder="ผู้ขาย"
                    />
                  </td>
                  {showImportCode && (
                    <td className="font-mono text-xs">
                      <Input
                        value={g.import_code ?? ''}
                        onChange={(e) => patch(i, { import_code: e.target.value || null })}
                        placeholder="รหัสใบขนสินค้า"
                        className="border-danger/40"
                      />
                    </td>
                  )}
                  <td className="text-right tabular-nums">
                    <NumInput
                      value={g.amount_foreign}
                      onChange={(v) => patch(i, { amount_foreign: v })}
                      className="text-right tabular-nums"
                    />
                  </td>
                  {!ro && (
                    <td>
                      <button onClick={() => remove(i)} className="text-danger hover:underline text-xs flex items-center gap-1">
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
            {goods.length > 0 && (
              <tr className="bg-soft font-bold border-t-2 border-line">
                <td colSpan={showImportCode ? 4 : 3} className="text-right">Total ({currency})</td>
                <td className="text-right tabular-nums">
                  {new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(total)}
                </td>
                {!ro && <td />}
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Lookup Modal — mock NetSuite Purchase */}
      <Modal
        open={lookupOpen}
        onClose={() => {
          setLookupOpen(false);
          setSelected(new Set());
        }}
        title={`🔍 ค้นหาสินค้านำเข้า — สกุล ${currency}`}
        size="xl"
        footer={
          <>
            <Button onClick={() => setLookupOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={onConfirm} disabled={selected.size === 0}>
              Add Selected ({selected.size})
            </Button>
          </>
        }
      >
        <div className="mb-3">
          <Input
            placeholder="🔍 ค้นหา Reference / Description / Vendor..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <p className="text-xs text-muted mb-3 italic">
          💡 ข้อมูลตัวอย่าง — ระบบจริงจะดึงใบแจ้งหนี้ผู้ขายและใบตราส่งจากระบบจัดซื้อ ·
          ใบกำกับ 1 ใบผูกได้กับสัญญาเดียว · แสดงเฉพาะสกุล <strong>{currency}</strong> ให้ตรงกับสัญญา
        </p>
        <div className="overflow-x-auto max-h-[400px]">
          <table className="table-base">
            <thead className="sticky top-0 bg-white">
              <tr>
                <th className="w-10"></th>
                <ThTip>Reference No.</ThTip>
                <ThTip>Description</ThTip>
                <ThTip>Vendor</ThTip>
                <ThTip>Origin</ThTip>
                {showImportCode && <ThTip>Import Code</ThTip>}
                <ThTip align="right">Amount (Foreign)</ThTip>
                <ThTip align="right">Currency</ThTip>
                <ThTip>B/L Date</ThTip>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="text-center text-muted py-6">
                    ไม่พบใบกำกับที่เลือกได้ — ใบที่เหลืออาจถูกผูกกับสัญญาอื่นแล้ว หรือเป็นคนละสกุลกับสัญญานี้
                  </td>
                </tr>
              )}
              {filtered.map((p) => {
                // ใบที่ถูกผูกกับสัญญาอื่นแล้ว เลือกไม่ได้
                const taken = refsUsedElsewhere.has(p.reference_no);
                return (
                <tr
                  key={p.id}
                  className={taken
                    ? 'opacity-50 bg-gray-50 cursor-not-allowed'
                    : selected.has(p.id) ? 'bg-brand-light' : 'hover:bg-gray-50 cursor-pointer'}
                  title={taken ? 'ใบกำกับนี้ถูกผูกกับสัญญาอื่นแล้ว' : ''}
                  onClick={() => { if (!taken) toggleSelect(p.id); }}
                >
                  <td>
                    <input type="checkbox" checked={selected.has(p.id)} disabled={taken} readOnly />
                  </td>
                  <td className="font-mono text-xs">{p.reference_no}</td>
                  <td>{p.description}</td>
                  <td>{p.vendor}</td>
                  <td className="text-xs">{showImportCode ? p.import_code : p.origin}</td>
                  <td className="text-right tabular-nums">
                    {new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
                      p.amount_foreign,
                    )}
                  </td>
                  <td className="text-right text-xs">{p.currency}</td>
                  <td className="text-xs">{p.bl_date}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Modal>
    </div>
  );
}
