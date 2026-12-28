import { useState } from 'react';
import { AlertTriangle, Plus, X, Search } from 'lucide-react';
import { Button, Input, Select, FieldLabel, NumInput } from '@/components/ui';
import { useReadOnly } from '@/lib/readonly';
import { LookupFAModal } from '@/components/shared/LookupFAModal';
import { collateralToFAType, type FixedAsset } from '@/lib/fa-lookup';

export type CollateralType = 'none' | 'realestate' | 'vehicle' | 'deposit' | 'business' | 'other';

export const COL_TYPE_OPTIONS: [CollateralType, string][] = [
  ['none', '-- ไม่มี --'],
  ['realestate', 'ที่ดิน/อสังหาริมทรัพย์'],
  ['vehicle', 'ยานพาหนะ'],
  ['deposit', 'เงินฝากธนาคาร'],
  ['business', 'หลักประกันทางธุรกิจ'],
  ['other', 'อื่น ๆ'],
];

interface FieldDef {
  key: string;
  label: string;
  type: 'text' | 'num' | 'date';
  req?: boolean;
  suffix?: string;      // ต่อท้ายช่องตัวเลข เช่น '%'
  unitKey?: string;     // key เก็บหน่วย (dropdown ข้างช่องตัวเลข)
  units?: string[];     // ตัวเลือกหน่วย เช่น พื้นที่
}

// หน่วยพื้นที่ (งาน 2 · realestate)
const AREA_UNITS = ['ตร.ม.', 'ไร่', 'งาน', 'ตร.ว.'];

export const COLLATERAL_FIELDS: Record<CollateralType, FieldDef[]> = {
  none: [],
  realestate: [
    { key: 'asset_no', label: 'NS FA ASSET NO', type: 'text' },
    { key: 'desc', label: 'COLLATERAL DESCRIPTION', type: 'text' },
    { key: 'doc_no', label: 'DOCUMENT NO', type: 'text', req: true },
    { key: 'location', label: 'LOCATION', type: 'text' },
    { key: 'value', label: 'VALUE', type: 'num' },
    { key: 'appraisal', label: 'APPRAISAL VALUE', type: 'num', req: true },
    { key: 'appr_date', label: 'APPRAISAL DATE', type: 'date', req: true },
    { key: 'mortgage_limit', label: 'MORTGAGE LIMIT', type: 'num' },
    // งาน 2 — ค้ำบางส่วนของที่ดิน (เช่น 10 ไร่ ใช้ค้ำ 5 ไร่ = 50% · มูลค่าค้ำ = VALUE × 50%)
    { key: 'usage_percent', label: '% ที่ใช้ค้ำ · USAGE PERCENT', type: 'num', suffix: '%' },
    { key: 'area_total', label: 'พื้นที่ทั้งหมด · AREA TOTAL', type: 'num', unitKey: 'area_total_unit', units: AREA_UNITS },
    { key: 'area_used', label: 'พื้นที่ที่ใช้ค้ำ · AREA USED', type: 'num', unitKey: 'area_used_unit', units: AREA_UNITS },
  ],
  vehicle: [
    { key: 'asset_no', label: 'NS FA ASSET NO', type: 'text' },
    { key: 'desc', label: 'COLLATERAL DESCRIPTION', type: 'text' },
    { key: 'chassis_no', label: 'CHASSIS NO', type: 'text' },  // ไม่บังคับ — FA Master ไม่ส่ง chassis มา (มติ 30 ก.ย.) กรอกเองได้
    { key: 'vreg', label: 'VEHICLE REG NO', type: 'text' },
    { key: 'vmodel', label: 'MODEL / YEAR', type: 'text' },
    { key: 'value', label: 'VALUE', type: 'num' },
    { key: 'appraisal', label: 'APPRAISAL VALUE', type: 'num', req: true },
    { key: 'appr_date', label: 'APPRAISAL DATE', type: 'date', req: true },
    { key: 'pledge', label: 'PLEDGE AMOUNT', type: 'num' },
  ],
  deposit: [
    { key: 'desc', label: 'COLLATERAL DESCRIPTION', type: 'text' },
    { key: 'bank', label: 'BANK', type: 'text', req: true },
    { key: 'acct_no', label: 'ACCOUNT NO', type: 'text', req: true },
    { key: 'acct_name', label: 'ACCOUNT NAME', type: 'text' },
    { key: 'deposit_amt', label: 'DEPOSIT AMOUNT', type: 'num' },
    { key: 'pledge_amt', label: 'PLEDGE AMOUNT', type: 'num', req: true },
  ],
  business: [
    { key: 'asset_no', label: 'NS FA ASSET NO', type: 'text' },
    { key: 'desc', label: 'COLLATERAL DESCRIPTION', type: 'text', req: true },
    { key: 'reg_no', label: 'REGISTRATION NO', type: 'text' },
    { key: 'value', label: 'VALUE', type: 'num' },
    { key: 'appraisal', label: 'APPRAISAL VALUE', type: 'num', req: true },
    { key: 'appr_date', label: 'APPRAISAL DATE', type: 'date', req: true },
    { key: 'reg_limit', label: 'REGISTERED LIMIT', type: 'num' },
  ],
  other: [
    { key: 'asset_no', label: 'NS FA ASSET NO', type: 'text' },
    { key: 'desc', label: 'DESCRIPTION', type: 'text', req: true },
    { key: 'value', label: 'VALUE', type: 'num' },
    { key: 'appraisal', label: 'APPRAISAL VALUE', type: 'num', req: true },
    { key: 'appr_date', label: 'APPRAISAL DATE', type: 'date', req: true },
    { key: 'secured_limit', label: 'SECURED LIMIT', type: 'num' },
  ],
};

const VALUE_INFO: Partial<Record<CollateralType, { source: string; frequency: string }>> = {
  deposit: { source: 'Deposit Master', frequency: 'Real-time · ดอกเบี้ยทบรายวัน + ฝาก/ถอน' },
  vehicle: { source: 'FA Master (Chassis Register)', frequency: 'Event-based · เมื่อขายรถออกจาก stock' },
  realestate: { source: 'FA (Book Value) + External Appraiser', frequency: 'Periodic · Revaluation ทุก 1-3 ปี' },
  business: { source: 'FA / AR / Inventory', frequency: 'Monthly · Depreciation + AR aging' },
};

export interface Collateral {
  id: string;
  type: CollateralType;
  fields: Record<string, any>;
}

export function newCollateral(type: CollateralType = 'realestate'): Collateral {
  return { id: crypto.randomUUID(), type, fields: {} };
}

export function CollateralCards({
  items,
  onChange,
}: {
  items: Collateral[];
  onChange: (n: Collateral[]) => void;
}) {
  const ro = useReadOnly();
  const [lookupIndex, setLookupIndex] = useState<number | null>(null);

  // Apply selected FA to a collateral row — fill asset_no + reasonable defaults
  const applyFA = (idx: number, fa: FixedAsset) => {
    onChange(
      items.map((x, j) => {
        if (j !== idx) return x;
        const next: Collateral = { ...x, fields: { ...x.fields } };
        next.fields.asset_no = fa.asset_no;
        next.fields.value = fa.book_value;
        if (fa.description) next.fields.desc = fa.description; // ทุก type มีช่อง desc — ดึงคำอธิบายจาก NetSuite FA มาแสดง
        if (fa.location) next.fields.location = fa.location;
        if (fa.appraisal_value) next.fields.appraisal = fa.appraisal_value;
        if (fa.appraisal_date) next.fields.appr_date = fa.appraisal_date;
        if (x.type === 'realestate' && fa.doc_no) next.fields.doc_no = fa.doc_no;
        if (x.type === 'vehicle') {
          if (fa.vreg) next.fields.vreg = fa.vreg;
          if (fa.vmodel) next.fields.vmodel = fa.vmodel;
          if (fa.chassis_no) next.fields.chassis_no = fa.chassis_no;
        }
        // Track linked FA source for conflict check + audit
        next.fields._source = 'fa_linked';
        if (x.type === 'business') {
          if (fa.registration_no) next.fields.reg_no = fa.registration_no;
        }
        return next;
      }),
    );
  };
  return (
    <div>
      {items.length === 0 && (
        <div className="text-center text-muted py-6">ยังไม่มี Collateral — กด "+ Add Collateral"</div>
      )}
      <div className="space-y-4">
        {items.map((c, i) => {
          // AC-NTF-002 — Red highlight when value < appraisal × 0.9 (มูลค่าลดลง > 10%)
          const value = Number(c.fields.value ?? 0);
          const appraisal = Number(c.fields.appraisal ?? 0);
          const isDropped = appraisal > 0 && value > 0 && value < appraisal * 0.9;
          const dropPct = isDropped ? ((1 - value / appraisal) * 100).toFixed(1) : '0';

          return (
          <div
            key={c.id}
            className={`border rounded p-4 ${
              isDropped
                ? 'border-red-300 bg-red-50'
                : 'border-line bg-soft'
            }`}
          >
            <div className="flex justify-between items-center mb-3">
              <div className="flex items-center gap-2">
                <div className="text-sm font-semibold text-brand">Collateral #{i + 1}</div>
                {isDropped && (
                  <span
                    className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 bg-red-100 border border-red-300 px-2 py-0.5 rounded"
                    title={`มูลค่า ${value.toLocaleString()} ต่ำกว่าราคาประเมิน ${appraisal.toLocaleString()} (drop ${dropPct}%) — กระทบ Coverage/วงเงิน (AC-NTF-002)`}
                  >
                    <AlertTriangle className="w-3 h-3" /> Value drop {dropPct}%
                  </span>
                )}
              </div>
              {!ro && (
                <button
                  type="button"
                  onClick={() => onChange(items.filter((_, j) => j !== i))}
                  className="text-danger hover:underline text-xs flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" /> Remove
                </button>
              )}
            </div>

            <div className="mb-3">
              <FieldLabel required>COLLATERAL TYPE</FieldLabel>
              <Select
                value={c.type}
                onChange={(e) =>
                  onChange(items.map((x, j) => (j === i ? { ...x, type: e.target.value as CollateralType, fields: {} } : x)))
                }
                className="max-w-xs"
              >
                {COL_TYPE_OPTIONS.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>

            {VALUE_INFO[c.type] && (
              <div className="bg-brand-light border-l-4 border-brand text-xs text-ink px-3 py-2 rounded mb-3">
                📊 <strong>มูลค่าเปลี่ยนตามเวลา</strong> · {VALUE_INFO[c.type]!.source} · {VALUE_INFO[c.type]!.frequency}
              </div>
            )}

            {/* NetSuite FA Lookup — per MoM §5 (realestate/vehicle/business) + "อื่น ๆ" แบบ optional (ลิงก์ได้/พิมพ์เองก็ได้) */}
            {!ro && (c.type === 'realestate' || c.type === 'vehicle' || c.type === 'business' || c.type === 'other') && (
              <div className="mb-3 flex items-center gap-2 flex-wrap">
                <Button variant="outline" size="sm" onClick={() => setLookupIndex(i)} type="button">
                  <Search className="w-3.5 h-3.5" /> Lookup จาก NetSuite FA
                </Button>
                {c.fields._source === 'fa_linked' && c.fields.asset_no ? (
                  <>
                    <span className="text-xs text-success font-medium inline-flex items-center gap-1">
                      ✓ Linked to FA <code className="bg-soft px-1 py-0.5 rounded">{c.fields.asset_no}</code>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onChange(
                          items.map((x, j) =>
                            j === i
                              ? { ...x, fields: { ...x.fields, _source: 'manual', asset_no: '' } }
                              : x,
                          ),
                        )
                      }
                      className="text-xs text-danger hover:underline"
                      title="ยกเลิกการเชื่อม FA — เปลี่ยนเป็น Manual entry"
                    >
                      ✕ Unlink (พิมพ์เอง)
                    </button>
                  </>
                ) : (
                  <span className="text-xs text-muted italic">
                    หรือ พิมพ์เองได้ทุกช่อง (Manual entry — กรณีลูกค้าเอาทรัพย์สินส่วนตัวมาค้ำ)
                  </span>
                )}
              </div>
            )}

            {c.type === 'none' ? (
              <div className="italic text-muted text-sm py-3">— ไม่ได้ระบุหลักประกัน —</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(COLLATERAL_FIELDS[c.type] ?? []).map((f) => (
                  <div key={f.key}>
                    <FieldLabel required={f.req}>{f.label}</FieldLabel>
                    {f.type === 'num' ? (
                      // Input/Select เป็น MUI (width:100% ภายใน) → คุมความกว้างด้วย div ห่อ ไม่ใช่ className บน control
                      <div className="flex items-center gap-1">
                        <div className="flex-1 min-w-0">
                          <NumInput
                            value={Number(c.fields[f.key] ?? 0)}
                            onChange={(n) =>
                              onChange(
                                items.map((x, j) =>
                                  j === i ? { ...x, fields: { ...x.fields, [f.key]: n } } : x,
                                ),
                              )
                            }
                          />
                        </div>
                        {f.suffix && <span className="text-sm text-muted shrink-0">{f.suffix}</span>}
                        {f.units && f.unitKey && (
                          <div className="w-24 shrink-0">
                            <Select
                              value={c.fields[f.unitKey] ?? f.units[0]}
                              onChange={(e) =>
                                onChange(
                                  items.map((x, j) =>
                                    j === i ? { ...x, fields: { ...x.fields, [f.unitKey!]: e.target.value } } : x,
                                  ),
                                )
                              }
                            >
                              {f.units.map((u) => (
                                <option key={u} value={u}>{u}</option>
                              ))}
                            </Select>
                          </div>
                        )}
                      </div>
                    ) : f.type === 'date' ? (
                      <Input
                        type="date"
                        value={c.fields[f.key] ?? ''}
                        onChange={(e) =>
                          onChange(
                            items.map((x, j) => (j === i ? { ...x, fields: { ...x.fields, [f.key]: e.target.value } } : x)),
                          )
                        }
                      />
                    ) : (
                      <Input
                        value={c.fields[f.key] ?? ''}
                        disabled={f.key === 'asset_no'}
                        title={
                          f.key === 'asset_no'
                            ? 'เลขนี้มาจาก NetSuite FA เท่านั้น — กดปุ่ม Lookup จาก NetSuite FA เพื่อเลือก (พิมพ์เองไม่ได้)'
                            : undefined
                        }
                        onChange={(e) =>
                          onChange(
                            items.map((x, j) => (j === i ? { ...x, fields: { ...x.fields, [f.key]: e.target.value } } : x)),
                          )
                        }
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
            {c.type === 'realestate' && Number(c.fields.usage_percent ?? 0) > 0 && Number(c.fields.value ?? 0) > 0 && (
              <div className="mt-2 text-xs text-ink bg-amber-50 border border-amber-200 rounded px-2 py-1">
                มูลค่าค้ำ = VALUE × {Number(c.fields.usage_percent)}% = <strong>{(Number(c.fields.value) * Number(c.fields.usage_percent) / 100).toLocaleString()}</strong> บาท
              </div>
            )}
          </div>
          );
        })}
      </div>
      <LookupFAModal
        open={lookupIndex !== null}
        onClose={() => setLookupIndex(null)}
        onSelect={(fa) => { if (lookupIndex !== null) applyFA(lookupIndex, fa); }}
        typeFilter={lookupIndex !== null ? collateralToFAType(items[lookupIndex]?.type ?? '') : undefined}
        title="Lookup Fixed Asset (NetSuite)"
      />
      {!ro && (
        <Button variant="primary" size="sm" className="mt-3" onClick={() => onChange([...items, newCollateral()])}>
          <Plus className="w-4 h-4" /> Add Collateral
        </Button>
      )}
    </div>
  );
}
