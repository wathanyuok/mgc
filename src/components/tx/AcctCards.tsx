import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useReadOnly } from '@/lib/readonly';

// Searchable GL combobox — click shows the full list (pick a new value directly,
// no need to clear first); typing filters. Dropdown rendered via Portal at
// document.body so it escapes parent overflow/stacking contexts (Tabs, Cards, etc.).
export function GLCombo({ value, options, disabled, onChange }: {
  value: string; options: string[]; disabled: boolean; onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [pos, setPos] = useState<{ top: number; left: number; width: number; dropUp: boolean } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const shown = useMemo(() => {
    const s = text.trim().toLowerCase();
    const noFilter = !s || text === value;
    const list = noFilter ? options : options.filter((o) => o.toLowerCase().includes(s));
    return list.slice(0, 300);
  }, [text, value, options]);

  // Compute portal position relative to viewport (fixed)
  const recompute = () => {
    if (!inputRef.current) return;
    const r = inputRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom;
    const dropUp = spaceBelow < 260 && r.top > 260;
    setPos({
      top: dropUp ? r.top - 4 : r.bottom + 4,
      left: r.left,
      width: r.width,
      dropUp,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    recompute();
    const onScroll = () => recompute();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open]);

  useEffect(() => {
    const h = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target)) return;
      if (listRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  return (
    <div ref={wrapRef} className="relative flex-1">
      <input maxLength={200}
        ref={inputRef}
        className="input text-xs w-full"
        disabled={disabled}
        value={open ? text : value}
        placeholder="ค้นหารหัส/ชื่อบัญชี…"
        onFocus={(e) => {
          if (disabled) return;
          setText(value); setOpen(true); e.target.select();
        }}
        onChange={(e) => { setText(e.target.value); setOpen(true); }}
      />
      {open && shown.length > 0 && pos && createPortal(
        <ul
          ref={listRef}
          style={{
            position: 'fixed',
            top: pos.dropUp ? undefined : pos.top,
            bottom: pos.dropUp ? window.innerHeight - pos.top : undefined,
            left: pos.left,
            width: pos.width,
          }}
          className="z-[9999] max-h-60 overflow-auto bg-white border border-line rounded-lg shadow-lg text-xs"
        >
          {shown.map((o) => (
            <li
              key={o}
              className={`px-2 py-1 hover:bg-blue-50 cursor-pointer truncate ${o === value ? 'bg-blue-50 font-medium' : ''}`}
              onMouseDown={() => { onChange(o); setText(o); setOpen(false); }}
            >
              {o}
            </li>
          ))}
        </ul>,
        document.body
      )}
    </div>
  );
}

export const ACCT_TYPES = [
  'CASH / BANK ACCOUNT',
  'INTEREST ACCOUNT',
  'INTEREST EXPENSE ACCOUNT',
  'NOTE PAYABLE ACCOUNT',
  'ACCRUED INTEREST ACCOUNT',
  'INVENTORY FLOOR PLAN ACCOUNT',
  'INVENTORY ACCOUNT',
  'AP CAR ACCOUNT',
  'AR CAR ACCOUNT',
  'FEE ACCOUNT',
  'FEE EXPENSE ACCOUNT',
  'FEE INCOME ACCOUNT',
  'PREPAID ACCOUNT',
  'FX GAIN ACCOUNT',
  'FX LOSS ACCOUNT',
  'UNREALIZED GAIN/LOSS ACCOUNT',
  'CHARGE ACCOUNT',
  'RIGHT-OF-USE ASSET',
  'DOWN PAYMENT',
  'DEFERRED INTEREST',
  'UNDUE INPUT VAT',
  'LEASE LIABILITY',
  'CURRENT PORTION OF LEASE LIABILITY',
  'CURRENT PORTION OF DEFERRED INTEREST',
  'RENTAL EXPENSES CONTRA',
  'GAIN(LOSS) ON MODIFICATION',
  'ROU ASSETS WRITE-DOWN',
  'GAIN/LOSS ON LEASE CONTRACT',
  'SUSPENSE - ROU',
  'SUSPENSE - VEHICLE',
  'AP LEASE ACCOUNT',
  'DEPRECIATION EXPENSE - ROU',
  'ACCUMULATED DEPRECIATION - ROU',
  'OTHER ACCOUNT',
];

// คำอธิบายไทยของแต่ละบทบาทบัญชี — แสดงต่อท้ายในดรอปดาวน์ให้ผู้ใช้เข้าใจ
// (ค่าที่เก็บใน DB ยังเป็นชื่อบทบาทภาษาอังกฤษเดิม เปลี่ยนแค่ข้อความที่แสดง)
export const ACCT_TYPE_TH: Record<string, string> = {
  'CASH / BANK ACCOUNT': 'เงินสด/ธนาคาร',
  'INTEREST ACCOUNT': 'ดอกเบี้ย',
  'INTEREST EXPENSE ACCOUNT': 'ดอกเบี้ยจ่าย',
  'NOTE PAYABLE ACCOUNT': 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน',
  'ACCRUED INTEREST ACCOUNT': 'ดอกเบี้ยค้างจ่าย-สถาบันการเงิน',
  'INVENTORY FLOOR PLAN ACCOUNT': 'สินค้าคงเหลือ-Floor Plan',
  'INVENTORY ACCOUNT': 'สินค้าคงเหลือ-ยานพาหนะ',
  'AP CAR ACCOUNT': 'เจ้าหนี้ค่ารถ',
  'AR CAR ACCOUNT': 'ลูกหนี้ค่ารถ',
  'FEE ACCOUNT': 'ค่าธรรมเนียม',
  'FEE EXPENSE ACCOUNT': 'ค่าธรรมเนียมธนาคาร',
  'FEE INCOME ACCOUNT': 'รายได้-ค่าธรรมเนียม',
  'PREPAID ACCOUNT': 'ค่าใช้จ่ายจ่ายล่วงหน้า-ค่าธรรมเนียม',
  'FX GAIN ACCOUNT': 'กำไรจากอัตราแลกเปลี่ยน',
  'FX LOSS ACCOUNT': 'ขาดทุนจากอัตราแลกเปลี่ยน',
  'UNREALIZED GAIN/LOSS ACCOUNT': 'กำไร/ขาดทุนที่ยังไม่เกิดขึ้นจริง',
  'CHARGE ACCOUNT': 'ค่าใช้จ่าย/ค่าธรรมเนียม',
  'RIGHT-OF-USE ASSET': 'สินทรัพย์สิทธิการใช้ (ROU)',
  'DOWN PAYMENT': 'เงินดาวน์',
  'DEFERRED INTEREST': 'ดอกเบี้ยรอตัดบัญชี',
  'UNDUE INPUT VAT': 'ภาษีซื้อรอเรียกคืน',
  'LEASE LIABILITY': 'หนี้สินตามสัญญาเช่า',
  'CURRENT PORTION OF LEASE LIABILITY': 'หนี้สินตามสัญญาเช่า-ส่วนถึงกำหนดใน 1 ปี',
  'CURRENT PORTION OF DEFERRED INTEREST': 'ดอกเบี้ยรอตัดบัญชี-ส่วนถึงกำหนดใน 1 ปี',
  'RENTAL EXPENSES CONTRA': 'ค่าเช่าจ่าย (บัญชีปรับ)',
  'GAIN(LOSS) ON MODIFICATION': 'กำไร/ขาดทุนจากการแก้ไขสัญญา',
  'ROU ASSETS WRITE-DOWN': 'การด้อยค่าสินทรัพย์สิทธิการใช้',
  'GAIN/LOSS ON LEASE CONTRACT': 'กำไร/ขาดทุนจากสัญญาเช่า',
  'SUSPENSE - ROU': 'บัญชีพัก-สิทธิการใช้',
  'SUSPENSE - VEHICLE': 'บัญชีพัก-ยานพาหนะ',
  'AP LEASE ACCOUNT': 'เจ้าหนี้สัญญาเช่า',
  'DEPRECIATION EXPENSE - ROU': 'ค่าเสื่อมราคา-สิทธิการใช้',
  'ACCUMULATED DEPRECIATION - ROU': 'ค่าเสื่อมราคาสะสม-สิทธิการใช้',
  'OTHER ACCOUNT': 'บัญชีอื่นๆ',
};

export const GL_ACCOUNTS = [
  '100000 Cheque Account',
  // Asset — Prepaid / ROU
  '1193 Prepaid Expenses - L/G, B/G',
  '1194 Prepaid Expenses - Other',
  '1240100 Right-of-Use Asset',
  // Liability — Borrowings & accruals
  '2142101 เงินกู้ยืมระยะสั้นสถาบันการเงิน',
  '2142102 เงินกู้ยืมระยะยาวสถาบันการเงิน',
  '2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน',
  '2195100 Forward Contract',
  '2240100 Lease Liability',
  // Revenue
  '4112101 รายได้-ค่าธรรมเนียม',
  '4112102 รายได้-FX Gain',
  // Modification / Termination
  '540001 Gain/Loss on Modification',
  '550001 Gain/Loss on Terminate Contract',
  // Expense — Fee
  '5511101 ค่าธรรมเนียมธนาคาร',
  '5512201 ค่าธรรมเนียมจ่าย',
  // Expense — Interest
  '5512101 ดอกเบี้ยจ่าย-เงินเบิกเกินบัญชี',
  '5512102 ดอกเบี้ยจ่าย-ตั๋วสัญญาใช้เงิน',
  '5512103 ดอกเบี้ยจ่าย-เงินกู้ยืมระยะสั้น',
  '5512105 ดอกเบี้ยจ่าย-Floor Plan',
  '5512301 ขาดทุน-FX Loss',
  // Lease-specific
  '560001 ROU Write-down',
  '610000 Lease Interest Expense',
  '642000 RENTAL EXPENSE-CONTRA',
  // Misc
  '7100022 Unrealized Gain/Loss',
  'Suspense Vehicle',
];

export interface AcctCard {
  id: string;
  type?: string; // หน้าที่ของบัญชีนี้ — ตัวลงบัญชีใช้ค่านี้เลือกบัญชีให้แต่ละบรรทัด JE
  gl: string; // "code name" — selected from Chart of Accounts master (gl_accounts)
}

export function newAcctCard(): AcctCard {
  return { id: crypto.randomUUID(), gl: '' };
}

/**
 * Load GL accounts from the COA master (gl_accounts); fall back to the built-in list.
 * company: รหัสบริษัทคู่สัญญา (= SUBSIDIARY) → กรองตามบริษัทเสมอ
 *   • เลือกบริษัทแล้ว → บัญชีของบริษัทนั้น + บัญชีกลาง ('All'/NULL)
 *   • ยังไม่เลือก (ว่าง) → เฉพาะบัญชีกลาง ('All'/NULL) เท่านั้น — ไม่โชว์บัญชีบริษัทอื่น
 *
 * หมายเหตุ: field company ใน COA ไม่ได้สะอาดเป็นรหัสเดี่ยว — มีทั้ง
 *   • ใช้ร่วมหลายบริษัท เก็บเป็น list คั่น comma ("MCR,MDS", "XMT, XMP")
 *   • ตัวพิมพ์ไม่ตรง master ("I24" vs "i24")
 * จึง "ดึงมาทั้งหมดครั้งเดียว" แล้วกรองฝั่ง client — แยก comma + เทียบแบบไม่สนตัวพิมพ์
 * (match เป๊ะใน DB เอาไม่อยู่ เพราะ eq ไม่ติด list และ case-sensitive)
 */
// allCompanies: ข้ามการกรองตามบริษัท — คืนทุกบัญชีในผัง (ใช้ในแท็บ Accounting
// ที่กรองด้วยหมวดรหัสเอง · บัญชีเฉพาะบริษัท เช่น ธนาคาร จะเห็นครบทุกบริษัท)
export function useGLOptions(company?: string | null, opts?: { allCompanies?: boolean }): string[] {
  const co = (company ?? '').trim().toUpperCase();
  const allCompanies = !!opts?.allCompanies;
  const { data } = useQuery({
    queryKey: ['gl-accounts-all'],
    queryFn: async () => {
      // PostgREST คืนแค่ 1,000 แถว/คำขอ · ผังบัญชี ~1,662 รหัส → ต้องไล่ดึงเป็นหน้าๆ
      // ไม่งั้นรหัสที่เรียงท้าย (5xxx ดอกเบี้ยจ่าย ฯลฯ) จะหายจาก dropdown
      const PAGE = 1000;
      let all: { code: string; name: string; company: string | null }[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from('gl_accounts')
          .select('code, name, company')
          .eq('inactive', false)
          .order('code')
          .range(from, from + PAGE - 1);
        if (error) throw error;
        all = all.concat((data ?? []) as typeof all);
        if (!data || data.length < PAGE) break;
      }
      return all;
    },
    staleTime: 5 * 60 * 1000,
  });

  return useMemo(() => {
    // ผังบัญชีว่าง (ยังไม่ได้นำเข้า/sync) → ไม่มีบัญชีให้เลือกในสัญญาใหม่
    // (ค่าที่สัญญาเก่าเลือกไว้ยังแสดงได้ เพราะ GLCombo โชว์ค่าที่เก็บไว้ตรงๆ)
    if (!data || data.length === 0) return [];
    const out = data
      .filter((r) => {
        if (allCompanies) return true;       // ทุกบริษัท (กรองหมวดเองภายหลัง)
        // แยก company เป็น token (รองรับใช้ร่วมหลายบริษัท) + normalize ตัวพิมพ์
        const toks = (r.company ?? '')
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean);
        const isCentral = toks.length === 0 || toks.includes('ALL');
        if (isCentral) return true;          // บัญชีกลาง — เห็นทุกบริษัท
        return co ? toks.includes(co) : false; // บัญชีเฉพาะ — เฉพาะเมื่อเลือกบริษัทนั้น
      })
      .map((r) => `${r.code} ${r.name}`);
    // กรองตามบริษัทแล้วไม่เหลือ → ไม่ fallback (ไม่ยัดบัญชีที่ไม่อยู่ในผังจริง)
    return out;
  }, [data, co, allCompanies]);
}

/**
 * รายการผังบัญชีของสัญญา
 * แต่ละใบ = "ใช้บัญชีไหนกับรายการอะไร" — เลือกหน้าที่ของบัญชีก่อน แล้วจึงเลือกรหัสบัญชี
 * ตัวลงบัญชีของแต่ละโมดูลจะหยิบไปใช้ตามหน้าที่ที่เลือกไว้
 * ส่ง types เข้ามาเพื่อจำกัดให้เหลือเฉพาะหน้าที่ที่โมดูลนั้นใช้จริง
 */
export function AcctCards({ accounts, onChange, types = ACCT_TYPES, company }: {
  accounts: AcctCard[];
  onChange: (n: AcctCard[]) => void;
  types?: readonly string[];
  // รหัสบริษัทคู่สัญญา (= SUBSIDIARY) — กรองผังบัญชีให้เหลือบริษัทนั้น + บัญชีกลาง
  company?: string | null;
}) {
  const ro = useReadOnly();
  const glOptions = useGLOptions(company);
  return (
    <div>
      {accounts.length === 0 && (
        <div className="text-center text-muted py-6">ยังไม่มี Account — กด "+ Add Account"</div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {accounts.map((a, i) => (
          <div key={a.id} className="border border-line rounded p-3 bg-soft">
            <div className="flex items-center gap-2">
              <select
                className="input text-xs flex-1"
                disabled={ro}
                value={a.type ?? ''}
                onChange={(e) => onChange(accounts.map((x, j) => j === i ? { ...x, type: e.target.value } : x))}
              >
                <option value="">— ใช้กับรายการอะไร —</option>
                {types.map((t) => (
                  <option key={t} value={t}>
                    {ACCT_TYPE_TH[t] ? `${t} — ${ACCT_TYPE_TH[t]}` : t}
                  </option>
                ))}
              </select>
              <button type="button" disabled={ro} hidden={ro} onClick={() => onChange(accounts.filter((_, j) => j !== i))} className="text-danger hover:underline text-xs flex items-center">
                <X className="w-3 h-3" />
              </button>
            </div>
            <div className="flex mt-2">
              <GLCombo
                value={a.gl}
                options={glOptions}
                disabled={ro}
                onChange={(v) => onChange(accounts.map((x, j) => j === i ? { ...x, gl: v } : x))}
              />
            </div>
          </div>
        ))}
      </div>
      {!ro && (
        <Button variant="primary" size="sm" className="mt-3" onClick={() => onChange([...accounts, newAcctCard()])}>
          <Plus className="w-4 h-4" /> Add Account
        </Button>
      )}
    </div>
  );
}
