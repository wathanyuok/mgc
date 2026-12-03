import { useState, useEffect, useRef } from 'react';
import { Plus, X } from 'lucide-react';
import { Button, Input, NumInput, Select , FieldLabel} from '@/components/ui';
import { useReadOnly } from '@/lib/readonly';

export const RATE_TYPES = ['Fixed', 'MLR', 'MMR', 'MOR', 'MRR'] as const;
export const FEE_TYPES = ['Fixed', 'Percentage', 'Tiered'] as const;

export interface RateCard {
  id: string;
  type: string;
  rate: number;
  condition: number; // margin/spread
  overlimit: number;
  start_date: string | null;
}

export function newRateCard(variant: RateCardsVariant = 'interest'): RateCard {
  return {
    id: crypto.randomUUID(),
    type: variant === 'fee' ? 'Fixed' : 'MLR',
    rate: 0,
    condition: 0,
    overlimit: 0,
    start_date: null,
  };
}

export function effectiveRate(c: RateCard): number {
  return (c.rate || 0) + (c.condition || 0);
}

/** วันที่ที่ซ้ำกันในหลาย rate card (ignore ค่าว่าง) — ตัวเลือกอัตราไล่ตามเวลาคีย์ด้วย start_date
 *  ถ้าซ้ำวันเดียวกันจะกำกวมว่าจะใช้ใบไหน จึงถือเป็น error */
export function duplicateStartDates(rates: RateCard[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const r of rates) {
    const d = r.start_date;
    if (!d) continue;
    if (seen.has(d)) dup.add(d);
    seen.add(d);
  }
  return [...dup];
}

/** ข้อความ error เมื่อมี rate card วันที่ซ้ำ — ใช้บล็อกตอน Save (คืน null ถ้าไม่ซ้ำ) */
export function rateCardDupStartError(rates: RateCard[], label = 'อัตราดอกเบี้ย'): string | null {
  const dup = duplicateStartDates(rates);
  if (dup.length === 0) return null;
  const shown = dup.map((iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; });
  return `${label}: มีมากกว่า 1 รายการที่วันเริ่มเดียวกัน (${shown.join(', ')}) — ระบบจะไม่รู้ว่าใช้อัตราใบไหน · ลบใบซ้ำ หรือแก้วันให้ต่างกัน`;
}

export type RateCardsVariant = 'interest' | 'fee';

const VARIANT_LABELS = {
  interest: {
    cardTitle: 'Interest Rate',
    type: 'INTEREST TYPE',
    rate: 'INTEREST RATE (%)',
    condition: 'MARGIN (%)',
    overlimit: 'OVERLIMIT / CLEAN OVERDRAW (%)',
    startDate: 'INTEREST START DATE',
    addBtn: 'Add Interest Rate',
    emptyMsg: 'ยังไม่มี Interest Rate — กด "+ Add Interest Rate"',
  },
  fee: {
    cardTitle: 'Fee Rate',
    type: 'FEE TYPE',
    rate: 'FEE RATE (%)',
    condition: 'FEE RATE CONDITION (%)',
    overlimit: 'OVERLIMIT / OVER FEE (%)',
    startDate: 'FEE START DATE',
    addBtn: 'Add Fee Rate',
    emptyMsg: 'ยังไม่มี Fee Rate — กด "+ Add Fee Rate"',
  },
};

export function RateCards({
  rates,
  onChange,
  variant = 'interest',
  baseRateLookup,
  showOverlimit = true,
}: {
  rates: RateCard[];
  onChange: (n: RateCard[]) => void;
  variant?: RateCardsVariant;
 /** Optional: resolve base rate from the Interest Rate master for floating types.
 * When provided, selecting a floating type (MLR/MOR/MRR/MMR) or changing its
 * start date auto-fills `rate` from the master (still editable). */
  baseRateLookup?: (type: string, startDate: string | null) => { base_rate: number; margin: number } | null;
  /** Hide OVERLIMIT / CLEAN OVERDRAW field — used in modules that don't have
   * overdraft semantics (e.g. PN, Loan, FP). Defaults to true (shown). */
  showOverlimit?: boolean;
}) {
  const L = VARIANT_LABELS[variant];
  const typeOptions = variant === 'fee' ? FEE_TYPES : RATE_TYPES;
  const isFee = variant === 'fee';
  const ro = useReadOnly();
  const [touchedDates, setTouchedDates] = useState<Set<string>>(new Set());

  // Apply master base rate to a card when its type/start-date changes (interest variant only).
  // base_rate → rate (INTEREST RATE), margin → condition (INTEREST RATE CONDITION) —
  // margin กับ condition คือ field เดียวกัน (ส่วนต่างจาก base rate) · effective = rate + condition
  const withMasterRate = (card: RateCard): RateCard => {
    if (isFee || !baseRateLookup) return card;
    const hit = baseRateLookup(card.type, card.start_date);
    // master ให้แค่ BASE RATE (→ rate) · MARGIN เป็นค่าต่อดีลที่กรอกเองบนการ์ด จึงไม่ทับ condition
    return hit == null ? card : { ...card, rate: hit.base_rate };
  };

  // ดึง rate จาก master ตอนเปิดสัญญาด้วย (ครั้งเดียว) — ไม่ใช่แค่ตอนเปลี่ยน type/วันที่
  // floating card ที่บันทึกไว้จะ sync ตามอัตราล่าสุดใน master (เช่น เลือก MOR แล้ว master BAY
  // Active = 2.3333 → การ์ดอัปเดตเป็น 2.3333 แทนค่าเก่าที่ค้างอยู่) · หลัง sync แก้เองต่อได้
  const didInitFromMaster = useRef(false);
  useEffect(() => {
    if (isFee || ro || !baseRateLookup || didInitFromMaster.current || rates.length === 0) return;
    // รอจน master โหลดเสร็จ (มีอย่างน้อย 1 การ์ดที่ resolve อัตราได้) แล้วค่อย sync ครั้งเดียว
    const resolvable = rates.some((c) => baseRateLookup(c.type, c.start_date) != null);
    if (!resolvable) return;
    didInitFromMaster.current = true;
    let changed = false;
    const next = rates.map((c) => {
      const hit = baseRateLookup(c.type, c.start_date);
      if (hit && c.rate !== hit.base_rate) {
        changed = true;
        return { ...c, rate: hit.base_rate };  // sync แค่ BASE RATE · MARGIN (condition) คงค่าที่กรอกเอง
      }
      return c;
    });
    if (changed) onChange(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseRateLookup, rates, isFee]);

  const dupDates = duplicateStartDates(rates);
  // ISO (YYYY-MM-DD) → DD/MM/YYYY ให้ตรงกับทั้งระบบ (แปลงตรงจาก string กัน timezone เพี้ยน)
  const fmtIso = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };

  return (
    <div>
      {rates.length === 0 && <div className="text-center text-muted py-6">{L.emptyMsg}</div>}
      {dupDates.length > 0 && (
        <div className="mb-3 rounded border border-danger bg-red-50 text-danger px-3 py-2 text-xs">
          ⚠ มี {L.cardTitle} มากกว่า 1 รายการที่วันเริ่มเดียวกัน ({dupDates.map(fmtIso).join(', ')})
        </div>
      )}
      <div className="space-y-4">
        {rates.map((r, i) => (
          <div key={r.id} className="border border-line rounded p-4 bg-soft">
            <div className="flex justify-between items-center mb-3">
              <div className="text-sm font-semibold text-brand">
                {L.cardTitle} #{i + 1}
              </div>
              {!ro && (
                <button
                  type="button"
                  onClick={() => onChange(rates.filter((_, j) => j !== i))}
                  className="text-danger hover:underline text-xs flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" /> Remove
                </button>
              )}
            </div>

            {isFee ? (
              /* ─── FEE variant: only 3 fields per HTML ─── */
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3">
                <div>
                  <FieldLabel required>{L.type}</FieldLabel>
                  <Select
                    value={r.type}
                    onChange={(e) => onChange(rates.map((x, j) => (j === i ? withMasterRate({ ...x, type: e.target.value }) : x)))}
                  >
                    {typeOptions.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </Select>
                </div>
                <div>
                  <FieldLabel required>{L.rate}</FieldLabel>
                  <Input
                    type="number"
                    step="0.0001"
                    value={r.rate}
                    onChange={(e) =>
                      onChange(rates.map((x, j) => (j === i ? { ...x, rate: parseFloat(e.target.value) || 0 } : x)))
                    }
                    placeholder="1.50"
                  />
                </div>
                <div className="md:col-span-2">
                  <FieldLabel>{L.condition}</FieldLabel>
                  <Input
                    type="number"
                    step="0.0001"
                    value={r.condition}
                    onChange={(e) =>
                      onChange(rates.map((x, j) => (j === i ? { ...x, condition: parseFloat(e.target.value) || 0 } : x)))
                    }
                    placeholder="1.50"
                  />
                </div>
              </div>
            ) : (
              /* ─── INTEREST variant: full 5 fields + effective pill ─── */
              <div className="grid grid-cols-1 md:grid-cols-3 gap-x-4 gap-y-3">
                <div className="space-y-3">
                  <div>
                    <FieldLabel required>{L.type}</FieldLabel>
                    <Select
                      value={r.type}
                      onChange={(e) => onChange(rates.map((x, j) => (j === i ? withMasterRate({ ...x, type: e.target.value }) : x)))}
                    >
                      {typeOptions.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <FieldLabel>{L.condition}</FieldLabel>
                    <NumInput
                      allowNegative
                      step="0.0001"
                      value={r.condition}
                      onChange={(v) => onChange(rates.map((x, j) => (j === i ? { ...x, condition: v } : x)))}
                      placeholder="-1.55"
                    />
                  </div>
                </div>
                <div className="space-y-3">
                  <div>
                    <FieldLabel required>{L.rate}</FieldLabel>
                    <Input
                      type="number"
                      step="0.0001"
                      value={r.rate}
                      onChange={(e) =>
                        onChange(rates.map((x, j) => (j === i ? { ...x, rate: parseFloat(e.target.value) || 0 } : x)))
                      }
                      placeholder="5.6000"
                    />
                  </div>
                  {showOverlimit && (
                    <div>
                      <FieldLabel>{L.overlimit}</FieldLabel>
                      <Input
                        type="number"
                        step="0.0001"
                        value={r.overlimit}
                        onChange={(e) =>
                          onChange(rates.map((x, j) => (j === i ? { ...x, overlimit: parseFloat(e.target.value) || 0 } : x)))
                        }
                      />
                    </div>
                  )}
                </div>
                <div className="space-y-3">
                  <div>
                    <FieldLabel required>{L.startDate}</FieldLabel>
                    <Input
                      type="date"
                      value={r.start_date ?? ''}
                      onChange={(e) =>
                        onChange(rates.map((x, j) => (j === i ? withMasterRate({ ...x, start_date: e.target.value || null }) : x)))
                      }
                      onBlur={() => setTouchedDates((s) => new Set(s).add(r.id))}
                      className={(!r.start_date && touchedDates.has(r.id)) || (r.start_date && dupDates.includes(r.start_date)) ? 'border-danger' : ''}
                    />
                    {!r.start_date && touchedDates.has(r.id) && (
                      <p className="text-[10px] text-danger mt-0.5">⚠ ต้องระบุ — สำคัญต่อ audit + multi-rate calc</p>
                    )}
                    {r.start_date && dupDates.includes(r.start_date) && (
                      <p className="text-[10px] text-danger mt-0.5">⚠ วันเริ่มซ้ำกับรายการอื่น</p>
                    )}
                  </div>
                  {/* EFFECTIVE RATE (auto) = INTEREST RATE + MARGIN — ย้ายมาจาก Master Interest Rate */}
                  <div>
                    <FieldLabel tipKey="EFFECTIVE RATE">EFFECTIVE RATE (auto)</FieldLabel>
                    <Input
                      readOnly
                      value={`${effectiveRate(r).toFixed(4)}%`}
                      className="bg-gray-50 text-right tabular-nums font-semibold text-brand"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      {!ro && (
        <Button
          variant="primary"
          size="sm"
          className="mt-3"
          onClick={() => onChange([...rates, withMasterRate(newRateCard(variant))])}
        >
          <Plus className="w-4 h-4" /> {L.addBtn}
        </Button>
      )}
    </div>
  );
}
