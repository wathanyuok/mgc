// ClassificationCard — Financial Segment UI block
// Per MoM_Loan_Lease_Workshop §6 + meeting transcript cascade pattern:
//   MA       → Subsidiary picker · RPT badge (auto-derive)
//   CA       → Class default · inherit Subsidiary/RPT
//   Trans    → Department + Location pickers · inherit + override
//
// Pattern: reusable section — drop into MA/CA/Loan/Lease/PN/FP/OD/TR Detail pages

import { useState, useEffect } from 'react';
import { Search, X } from 'lucide-react';
import { Button, Badge } from '@/components/ui';
import { LookupSegmentModal, type SegmentType } from './LookupSegmentModal';
import { supabase } from '@/lib/supabase';
import { deriveRPT, type RPTType } from '@/lib/segment-lookup';

export type ClassificationLevel = 'ma' | 'ca' | 'transaction';

interface FieldVal {
  id: string | null;
  code?: string;
  name?: string;
}

interface Props {
  level: ClassificationLevel;
  // current values
  subsidiary?: FieldVal | null;
  department?: FieldVal | null;
  location?: FieldVal | null;
  klass?: FieldVal | null;
  rpt?: RPTType | null;
  rptAccounting?: FieldVal | null;
  rptFinance?: FieldVal | null;
  // inherited from parent (read-only display)
  inherited?: {
    subsidiary?: FieldVal;
    klass?: FieldVal;
    rpt?: RPTType;
  };
  // callbacks (only fields editable at this level)
  onSubsidiaryChange?: (v: FieldVal | null) => void;
  onDepartmentChange?: (v: FieldVal | null) => void;
  onLocationChange?: (v: FieldVal | null) => void;
  onClassChange?: (v: FieldVal | null) => void;
  onRPTChange?: (v: RPTType | null) => void;
  onRptAccountingChange?: (v: FieldVal | null) => void;
  onRptFinanceChange?: (v: FieldVal | null) => void;
  // for RPT auto-derive — pass vendor_id (from MA.finance_institution_id)
  lenderVendorId?: string | null;
  disabled?: boolean;
}

export function ClassificationCard({
  level,
  subsidiary,
  department,
  location,
  klass,
  rpt,
  rptAccounting,
  rptFinance,
  inherited,
  onSubsidiaryChange,
  onDepartmentChange,
  onLocationChange,
  onClassChange,
  onRPTChange,
  onRptAccountingChange,
  onRptFinanceChange,
  lenderVendorId,
  disabled = false,
}: Props) {
  const [picker, setPicker] = useState<SegmentType | null>(null);
  const [derivedRPT, setDerivedRPT] = useState<RPTType | null>(rpt ?? null);

  // ฐานข้อมูลเก็บแค่ id ไม่ได้เก็บชื่อ — พอเปิดรายการที่บันทึกไว้ขึ้นมาใหม่
  // จึงมีแต่ id ส่งเข้ามา ต้องไปหาชื่อมาแสดงเอง ไม่งั้นช่องจะดูเหมือนยังไม่ได้เลือก
  const [resolved, setResolved] = useState<Record<string, { code: string; name: string }>>({});
  useEffect(() => {
    const want: { table: string; id: string }[] = [];
    const add = (table: string, v?: FieldVal | null) => {
      if (v?.id && !v.name && !resolved[v.id]) want.push({ table, id: v.id });
    };
    add('subsidiaries', subsidiary);
    add('departments', department);
    add('locations', location);
    add('classes', klass);
    add('rpt_accounting', rptAccounting);
    add('rpt_finance', rptFinance);
    if (want.length === 0) return;
    (async () => {
      const found: Record<string, { code: string; name: string }> = {};
      for (const w of want) {
        const { data } = await supabase
          .from(w.table).select('id, code, name').eq('id', w.id).maybeSingle();
        if (data) found[w.id] = { code: data.code ?? '', name: data.name ?? '' };
      }
      if (Object.keys(found).length > 0) setResolved((p) => ({ ...p, ...found }));
    })();
  }, [subsidiary?.id, department?.id, location?.id, klass?.id, rptAccounting?.id, rptFinance?.id]);

  /** เติมชื่อที่หามาได้ ถ้าค่าที่ส่งเข้ามามีแต่ id */
  const withName = (v?: FieldVal | null): FieldVal | null | undefined => {
    if (!v?.id || v.name) return v;
    const r = resolved[v.id];
    return r ? { ...v, code: r.code, name: r.name } : v;
  };
  subsidiary = withName(subsidiary);
  department = withName(department);
  location = withName(location);
  klass = withName(klass);
  rptAccounting = withName(rptAccounting);
  rptFinance = withName(rptFinance);

  // Auto-derive RPT from Lender vendor at MA level (if vendor_id available)
  useEffect(() => {
    if (level !== 'ma' || !lenderVendorId) return;
    (async () => {
      const { data } = await supabase
        .from('vendors')
        .select('vendor_type')
        .eq('id', lenderVendorId)
        .maybeSingle();
      const auto = deriveRPT(data?.vendor_type);
      setDerivedRPT(auto);
      onRPTChange?.(auto);
    })();
  }, [level, lenderVendorId]);

  // บริษัทที่ใช้กรอง department/location — MA เลือกเอง · อื่น ๆ ดึงจาก inherited (CA.subsidiary เก็บ code ใน .name)
  const effSub = level === 'ma' ? subsidiary : (inherited?.subsidiary ?? subsidiary);
  const subCode = (effSub?.code && effSub.code.trim()) ? effSub.code : (effSub?.name ?? null);

  const handleSelect = async (item: { id: string; code: string; name: string }) => {
    const v = { id: item.id, code: item.code, name: item.name };
    if (picker === 'subsidiary')      onSubsidiaryChange?.(v);
    else if (picker === 'department') {
      onDepartmentChange?.(v);
      // Business Type แสดงตาม Financial Segment master = map จากแผนก (departments.class_id)
      // ถ้าแผนกไม่ได้ผูก class (เช่น "None Department") → Business Type ว่าง
      const { data: dep } = await supabase
        .from('departments').select('class_id').eq('id', v.id).maybeSingle();
      if (dep?.class_id) {
        const { data: c } = await supabase
          .from('classes').select('id, code, name').eq('id', dep.class_id).maybeSingle();
        onClassChange?.(c ? { id: c.id, code: c.code ?? '', name: c.name ?? '' } : null);
      } else {
        onClassChange?.(null);
      }
    }
    else if (picker === 'location')   onLocationChange?.(v);
    else if (picker === 'class')      onClassChange?.(v);
    else if (picker === 'rpt_accounting') onRptAccountingChange?.(v);
    else if (picker === 'rpt_finance')    onRptFinanceChange?.(v);
    setPicker(null);
  };

  return (
    <div className="rounded border border-line bg-white p-4">
      {/* ไม่ใส่หัวข้อ "Classification" ซ้ำ — ทุกหน้าครอบการ์ดนี้ด้วยหัวข้อชื่อเดียวกันอยู่แล้ว */}
      <div className="flex justify-end mb-3">
        <span className="text-[10px] text-muted italic">
          Financial Segment สำหรับลงบัญชี GL
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* SUBSIDIARY — editable at MA · read-only display at CA/Transaction (legal lock จาก MA) · แสดงเสมอแม้ยังไม่มีค่า */}
        {true && (
          <FieldRow
            label="Subsidiary *"
            required
            tooltip={
              level === 'ma'
                ? 'บริษัทย่อยที่เป็นเจ้าของสัญญา'
                : level === 'ca'
                  ? 'บริษัทย่อย — จัดสรรจาก Master Agreement'
                  : 'บริษัทย่อย — ดึงจากวงเงิน (Credit Agreement)'
            }
            value={level === 'ma' ? subsidiary : (inherited?.subsidiary ?? subsidiary)}
            editable={level === 'ma' && !disabled}
            onPick={() => setPicker('subsidiary')}
            inherited={level !== 'ma'}
            readOnlyStyle={level !== 'ma'}
          />
        )}

        {/* RPT — เฉพาะ Transaction · per MoM "Loan ในกลุ่ม vs Loan แบ่ง" */}
        {level === 'transaction' && (
          <div>
            <div className="flex items-center gap-1 mb-1">
              <label className="text-[11px] uppercase text-muted font-medium">Related Parties</label>
              <span className="relative group inline-flex">
                <span className="text-muted cursor-help text-[10px] hover:text-brand-700">ⓘ</span>
                <span
                  role="tooltip"
                  className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-full mb-1 z-50
                             whitespace-nowrap rounded bg-gray-900 px-2 py-1 text-[11px] text-white shadow-lg
                             opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  default จาก Lender (vendor_type) · เลือก override ได้
                </span>
              </span>
            </div>
            <select
              className="w-full rounded border border-line bg-white px-2 py-1.5 text-sm"
              value={(rpt ?? derivedRPT) ?? ''}
              onChange={(e) => {
                const v = (e.target.value || null) as RPTType | null;
                setDerivedRPT(v);
                onRPTChange?.(v);
              }}
              disabled={disabled}
            >
              <option value="">— เลือก —</option>
              <option value="External">External (ภายนอกกลุ่ม)</option>
              <option value="In-group">In-group (ในกลุ่ม)</option>
              <option value="Other">Other</option>
            </select>
            {derivedRPT && !rpt && (
              <p className="text-[10px] text-muted mt-0.5 italic">⚙ Auto จาก Lender: {derivedRPT}</p>
            )}
          </div>
        )}

        {/* DEPARTMENT — Transaction-level · เลือกจาก Financial Segment master เอง */}
        {level === 'transaction' && (
          <FieldRow
            label="Department"
            tooltip="หน่วยงานที่รับผิดชอบ — เลือกจาก Financial Segment master"
            value={department}
            editable={!disabled}
            onPick={() => setPicker('department')}
            onClear={() => { onDepartmentChange?.(null); onClassChange?.(null); }}
          />
        )}

        {/* BUSINESS TYPE (Class) —
            · CA: เลือกเองได้ (CA เก็บ class โดยตรง ไม่มีแผนก)
            · Transaction: อ่านอย่างเดียว · แสดงตาม Financial Segment master = map จากแผนก (Department)
              ถ้าแผนก = "None Department" (ไม่ผูก class) → ว่าง · เลือกเองไม่ได้ */}
        {(level === 'ca' || level === 'transaction') && (
          <FieldRow
            label="Business Type"
            tooltip={
              level === 'ca'
                ? 'ประเภทธุรกิจสำหรับลงบัญชี — เลือกจาก Financial Segment master'
                : 'ประเภทธุรกิจ — แสดงตามแผนก (Department) ที่ map ไว้ใน Financial Segment master'
            }
            value={klass ?? inherited?.klass}
            editable={level === 'ca' && !disabled}
            inherited={level === 'transaction'}
            onPick={level === 'ca' ? () => setPicker('class') : undefined}
            onClear={level === 'ca' ? () => onClassChange?.(null) : undefined}
          />
        )}

        {/* LOCATION — Transaction-level */}
        {level === 'transaction' && (
          <FieldRow
            label="Location"
            tooltip="สถานที่ทำธุรกรรม — Segment ไม่บังคับ · รายการที่ไม่ระบุจะไม่ไปแสดงใน Segment รายงาน"
            value={location}
            editable={!disabled}
            onPick={() => setPicker('location')}
            onClear={() => onLocationChange?.(null)}
          />
        )}

        {/* RPT ACCOUNTING — Transaction-level (รายการระหว่างกันทางบัญชี) */}
        {level === 'transaction' && (
          <FieldRow
            label="RPT Accounting"
            tooltip="รายการระหว่างกันทางบัญชี (บริษัท) — NS cseg_gl_rptaccount"
            value={rptAccounting}
            editable={!disabled}
            onPick={() => setPicker('rpt_accounting')}
            onClear={() => onRptAccountingChange?.(null)}
          />
        )}

        {/* RPT FINANCE — Transaction-level (รายการระหว่างกันทางการเงิน) */}
        {level === 'transaction' && (
          <FieldRow
            label="RPT Finance"
            tooltip="รายการระหว่างกันทางการเงิน (บุคคล) — NS cseg_gl_rptfinance"
            value={rptFinance}
            editable={!disabled}
            onPick={() => setPicker('rpt_finance')}
            onClear={() => onRptFinanceChange?.(null)}
          />
        )}
      </div>

      <div className="mt-2 text-[11px] text-muted italic">
        {level === 'ma' && '⏬ Subsidiary + RPT จะ inherit ลงไปยัง CA + Transaction'}
        {level === 'ca' && '⏬ Class จะ default ลงไปยัง Transaction (override ได้)'}
      </div>

      {picker && (
        <LookupSegmentModal
          open={true}
          segmentType={picker}
          onClose={() => setPicker(null)}
          onSelect={handleSelect}
          subsidiaryCode={subCode}
        />
      )}
    </div>
  );
}

// ───────────────────────────────────────────────────────────────────
// Sub-component: FieldRow
// ───────────────────────────────────────────────────────────────────
function FieldRow({
  label,
  required = false,
  tooltip,
  value,
  badge,
  editable,
  onPick,
  onClear,
  inherited = false,
  readOnlyStyle = false,
}: {
  label: string;
  required?: boolean;
  tooltip?: string;
  value?: FieldVal | null;
  badge?: string | null;
  editable: boolean;
  onPick?: () => void;
  onClear?: () => void;
  inherited?: boolean;
  readOnlyStyle?: boolean;
}) {
  const cleanLabel = label.replace(/\s*\*+\s*$/, '');
  const isRequired = required || /\s*\*+\s*$/.test(label);
  return (
    <div>
      <div className="flex items-center gap-1 mb-1">
        <label className="text-[11px] uppercase text-muted font-medium">{cleanLabel}</label>
        {isRequired && (
          <span
            title="จำเป็นต้องกรอก"
            className="mb-0.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-red-500/90 ring-2 ring-red-100"
          />
        )}
        {tooltip && (
          <span className="relative group inline-flex">
            <span className="text-muted cursor-help text-[10px] hover:text-brand-700">ⓘ</span>
            <span
              role="tooltip"
              className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-full mb-1 z-50
                         whitespace-nowrap rounded bg-gray-900 px-2 py-1 text-[11px] text-white shadow-lg
                         opacity-0 group-hover:opacity-100 transition-opacity"
            >
              {tooltip}
            </span>
          </span>
        )}
        {inherited && <Badge variant="default" className="text-[9px]">ดึงมา</Badge>}
      </div>

      {badge !== undefined ? (
        <div className="py-1">
          {badge ? (
            <Badge variant={badge === 'In-group' ? 'success' : 'brand'}>{badge}</Badge>
          ) : (
            <span className="text-muted text-xs italic">—</span>
          )}
        </div>
      ) : readOnlyStyle ? (
        // Display-only mode (e.g., Subsidiary at Transaction — locked จาก MA, ไม่มีปุ่ม picker)
        <div className="flex items-center gap-2 px-2 py-1.5 rounded bg-soft/40 border border-dashed border-line/60">
          <span className="flex-1 text-sm">
            {value?.name ? (
              <span className="font-medium">{value.name}</span>
            ) : (
              <span className="text-muted italic text-xs">— ไม่ระบุ —</span>
            )}
          </span>
          <span className="text-[10px] text-muted">🔒</span>
        </div>
      ) : (
        <div className={`flex items-center gap-2 rounded border ${editable ? 'border-line bg-white' : 'border-line bg-soft'} px-2 py-1.5`}>
          <span className="flex-1 text-sm">
            {value?.name ? (
              <>
                <span className="font-mono text-xs text-muted">{value.code}</span>
                <span className="ml-2">{value.name}</span>
              </>
            ) : (
              <span className="text-muted italic">— ไม่ระบุ —</span>
            )}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {editable && onClear && value?.name && (
              <button type="button" onClick={onClear} title="ล้างค่า (ไม่ระบุ)"
                className="p-1 rounded text-muted hover:text-red-500 hover:bg-gray-100">
                <X size={14} />
              </button>
            )}
            {editable && onPick && (
              <button type="button" onClick={onPick} title="ค้นหา"
                className="p-1 rounded text-muted hover:text-brand hover:bg-gray-100">
                <Search size={14} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
