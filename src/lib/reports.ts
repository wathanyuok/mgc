// Reports & Dashboard aggregations
// Operational: Portfolio summary, Credit Utilization, Loan Movement, Interest,
// Collateral, Maturity-within-1yr · Lease: Lease Liability / ROU Asset movement.
// All figures derive live from the transaction tables + JE — system is the source.
import { supabase } from './supabase';
import { CLOSED_STATUS_LIST, NEVER_DREW_STATUS_LIST, DRAWDOWN_TABLES, isSubContract } from './credit-limit';

// สถานะที่ถือว่าสัญญาจบแล้ว ไม่นับเป็นยอดคงค้าง — ใช้ชุดเดียวกับตอนบันทึก
//
// เดิมรายการนี้แยกไว้ที่นี่ต่างหาก แล้วเพี้ยนไป 2 จุด:
//   • มี "Modified" อยู่ด้วย — แต่สัญญาที่แก้ไขแล้วยังมีผลบังคับใช้อยู่ ยอดคงค้างจึงหายไปจากรายงาน
//   • ไม่มี "Converted" — L/C ที่แปลงเป็นทรัสต์รีซีทแล้วถูกนับซ้ำกับทรัสต์รีซีทที่เกิดใหม่
const CLOSED: readonly string[] = CLOSED_STATUS_LIST;
export const isOpen = (status: string | null | undefined) => !CLOSED.includes(String(status ?? ''));
/** วงเงินไม่หมุนเวียน: เบิกแล้วกินวงเงินถาวร นับต่อแม้ปิดสัญญาไปแล้ว */
const everDrew = (status: string | null | undefined) =>
  !(NEVER_DREW_STATUS_LIST as readonly string[]).includes(String(status ?? ''));

// "มีผลจริง (Committed)" = เปิดอยู่ + ผ่านการอนุมัติแล้ว — ตัดฉบับร่าง/รออนุมัติที่ยังไม่มีผลออก
// ใช้กับการ์ดพอร์ต (ประเภทสินเชื่อ) ที่ควรสะท้อนยอดคงค้างจริง ไม่รวม Draft/Pending ที่ยังไม่เบิก
const PRE_COMMIT = ['draft', 'pending approval', 'pending'];
export const isCommitted = (status: string | null | undefined) =>
  isOpen(status) && !PRE_COMMIT.includes(String(status ?? '').trim().toLowerCase());

const DAY = 86400000;

// One row per product line. color = brand-aligned palette for charts.
export interface ProductDef {
  key: string;
  table: string;
  amountCol: string;
  dateCol: string;
  label: string;
  route: string;
  color: string;
  modeFilter?: 'hp' | 'lease' | 'other';
}

export const PRODUCTS: ProductDef[] = [
  { key: 'loan', table: 'loans', amountCol: 'principal', dateCol: 'installment_end_date', label: 'Loan', route: '/tx/loan', color: '#2563eb' },
  { key: 'pn', table: 'promissory_notes', amountCol: 'amount', dateCol: 'maturity_date', label: 'P/N', route: '/tx/pn', color: '#0891b2' },
  { key: 'lg', table: 'letter_guarantees', amountCol: 'amount', dateCol: 'expiry_date', label: 'LG/BG', route: '/tx/lg', color: '#7c3aed' },
  { key: 'lc', table: 'letters_of_credit', amountCol: 'amount', dateCol: 'expiry_date', label: 'L/C', route: '/tx/lc', color: '#9333ea' },
  { key: 'fp', table: 'floor_plans', amountCol: 'amount', dateCol: 'maturity_date', label: 'Floor Plan', route: '/tx/fp', color: '#db2777' },
  { key: 'od', table: 'overdrafts', amountCol: 'amount', dateCol: 'end_date', label: 'O/D', route: '/tx/od', color: '#ea580c' },
  { key: 'tr', table: 'trust_receipts', amountCol: 'amount', dateCol: 'due_date', label: 'T/R', route: '/tx/tr', color: '#16a34a' },
  // ยอดบาทอยู่ในคอลัมน์ amount_thb — คอลัมน์ amount ไม่มีอยู่จริงในตาราง
  { key: 'fxf', table: 'fx_forwards', amountCol: 'amount_thb', dateCol: 'maturity_date', label: 'FX Forward', route: '/tx/fxf', color: '#ca8a04' },
  { key: 'hp', table: 'leases', amountCol: 'principal', dateCol: 'end_date', label: 'Hire Purchase', route: '/lease/hp', color: '#0d9488', modeFilter: 'hp' },
  { key: 'lease_bank', table: 'leases', amountCol: 'principal', dateCol: 'end_date', label: 'Leasing', route: '/lease/leasing', color: '#14b8a6', modeFilter: 'lease' },
  { key: 'lease_ifrs16', table: 'leases', amountCol: 'principal', dateCol: 'end_date', label: 'Leasing Other', route: '/lease/other', color: '#0891b2', modeFilter: 'other' },
];

export interface ProductSummary {
  key: string;
  label: string;
  color: string;
  route: string;
  count: number; // open contracts
  outstanding: number; // sum amount of open contracts
}

/** Portfolio: per-product open count + outstanding. */
export async function getPortfolioSummary(): Promise<ProductSummary[]> {
  const out: ProductSummary[] = [];
  for (const p of PRODUCTS) {
    const { data } = await supabase.from(p.table).select('*');
    let count = 0;
    let outstanding = 0;
    for (const r of (data ?? []) as any[]) {
      // พอร์ตคงค้าง = เฉพาะสัญญาที่มีผลจริง (Active/Modified/Approved) — ตัด Draft/รออนุมัติออก
      if (!isCommitted(r.status)) continue;
      if (p.modeFilter && r.mode !== p.modeFilter) continue;
      count++;
      outstanding += Number(r[p.amountCol] ?? 0);
    }
    out.push({ key: p.key, label: p.label, color: p.color, route: p.route, count, outstanding });
  }
  return out;
}

export interface CAUtilization {
  id: string;
  name: string;
  creditType: string;
  creditLine: number;
  used: number;
  available: number;
  pct: number;
  bank: string; // สถาบันการเงิน (finance_institution) — ใช้จัดกลุ่มตาม Bank
  maId: string | null; // สัญญาหลัก (Master Agreement)
  maName: string; // ชื่อ MA — ใช้จัดกลุ่มตาม MA
  subsidiary: string; // บริษัทลูกเจ้าของวงเงิน — ใช้เจาะดูรายบริษัทภายใต้ MA (Shared Credit Line)
}

/** วงเงินจัดสรรรายบริษัทลูกภายใต้ MA (ma_subsidiaries) — ใช้ drill-down บน Dashboard */
export interface MaSubAllocation {
  maId: string;
  subsidiary: string;
  creditLine: number;
}

export async function getMaSubAllocations(): Promise<MaSubAllocation[]> {
  const { data } = await supabase
    .from('ma_subsidiaries')
    .select('ma_id, subsidiary, credit_line');
  return ((data ?? []) as any[]).map((r) => ({
    maId: r.ma_id,
    subsidiary: String(r.subsidiary ?? ''),
    creditLine: Number(r.credit_line ?? 0),
  }));
}

/** Credit Utilization per CA: credit_line vs Σ outstanding (Utilized / Un-Utilized). */
export async function getCreditUtilization(): Promise<{ rows: CAUtilization[]; totalLine: number; totalUsed: number }> {
  const { data: cas } = await supabase.from('credit_agreements').select('id, ca_name, credit_type, credit_line, finance_institution, ma_id, subsidiary');
  // ชื่อสัญญาหลัก (MA) สำหรับจัดกลุ่มตาม MA บน Dashboard
  const { data: mas } = await supabase.from('master_agreements').select('id, ma_name');
  const maNameById = new Map(((mas ?? []) as any[]).map((m) => [m.id, m.ma_name ?? m.id]));
  // ใช้รายการตารางชุดเดียวกับตอนบันทึก — ไม่แยกรายการไว้ที่นี่อีก
  // เพราะเดิมสองที่นี้เพี้ยนออกจากกัน แล้วรายงานกับหน้าบันทึกก็บอกตัวเลขคนละอย่าง
  // วงเงินหมุนเวียน (Revolving) คืนวงเงินเมื่อสัญญาจบ · วงเงินไม่หมุนเวียนไม่คืน
  // ต้องแยกให้เหมือนตอนบันทึก ไม่งั้นรายงานยังบอกตัวเลขคนละอย่างกับหน้าจอ
  const nonRevolvingCa = new Set<string>(
    ((cas ?? []) as any[])
      .filter((c) => String(c.credit_type ?? '').toLowerCase().includes('non'))
      .map((c) => c.id),
  );
  const usedByCa = new Map<string, number>();
  for (const t of DRAWDOWN_TABLES) {
    const cols = t.table === 'letters_of_credit'
      ? `id, ca_id, status, parent_lc_id, ${t.amountCol}`
      : `id, ca_id, status, ${t.amountCol}`;
    const { data } = await supabase.from(t.table).select(cols);
    for (const r of (data ?? []) as any[]) {
      if (!r.ca_id) continue;
      const counts = nonRevolvingCa.has(r.ca_id) ? everDrew(r.status) : isOpen(r.status);
      if (!counts) continue;
      if (isSubContract(t.table, r)) continue;
      usedByCa.set(r.ca_id, (usedByCa.get(r.ca_id) ?? 0) + Number(r[t.amountCol] ?? 0));
    }
  }
  const rows: CAUtilization[] = [];
  let totalLine = 0;
  let totalUsed = 0;
  for (const ca of (cas ?? []) as any[]) {
    const line = Number(ca.credit_line ?? 0);
    const used = usedByCa.get(ca.id) ?? 0;
    totalLine += line;
    totalUsed += used;
    rows.push({
      id: ca.id, name: ca.ca_name ?? ca.id, creditType: ca.credit_type ?? '',
      creditLine: line, used, available: line - used, pct: line > 0 ? (used / line) * 100 : 0,
      bank: ca.finance_institution ?? '—',
      maId: ca.ma_id ?? null,
      maName: ca.ma_id ? (maNameById.get(ca.ma_id) ?? ca.ma_id) : '—',
      subsidiary: String(ca.subsidiary ?? ''),
    });
  }
  rows.sort((a, b) => b.pct - a.pct);
  return { rows, totalLine, totalUsed };
}

export interface MaturityItem {
  key: string;
  product: string;
  ref: string;
  dueDate: string;
  days: number;
  amount: number;
  route: string;
  bucket: 'overdue' | '30' | '90' | '180' | '365';
}

/** ภาระคืน / ครบกำหนด ภายใน N วัน นับจาก asOfDate (default = วันนี้). */
export async function getMaturityWithin(windowDays = 365, asOfDate?: string): Promise<MaturityItem[]> {
  const today = asOfDate ? new Date(asOfDate) : new Date();
  today.setHours(0, 0, 0, 0);
  const cutoffDate = new Date(today.getTime() + windowDays * DAY);
  // Local-timezone-safe ISO for date comparison.
  const cutoff = `${cutoffDate.getFullYear()}-${String(cutoffDate.getMonth() + 1).padStart(2, '0')}-${String(cutoffDate.getDate()).padStart(2, '0')}`;
  const out: MaturityItem[] = [];
  for (const p of PRODUCTS) {
    const { data } = await supabase.from(p.table).select('*');
    for (const r of (data ?? []) as any[]) {
      if (!isOpen(r.status)) continue;
      if (p.modeFilter && r.mode !== p.modeFilter) continue;
      const due = r[p.dateCol];
      if (!due || due > cutoff) continue;
      const days = Math.round((new Date(due).setHours(0, 0, 0, 0) - today.getTime()) / DAY);
      const ref = r.name ?? r[`${p.key}_no`] ?? r.loan_no ?? r.pn_number ?? r.lg_no ?? r.lc_no ?? r.fp_no ?? r.od_no ?? r.tr_no ?? r.fxf_no ?? r.lease_no ?? String(r.id).slice(0, 8);
      const bucket: MaturityItem['bucket'] = days < 0 ? 'overdue' : days <= 30 ? '30' : days <= 90 ? '90' : days <= 180 ? '180' : '365';
      const route = `${p.route}/${r.id}`;
      out.push({ key: `${p.table}:${r.id}`, product: p.label, ref, dueDate: due, days, amount: Number(r[p.amountCol] ?? 0), route, bucket });
    }
  }
  out.sort((a, b) => a.days - b.days);
  return out;
}

export interface InterestRow {
  product: string;
  color: string;
  accrued: number; // accrued interest still on the books
}

/** Interest summary: accrued interest per product (from tx accrued fields where present). */
export async function getInterestSummary(): Promise<InterestRow[]> {
  const out: InterestRow[] = [];
  for (const p of PRODUCTS) {
    const { data } = await supabase.from(p.table).select('*');
    let accrued = 0;
    for (const r of (data ?? []) as any[]) {
      if (!isOpen(r.status)) continue;
      if (p.modeFilter && r.mode !== p.modeFilter) continue;
      accrued += Number(r.accrued_interest ?? r.accumulated_accrued_interest ?? 0);
    }
    out.push({ product: p.label, color: p.color, accrued });
  }
  return out.filter((r) => r.accrued !== 0);
}

export interface CollateralRow {
  id: string;
  maId: string;
  type: string;
  ref: string;
  appraisal: number;
  value: number;
  drop: boolean; // book value dropped >10% below appraisal
}

/** Collateral report — from ma_collaterals. */
export async function getCollateralSummary(): Promise<{ rows: CollateralRow[]; totalAppraisal: number; totalValue: number }> {
  const { data } = await supabase.from('ma_collaterals').select('id, ma_id, type, fields');
  const rows: CollateralRow[] = [];
  let totalAppraisal = 0;
  let totalValue = 0;
  for (const r of (data ?? []) as any[]) {
    const f = r.fields ?? {};
    const appraisal = Number(f.appraisal ?? 0);
    const value = Number(f.value ?? 0);
    totalAppraisal += appraisal;
    totalValue += value;
    rows.push({
      id: r.id, maId: r.ma_id, type: r.type ?? '—',
      ref: f.doc_no ?? f.vreg ?? f.acct_no ?? f.reg_no ?? f.desc ?? r.type ?? '—',
      appraisal, value, drop: appraisal > 0 && value > 0 && value < appraisal * 0.9,
    });
  }
  return { rows, totalAppraisal, totalValue };
}

export interface LeaseMovementRow {
  id: string;
  ref: string;
  mode: string;
  /** สกุลเงิน — ปัจจุบัน leases เก็บเป็น THB ล้วน (ยังไม่มีคอลัมน์ currency) · เผื่ออนาคตรองรับ FX */
  currency: string;
  assetType: string;
  ageBucket: string; // ≤1y / ≤2y / ≤5y / >5y (อายุสัญญารวม)
  liabilityBeginning: number; // = principal (ยอดต้นงวดแรก)
  liabilityEnding: number; // outstanding principal balance ณ As of Date (Movement begin→end)
  // Maturity Profile ณ As of Date (MoM 01) — แบ่งเงินต้นคงเหลือตามเวลาถึงครบกำหนด
  current: number;     // Current Portion — ครบกำหนด ≤ 12 เดือน (เงินต้น)
  nonCurrent: number;  // Non-current — ครบกำหนด > 12 เดือน (เงินต้น)
  cf1yr: number;       // ภาระในอนาคต ภายใน 1 ปี (เงินต้น+ดอก)
  cf1to5yr: number;    // 1-5 ปี
  cfOver5yr: number;   // > 5 ปี
  rouCost: number; // ROU asset cost (= principal at inception)
  rouNbv: number; // net book value (straight-line) approx
}

/** Lease Liability + ROU Asset movement + Maturity Profile ณ As of Date (MoM 01).
 *  Derived from leases + lease_schedules. asOfDate default = วันนี้. */
export async function getLeaseMovement(asOfDate?: string): Promise<LeaseMovementRow[]> {
  const asOf = asOfDate || new Date().toISOString().slice(0, 10);
  const asOfD = new Date(asOf);
  const plusMonths = (m: number) => { const d = new Date(asOfD); d.setMonth(d.getMonth() + m); return d.toISOString().slice(0, 10); };
  const c12 = plusMonths(12), c60 = plusMonths(60);

  const { data: leases } = await supabase.from('leases').select('*');
  const rows: LeaseMovementRow[] = [];
  for (const l of (leases ?? []) as any[]) {
    if (!isOpen(l.status)) continue;
    const principal = Number(l.principal ?? 0);
    const term = Number(l.term_months ?? 0);
    const { data: sched } = await supabase
      .from('lease_schedules').select('end_balance, due_date, period, principal, interest')
      .eq('lease_id', l.id).order('period', { ascending: true });
    const all = (sched ?? []) as any[];
    // ยอดคงเหลือ ณ As of Date = ยอดปลายงวดของงวดสุดท้ายที่ถึงกำหนดแล้ว (due ≤ asOf)
    let ending = principal;
    for (const s of all) { if (s.due_date && String(s.due_date) > asOf) break; ending = Number(s.end_balance ?? ending); }
    // งวดที่ยังไม่ครบกำหนด ณ As of Date → แบ่ง bucket ตามเวลาถึงครบกำหนด
    const future = all.filter((s) => s.due_date && String(s.due_date) > asOf);
    const sumP = (a: any[]) => a.reduce((x, s) => x + Number(s.principal || 0), 0);
    const sumCF = (a: any[]) => a.reduce((x, s) => x + Number(s.principal || 0) + Number(s.interest || 0), 0);
    const b1 = future.filter((s) => String(s.due_date) <= c12);
    const b2 = future.filter((s) => String(s.due_date) > c12 && String(s.due_date) <= c60);
    const b3 = future.filter((s) => String(s.due_date) > c60);
    const current = sumP(b1);
    const nonCurrent = sumP(b2) + sumP(b3);

    let elapsed = 0;
    if (l.start_date) {
      const sd = new Date(l.start_date);
      elapsed = Math.max(0, Math.min(term, (asOfD.getFullYear() - sd.getFullYear()) * 12 + (asOfD.getMonth() - sd.getMonth())));
    }
    const rouNbv = term > 0 ? Math.max(0, principal * (1 - elapsed / term)) : principal;
    const years = term / 12;
    const ageBucket = years <= 1 ? '≤1 ปี' : years <= 2 ? '≤2 ปี' : years <= 5 ? '≤5 ปี' : '>5 ปี';
    rows.push({
      id: l.id, ref: l.lease_no ?? String(l.id).slice(0, 8),
      mode: l.mode === 'hp' ? 'Hire Purchase' : l.mode === 'lease' ? 'Leasing' : 'Leasing Other',
      // ยังไม่มี leases.currency → default THB · วันหลังมีคอลัมน์จริงค่อยอ่าน l.currency
      currency: l.currency ?? 'THB',
      assetType: l.asset_type ?? '—', ageBucket,
      liabilityBeginning: principal, liabilityEnding: ending,
      current, nonCurrent, cf1yr: sumCF(b1), cf1to5yr: sumCF(b2), cfOver5yr: sumCF(b3),
      rouCost: principal, rouNbv,
    });
  }
  return rows;
}

// =====================================================================
// Lease Movement (ต้นงวด → ปลายงวด) — TFRS16 แบบ LL / Deferred Interest / Net
//   MoM (ไฟล์ screen-capture (53)): asset type · ต้นงวด/ปลายงวด · remeasurement · movement
//   คำนวณจาก lease_schedules ให้ reconcile: BB + Addition + Remeasurement − Termination − Repayment = EB
//   • Net  = เงินต้นคงเหลือ (PV) = end_balance
//   • Deferred Interest (แสดงติดลบ) = −deferred_interest_balance
//   • LL (gross) = Net + ดอกเบี้ยรอตัดบัญชี = end_balance + deferred_interest_balance
//   หมายเหตุ: การแยก Remeasurement เป็นยอดผลต่างคงเหลือ (balancing) · รอ Reconfirm
// =====================================================================
export interface LeaseMoveLeg { bb: number; add: number; remeasure: number; termination: number; repayment: number; eb: number }
export interface LeaseMoveRow {
  id: string; ref: string; mode: string; assetType: string; subsidiary: string;
  net: LeaseMoveLeg;      // เงินต้น (PV) — Net lease liability
  deferred: LeaseMoveLeg; // ดอกเบี้ยรอตัดบัญชี (เก็บค่าบวก = ยอดคงเหลือ)
}
const LEASE_TERMINATED = ['Terminated', 'Closed', 'Cancelled'];

export async function getLeaseMovementSummary(fromDate: string, toDate: string): Promise<LeaseMoveRow[]> {
  const { data: leases } = await supabase.from('leases').select('*');
  const leaseRows = (leases ?? []) as any[];

  // ดึงตารางผ่อนทั้งหมดทีเดียว (กัน N+1 ที่ยิง query ต่อสัญญา = ช้ามาก) · แบ่งหน้า 1000
  const schedByLease = new Map<string, any[]>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('lease_schedules')
      .select('lease_id, due_date, period, principal, interest, begin_balance, end_balance, deferred_interest_balance')
      .order('lease_id').order('period', { ascending: true })
      .range(from, from + 999);
    if (error || !data || data.length === 0) break;
    for (const s of data as any[]) {
      const arr = schedByLease.get(s.lease_id);
      if (arr) arr.push(s); else schedByLease.set(s.lease_id, [s]);
    }
    if (data.length < 1000) break;
  }

  // เวอร์ชันสัญญา (prospective remeasurement · TFRS16) — แยก Addition (ยอดเดิม) ออกจาก Remeasurement (ขั้นปรับ)
  const verByLease = new Map<string, any[]>();
  {
    const { data } = await supabase
      .from('lease_versions')
      .select('lease_id, version, effective_date, lease_liability')
      .order('lease_id').order('version', { ascending: true });
    for (const v of (data ?? []) as any[]) {
      const arr = verByLease.get(v.lease_id);
      if (arr) arr.push(v); else verByLease.set(v.lease_id, [v]);
    }
  }

  const out: LeaseMoveRow[] = [];
  for (const l of leaseRows) {
    const all = schedByLease.get(l.id) ?? [];
    if (all.length === 0 && !isOpen(l.status)) continue;
    const principal = Number(l.principal ?? 0);
    const totalDeferred = all.reduce((x, s) => x + Number(s.interest || 0), 0);

    // วันที่ยังไม่ถึงวันเริ่มสัญญา = ยังไม่เกิดหนี้สิน → ยอด 0 (กันโผล่ในปีก่อนที่สัญญายังไม่เริ่ม = นับซ้ำ)
    const beforeStart = (d: string) => !!l.start_date && String(d) < String(l.start_date);

    // เวอร์ชันสัญญา (prospective) — origin = ยอดวันแรก · ถัดไป = ยอดคงเหลือใหม่ ณ วันมีผล
    const versions = (verByLease.get(l.id) ?? []).slice()
      .sort((a, b) => (String(a.effective_date) < String(b.effective_date) ? -1 : 1));
    const hasVersions = versions.length >= 2;
    // หนี้สินวันแรก (net) = ยอดเปิดของตารางผ่อน (= principal − upfront/prepaid) · ไม่ใช่ principal ดิบ (= ROU)
    //   สัญญาที่ remeasure แล้วใช้ยอด version แรก (เก็บเป็น net อยู่แล้ว)
    const schedOpen = all.length ? Number(all[0].begin_balance ?? principal) : principal;
    const origLiab = hasVersions ? Number(versions[0].lease_liability) : schedOpen;
    const remeasureVers = hasVersions ? versions.slice(1) : [];

    // ยอดคงเหลือตามตารางผ่อนล้วน (ไม่รวมขั้น remeasure) — ใช้หายอดก่อนปรับ
    const schedBalAt = (d: string) => {
      if (beforeStart(d)) return 0;
      let v = origLiab;
      for (const s of all) { if (s.due_date && String(s.due_date) > d) break; v = Number(s.end_balance ?? v); }
      return v;
    };
    // ยอด Net (เงินต้นคงเหลือ) ณ วันที่ · ก่อนงวดแรก = เงินต้นเต็ม
    //   ถ้าวันมีผล remeasure ตกหลังงวดล่าสุด ≤ d แต่ก่อนงวดถัดไป → ยอดก้าวเป็นหนี้สินใหม่ (ขั้นยังไม่ถูกตัด)
    const netAt = (d: string) => {
      if (beforeStart(d)) return 0;
      let v = origLiab;
      let last = String(l.start_date ?? '');
      for (const s of all) { if (s.due_date && String(s.due_date) > d) break; v = Number(s.end_balance ?? v); if (s.due_date) last = String(s.due_date); }
      for (const ver of remeasureVers) { const e = String(ver.effective_date); if (e > last && e <= d) v = Number(ver.lease_liability); }
      return v;
    };
    // ยอดดอกเบี้ยรอตัดบัญชีคงเหลือ ณ วันที่ = ดอกเบี้ยรวมทั้งสัญญา − ดอกเบี้ยที่ทยอยรับรู้ถึงวันนั้น
    //   คิดจากดอกเบี้ยในตารางเอง (ทนทานกว่าอ่าน deferred_interest_balance ที่บางสัญญาเก่ายังเป็น 0)
    const defAt = (d: string) => {
      if (beforeStart(d)) return 0;
      let acc = 0;
      for (const s of all) { if (s.due_date && String(s.due_date) > d) break; acc += Number(s.interest || 0); }
      return totalDeferred - acc;
    };
    const inRange = (d?: string | null) => !!d && String(d) > fromDate && String(d) <= toDate;
    const started = inRange(l.start_date);

    // สิ้นสุดสัญญาในงวด มี 2 ทาง:
    //   (ก) สถานะปิด/ยกเลิก + end_date อยู่ในงวด
    //   (ข) Lease Other หมดอายุ — maturity_date อยู่ในงวด (เลยวันครบกำหนด) → ตัดยอดคงเหลือ ณ วันนั้น
    const statusTerm = LEASE_TERMINATED.includes(String(l.status)) && inRange(l.end_date);
    const matDate = l.maturity_date ? String(l.maturity_date) : null;
    const matTerm = String(l.mode) === 'other' && !!matDate && matDate > fromDate && matDate <= toDate;
    const isTerm = statusTerm || matTerm;
    const termDate = (matTerm ? matDate : (statusTerm ? l.end_date : null)) as string | null;

    // ค่างวดที่นับ = ถึงวันสิ้นสุดสัญญา (ถ้าปิด/หมดอายุ) ไม่งั้นถึง as-of · กันนับงวดหลังจบสัญญาซ้ำกับ Termination
    const repayCap = isTerm && termDate ? String(termDate) : toDate;
    const inRepay = (d?: string | null) => !!d && String(d) > fromDate && String(d) <= repayCap;
    const principalPaid = all.filter((s) => inRepay(s.due_date)).reduce((x, s) => x + Number(s.principal || 0), 0);
    const interestAccreted = all.filter((s) => inRepay(s.due_date)).reduce((x, s) => x + Number(s.interest || 0), 0);

    // ---- Net leg ----
    // Addition = ยอดเริ่มต้นจริง (version แรก) · Remeasurement = ผลรวมขั้นปรับในช่วง (ยอดใหม่ − ยอดก่อนปรับ)
    const netBB = started ? 0 : netAt(fromDate);
    const netEB = isTerm ? 0 : netAt(toDate);
    const netAdd = started ? origLiab : 0;
    const netTerm = isTerm && termDate ? -(netAt(termDate)) : 0;
    const netRepay = -principalPaid;
    let netRem = 0;
    for (const ver of remeasureVers) {
      const e = String(ver.effective_date);
      // นับ remeasure ที่เกิดก่อนวันสิ้นสุดสัญญาเท่านั้น (ถ้าหมดอายุ/ปิดแล้ว remeasure หลังจากนั้นไม่นับ)
      if (e > fromDate && e <= repayCap) netRem += Number(ver.lease_liability) - schedBalAt(e);
    }

    // ---- Deferred leg (ค่าบวก = คงเหลือ) ----
    const defBB = started ? 0 : defAt(fromDate);
    const defEB = isTerm ? 0 : defAt(toDate);
    const defAdd = started ? totalDeferred : 0;
    const defTerm = isTerm && termDate ? -(defAt(termDate)) : 0;
    const defRepay = -interestAccreted;
    const defRem = defEB - defBB - defAdd - defTerm - defRepay;

    // ข้ามสัญญาที่ไม่มีความเคลื่อนไหวและไม่มียอดในช่วง
    if (netBB === 0 && netEB === 0 && netAdd === 0 && netTerm === 0 && netRepay === 0) continue;

    // ปัดค่าที่ ≈ 0 ให้เป็น 0 จริง (กัน -0.00 จากเศษ floating-point)
    const nz = (n: number) => (Math.abs(n) < 0.005 ? 0 : n);
    out.push({
      id: l.id, ref: l.lease_no ?? String(l.id).slice(0, 8),
      mode: l.mode === 'hp' ? 'Hire Purchase' : l.mode === 'lease' ? 'Leasing' : 'Leasing Other',
      assetType: l.asset_type ?? '—',
      subsidiary: l.subsidiary ?? '—',
      net: { bb: nz(netBB), add: nz(netAdd), remeasure: nz(netRem), termination: nz(netTerm), repayment: nz(netRepay), eb: nz(netEB) },
      deferred: { bb: nz(defBB), add: nz(defAdd), remeasure: nz(defRem), termination: nz(defTerm), repayment: nz(defRepay), eb: nz(defEB) },
    });
  }
  return out;
}
