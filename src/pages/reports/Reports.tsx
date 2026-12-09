import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, Navigate } from 'react-router-dom';
import { FileBarChart, Download } from 'lucide-react';
import * as XLSX from 'xlsx-js-style';
import { styleHeaderRow, boldLastRow } from '@/lib/xlsx-style';
import { Card, CardContent, Badge, usePaged, Pagination } from '@/components/ui';
import { fmtMoney, fmtDate } from '@/lib/format';
import { getChassisOverlaps } from '@/lib/chassis-overlap';
import { useBankCodes } from '@/lib/banks';
import { StandardReport, type ReportCol, type ReportFilter } from '@/components/reports/StandardReport';
import {
  getMaReport, getCaReport, getTxReport, getCarStockReport, getMaturityReport, getRepaymentReport,
  getDuePaymentReport, getOverduePaymentReport,
  type MaReportRow, type CaReportRow, type TxReportRow, type CarStockRow,
  type MaturityReportRow, type RepaymentReportRow, type PaymentDueRow,
} from '@/lib/standard-reports';
import {
  getCreditUtilization, getPortfolioSummary, getInterestSummary,
  getCollateralSummary, getMaturityWithin, getLeaseMovementSummary,
} from '@/lib/reports';

// รายชื่อรายงานที่เปิดใช้ — เมนูด้านซ้ายอ่านจากรายการนี้ (REPORT_ITEMS ใน Sidebar)
// ที่เหลือสร้างไว้แล้วแต่ยังไม่มีใครขอ → เก็บที่ HIDDEN_TABS · ย้ายกลับขึ้นมาได้ทันที
export const TABS = [
  { key: 'std_ma',          label: 'Master Agreement Report' },
  { key: 'std_ca',          label: 'Credit Agreement Report' },
  { key: 'std_tx',          label: 'Credit Transaction Report' },
  { key: 'std_car',         label: 'Car Stock Movement Report' },
  { key: 'std_maturity',    label: 'Maturity Report' },
  { key: 'std_repay',       label: 'Repayment Report' },
  { key: 'std_due',         label: 'Due Payment Report' },
  { key: 'std_overdue',     label: 'Overdue Payment Report' },
  { key: 'chassis_move',    label: 'Pending Chassis Movement Report' },
  { key: 'chassis_overlap', label: 'Chassis Cross-Facility Report' },
  { key: 'stock_intransit', label: 'Stock Intransit Report' },
  { key: 'guarantor', label: 'Guarantor Report' },
  { key: 'lease',           label: 'Lease Movement' },  // un-hide (MoM 01: Maturity Profile + Movement)
] as const;

// ยังไม่เปิดใช้ — รอลูกค้ายืนยันรายชื่อรายงานมาตรฐาน
const HIDDEN_TABS = [
  { key: 'util', label: 'Credit Utilization' },
  { key: 'movement', label: 'Loan Movement' },
  { key: 'interest', label: 'Interest' },
  { key: 'lease', label: 'Lease Movement' },
  { key: 'collateral', label: 'Collateral' },
  { key: 'maturity', label: 'ภาระคืน ≤1 ปี' },
  { key: 'financial', label: 'Financial Report' },
] as const;

type TabKey = (typeof TABS)[number]['key'] | (typeof HIDDEN_TABS)[number]['key'];

export function Reports() {
  const { key } = useParams();
  const known = [...TABS, ...HIDDEN_TABS].map((t) => t.key as string);
  if (!key) return <Navigate to={`/reports/${TABS[0].key}`} replace />;
  if (!known.includes(key)) return <Navigate to={`/reports/${TABS[0].key}`} replace />;
  const tab = key as TabKey;
  const title = [...TABS, ...HIDDEN_TABS].find((t) => t.key === key)?.label ?? 'รายงาน';

  return (
    <div className="max-w-[1400px] mx-auto">
      <div className="mb-4 flex items-center gap-2">
        <FileBarChart className="w-6 h-6 text-brand" />
        <div>
          <h1 className="text-2xl font-bold">{title}</h1>
        </div>
      </div>

      {tab === 'util' && <UtilizationReport />}
      {tab === 'movement' && <MovementReport />}
      {tab === 'interest' && <InterestReport />}
      {tab === 'collateral' && <CollateralReport />}
      {tab === 'maturity' && <MaturityReport />}
      {tab === 'lease' && <LeaseReport />}
      {tab === 'std_ma' && <StdMaReport />}
      {tab === 'std_ca' && <StdCaReport />}
      {tab === 'std_tx' && <StdTxReport />}
      {tab === 'std_car' && <StdCarStockReport />}
      {tab === 'std_maturity' && <StdMaturityReport />}
      {tab === 'std_repay' && <StdRepaymentReport />}
      {tab === 'std_due' && <StdDueReport />}
      {tab === 'std_overdue' && <StdOverdueReport />}
      {tab === 'chassis_move' && <ChassisMovementReport />}
      {tab === 'chassis_overlap' && <ChassisOverlapReport />}
      {tab === 'stock_intransit' && <StockIntransitReport />}
      {tab === 'guarantor' && <GuarantorReport />}
      {tab === 'financial' && <FinancialPlaceholder />}
    </div>
  );
}

function UtilizationReport() {
  const { data } = useQuery({ queryKey: ['rep-util'], queryFn: getCreditUtilization });
  const rows = data?.rows ?? [];
  return (
    <Card>
      <CardContent className="p-0">
        <table className="table-base">
          <thead>
            <tr>
              <th>Credit Agreement</th><th>ประเภทวงเงิน</th>
              <th className="text-right">วงเงิน (Line)</th><th className="text-right">ใช้ไป (Utilized)</th>
              <th className="text-right">คงเหลือ (Un-Utilized)</th><th className="text-right">%</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-gray-50">
                <td className="font-medium"><Link to={`/ca/${r.id}`} className="text-brand hover:underline">{r.name}</Link></td>
                <td className="text-muted">{r.creditType || '—'}</td>
                <td className="text-right tabular-nums">{fmtMoney(r.creditLine)}</td>
                <td className="text-right tabular-nums">{fmtMoney(r.used)}</td>
                <td className="text-right tabular-nums">{fmtMoney(r.available)}</td>
                <td className="text-right tabular-nums">
                  <Badge variant={r.pct >= 90 ? 'danger' : r.pct >= 70 ? 'warn' : 'success'}>{r.pct.toFixed(1)}%</Badge>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="text-center text-muted py-6">ไม่มีข้อมูล</td></tr>}
          </tbody>
          {data && (
            <tfoot>
              <tr className="bg-soft font-semibold">
                <td colSpan={2}>รวม</td>
                <td className="text-right tabular-nums">{fmtMoney(data.totalLine)}</td>
                <td className="text-right tabular-nums">{fmtMoney(data.totalUsed)}</td>
                <td className="text-right tabular-nums">{fmtMoney(data.totalLine - data.totalUsed)}</td>
                <td className="text-right tabular-nums">{data.totalLine > 0 ? ((data.totalUsed / data.totalLine) * 100).toFixed(1) : '0.0'}%</td>
              </tr>
            </tfoot>
          )}
        </table>
      </CardContent>
    </Card>
  );
}

function MovementReport() {
  const { data = [] } = useQuery({ queryKey: ['rep-portfolio'], queryFn: getPortfolioSummary });
  const total = data.reduce((s, p) => s + p.outstanding, 0);
  return (
    <Card>
      <CardContent className="p-0">
        <table className="table-base">
          <thead>
            <tr><th>ผลิตภัณฑ์</th><th className="text-right">จำนวนสัญญา (Active)</th><th className="text-right">ยอดคงค้าง (Outstanding)</th><th className="text-right">% ของพอร์ต</th></tr>
          </thead>
          <tbody>
            {data.map((p) => (
              <tr key={p.key} className="hover:bg-gray-50">
                <td><Link to={p.route} className="text-brand hover:underline font-medium">{p.label}</Link></td>
                <td className="text-right tabular-nums">{p.count}</td>
                <td className="text-right tabular-nums">{fmtMoney(p.outstanding)}</td>
                <td className="text-right tabular-nums">{total > 0 ? ((p.outstanding / total) * 100).toFixed(1) : '0.0'}%</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-soft font-semibold">
              <td>รวม</td>
              <td className="text-right tabular-nums">{data.reduce((s, p) => s + p.count, 0)}</td>
              <td className="text-right tabular-nums">{fmtMoney(total)}</td>
              <td className="text-right tabular-nums">100.0%</td>
            </tr>
          </tfoot>
        </table>
      </CardContent>
    </Card>
  );
}

function InterestReport() {
  const { data = [] } = useQuery({ queryKey: ['rep-interest'], queryFn: getInterestSummary });
  const total = data.reduce((s, r) => s + r.accrued, 0);
  return (
    <Card>
      <CardContent className="p-0">
        <table className="table-base">
          <thead><tr><th>ผลิตภัณฑ์</th><th className="text-right">ดอกเบี้ยค้างรับ/จ่ายสะสม (Accrued)</th></tr></thead>
          <tbody>
            {data.map((r) => (
              <tr key={r.product} className="hover:bg-gray-50">
                <td className="font-medium">{r.product}</td>
                <td className="text-right tabular-nums">{fmtMoney(r.accrued)}</td>
              </tr>
            ))}
            {data.length === 0 && <tr><td colSpan={2} className="text-center text-muted py-6">ยังไม่มีดอกเบี้ยค้างบันทึกในระบบ</td></tr>}
          </tbody>
          {data.length > 0 && <tfoot><tr className="bg-soft font-semibold"><td>รวม</td><td className="text-right tabular-nums">{fmtMoney(total)}</td></tr></tfoot>}
        </table>
        <p className="text-xs text-muted p-3 italic">* ดอกเบี้ยจริงที่ลง GL อยู่ที่ Journal Entries (Accrued/Interest) — ตารางนี้สรุปยอดค้างคงเหลือต่อผลิตภัณฑ์</p>
      </CardContent>
    </Card>
  );
}

function CollateralReport() {
  const { data } = useQuery({ queryKey: ['rep-collateral'], queryFn: getCollateralSummary });
  const rows = data?.rows ?? [];
  return (
    <Card>
      <CardContent className="p-0">
        <table className="table-base">
          <thead>
            <tr><th>ประเภท</th><th>อ้างอิง</th><th className="text-right">ราคาประเมิน</th><th className="text-right">มูลค่าปัจจุบัน</th><th>สถานะ</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-gray-50">
                <td className="font-medium">{r.type}</td>
                <td><Link to={`/ma/${r.maId}`} className="text-brand hover:underline">{r.ref}</Link></td>
                <td className="text-right tabular-nums">{fmtMoney(r.appraisal)}</td>
                <td className="text-right tabular-nums">{fmtMoney(r.value)}</td>
                <td>{r.drop ? <Badge variant="danger">มูลค่าลดลง &gt;10%</Badge> : <Badge variant="success">ปกติ</Badge>}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="text-center text-muted py-6">ไม่มีหลักประกัน</td></tr>}
          </tbody>
          {data && rows.length > 0 && (
            <tfoot><tr className="bg-soft font-semibold">
              <td colSpan={2}>รวม</td>
              <td className="text-right tabular-nums">{fmtMoney(data.totalAppraisal)}</td>
              <td className="text-right tabular-nums">{fmtMoney(data.totalValue)}</td><td></td>
            </tr></tfoot>
          )}
        </table>
      </CardContent>
    </Card>
  );
}

function MaturityReport() {
  const { data = [] } = useQuery({ queryKey: ['rep-maturity'], queryFn: () => getMaturityWithin(365) });
  const total = data.reduce((s, m) => s + m.amount, 0);
  return (
    <Card>
      <CardContent className="p-0">
        <table className="table-base">
          <thead>
            <tr><th>ผลิตภัณฑ์</th><th>สัญญา</th><th>วันครบกำหนด</th><th className="text-right">คงเหลือ (วัน)</th><th className="text-right">ยอดเงิน</th><th className="w-16"></th></tr>
          </thead>
          <tbody>
            {data.map((m) => (
              <tr key={m.key} className="hover:bg-gray-50">
                <td><Badge variant="default">{m.product}</Badge></td>
                <td className="font-medium">{m.ref}</td>
                <td>{fmtDate(m.dueDate)}</td>
                <td className={`text-right tabular-nums ${m.days < 0 ? 'text-danger font-semibold' : m.days <= 30 ? 'text-orange-600' : ''}`}>
                  {m.days < 0 ? `เกิน ${Math.abs(m.days)}` : m.days}
                </td>
                <td className="text-right tabular-nums">{fmtMoney(m.amount)}</td>
                <td className="text-right"><Link to={m.route} className="text-brand hover:underline text-xs">เปิด →</Link></td>
              </tr>
            ))}
            {data.length === 0 && <tr><td colSpan={6} className="text-center text-muted py-6">ไม่มีรายการครบกำหนดภายใน 1 ปี</td></tr>}
          </tbody>
          {data.length > 0 && <tfoot><tr className="bg-soft font-semibold"><td colSpan={4}>รวม {data.length} รายการ</td><td className="text-right tabular-nums">{fmtMoney(total)}</td><td></td></tr></tfoot>}
        </table>
      </CardContent>
    </Card>
  );
}

// รายงานรถค้ำประกันซ้ำวงเงิน — เลขตัวถังเดียวอยู่ในสัญญาที่ยังไม่ปิดมากกว่า 1 วงเงิน
function ChassisOverlapReport() {
  const [q, setQ] = useState('');
  const [result, setResult] = useState<'all' | 'violation' | 'review'>('all');
  const [bank, setBank] = useState('');
  const [module, setModule] = useState('');

  const { data = [], isLoading } = useQuery({
    queryKey: ['rep-chassis-overlap'],
    queryFn: getChassisOverlaps,
  });

  const violation = data.filter((r) => r.sameBank).length;
  const review = data.length - violation;
  const banks = [...new Set(data.flatMap((r) => r.uses.map((u) => u.bank)))]
    .filter((b) => b && b !== '—').sort();
  const modules = [...new Set(data.flatMap((r) => r.uses.map((u) => u.module)))].sort();

  const kw = q.trim().toLowerCase();
  const shown = data.filter((r) => {
    if (result === 'violation' && !r.sameBank) return false;
    if (result === 'review' && r.sameBank) return false;
    if (bank && !r.uses.some((u) => u.bank === bank)) return false;
    if (module && !r.uses.some((u) => u.module === module)) return false;
    if (!kw) return true;
    return [r.chassisNo, r.model, ...r.uses.map((u) => u.contractNo)]
      .some((v) => String(v ?? '').toLowerCase().includes(kw));
  });

  const pg = usePaged(shown);

  const exportExcel = () => {
    // แตก 1 แถวต่อ 1 การใช้ค้ำ (รถคันเดียวที่ค้ำหลายสัญญา → หลายแถว) · เลขตัวถังซ้ำได้
    const rows = shown.flatMap((r) => r.uses.map((u) => ({
      'เลขตัวถัง': r.chassisNo ?? '',
      'รุ่นรถ': r.model ?? '',
      'ประเภทสัญญา': u.module ?? '',
      'เลขสัญญา': u.contractNo ?? '',
      'ธนาคาร': u.bank ?? '',
      'สถานะสัญญา': u.status ?? '',
      'จำนวนสัญญาที่ใช้ค้ำ': r.uses.length,
      'จำนวนธนาคาร': r.bankCount,
      'ผลตรวจ': r.sameBank ? 'ธนาคารเดียวกัน — ผิดกฎ' : 'ต่างธนาคาร — ตรวจสอบ',
    })));
    const ws = XLSX.utils.json_to_sheet(rows);
    styleHeaderRow(ws);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Chassis Cross-Facility');
    XLSX.writeFile(wb, `Chassis_CrossFacility_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const chips = [
    { key: 'all' as const,       label: 'ทั้งหมด',                  n: data.length, dot: '' },
    { key: 'violation' as const, label: 'ธนาคารเดียวกัน — ผิดกฎ',   n: violation,   dot: 'bg-red-500' },
    { key: 'review' as const,    label: 'ต่างธนาคาร — ตรวจสอบ',     n: review,      dot: 'bg-amber-500' },
  ];

  return (
    <Card>
      <CardContent className="p-0">
        <div className="px-4 py-3 border-b border-line space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-muted flex-1">
              รถคันเดียวถูกใช้ค้ำมากกว่า 1 วงเงิน — ธนาคารเดียวกันถือว่าผิดกฎ · ต่างธนาคารทำได้แต่ต้องตรวจสอบ
            </p>
            <button
              type="button" onClick={exportExcel} disabled={shown.length === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 text-xs font-medium
                         text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download size={14} /> ส่งออก Excel
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {chips.map((c) => (
              <button
                key={c.key} type="button" onClick={() => setResult(c.key)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition ${
                  result === c.key ? 'border-brand bg-brand-light font-medium text-brand'
                                   : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
              >
                {c.dot && <span className={`h-1.5 w-1.5 rounded-full ${c.dot}`} />}
                {c.label}
                <span className="tabular-nums text-gray-400">{c.n}</span>
              </button>
            ))}

            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <input maxLength={200}
                value={q} onChange={(e) => setQ(e.target.value)}
                placeholder="ค้นหา เลขตัวถัง · รุ่นรถ · เลขสัญญา"
                className="h-8 w-56 rounded-lg border border-gray-200 px-2.5 text-sm outline-none transition
                           placeholder:text-gray-400 focus:border-brand focus:ring-4 focus:ring-brand/10"
              />
              {banks.length > 1 && (
                <select
                  value={bank} onChange={(e) => setBank(e.target.value)}
                  className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-sm outline-none focus:border-brand"
                >
                  <option value="">ทุกธนาคาร</option>
                  {banks.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              )}
              {modules.length > 1 && (
                <select
                  value={module} onChange={(e) => setModule(e.target.value)}
                  className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-sm outline-none focus:border-brand"
                >
                  <option value="">ทุกประเภทสัญญา</option>
                  {modules.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              )}
              {(q || result !== 'all' || bank || module) && (
                <button
                  type="button"
                  onClick={() => { setQ(''); setResult('all'); setBank(''); setModule(''); }}
                  className="h-8 rounded-lg border border-gray-200 px-2.5 text-xs text-gray-600 transition hover:bg-gray-50"
                >
                  ล้างตัวกรอง
                </button>
              )}
            </div>
          </div>
        </div>

        <table className="table-base">
          <thead>
            <tr>
              <th>เลขตัวถัง</th>
              <th>รุ่นรถ</th>
              <th>อยู่ในวงเงิน</th>
              <th className="text-center">จำนวนสัญญา</th>
              <th>ผลตรวจ</th>
            </tr>
          </thead>
          <tbody>
            {pg.rows.map((r) => (
              <tr key={r.chassisNo} className={r.sameBank ? 'bg-red-50/60 hover:bg-red-50' : 'bg-amber-50/40 hover:bg-amber-50'}>
                <td className="font-mono text-xs align-top">{r.chassisNo}</td>
                <td className="align-top">{r.model ?? '—'}</td>
                <td>
                  <div className="space-y-1">
                    {r.uses.map((u, i) => (
                      <div key={i} className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="rounded bg-gray-100 px-1.5 py-0.5 font-medium text-gray-700">{u.module}</span>
                        <Link to={u.route} className="font-medium text-brand hover:underline">{u.contractNo}</Link>
                        <span className="text-muted">·</span>
                        <span>{u.bank}</span>
                        <span className="text-muted">·</span>
                        <span className="text-muted">{u.status}</span>
                      </div>
                    ))}
                  </div>
                </td>
                <td className="text-center align-top tabular-nums">
                  {r.uses.length}
                  <div className="text-[10px] text-muted">{r.bankCount} ธนาคาร</div>
                </td>
                <td className="align-top">
                  {r.sameBank
                    ? <Badge variant="danger">ธนาคารเดียวกัน — ผิดกฎ</Badge>
                    : <Badge variant="warn">ต่างธนาคาร — ตรวจสอบ</Badge>}
                </td>
              </tr>
            ))}
            {!isLoading && shown.length === 0 && (
              <tr><td colSpan={5} className="text-center text-muted py-8">
                {data.length > 0 ? 'ไม่พบรายการตามเงื่อนไขที่เลือก' : 'ไม่พบรถที่ถูกใช้ค้ำซ้อนกัน — ข้อมูลถูกต้องทั้งหมด'}
              </td></tr>
            )}
            {isLoading && (
              <tr><td colSpan={5} className="text-center text-muted py-8">กำลังตรวจสอบทั้งพอร์ต...</td></tr>
            )}
          </tbody>
        </table>
        <Pagination {...pg} unit="คัน" />
      </CardContent>
    </Card>
  );
}

// FR-FP-022 — รถที่ขายแล้วแต่วงเงินยังไม่ปิด · เป็นรายการงานค้าง ไม่ใช่รายงานสรุป
// จึงแสดงเฉพาะที่ยังไม่ปิด และเรียงตามจำนวนวันที่ค้างมานานสุดขึ้นก่อน (ไม่ต้องมีตัวกรองวันที่)
const FP_CLOSED = ['Repaid', 'Closed', 'Cancelled'];

// ช่วงอายุค้าง — ใช้ทั้งชิปสรุปด้านบนและการกรอง
const AGE_BANDS = [
  { key: 'all',  label: 'ทั้งหมด',        dot: '',   test: () => true },
  { key: 'over30', label: 'เกิน 30 วัน',   dot: 'bg-red-500',    test: (d: number) => d >= 30 },
  { key: 'mid',    label: '15–29 วัน',     dot: 'bg-amber-500',  test: (d: number) => d >= 15 && d < 30 },
  { key: 'new',    label: 'ต่ำกว่า 15 วัน', dot: 'bg-gray-300',   test: (d: number) => d < 15 },
] as const;

function ChassisMovementReport() {
  const [showDone, setShowDone] = useState(false);
  const [q, setQ] = useState('');
  const [band, setBand] = useState<string>('all');
  const [bank, setBank] = useState('');

  const { data = [] } = useQuery({
    queryKey: ['rep-chassis-movement'],
    queryFn: async () => {
      const { supabase } = await import('@/lib/supabase');
      const { data: sold } = await supabase
        .from('fp_chassis')
        .select('id, fp_id, chassis_no, model, sold_date, sold_source, amount')
        .not('sold_date', 'is', null)
        .order('sold_date');
      const rows = (sold ?? []) as any[];
      if (rows.length === 0) return [];
      const fpIds = [...new Set(rows.map((r) => r.fp_id))];
      const { data: fps } = await supabase
        .from('floor_plans')
        .select('id, fp_no, name, status, finance_institution')
        .in('id', fpIds);
      const fpMap = new Map(((fps ?? []) as any[]).map((f) => [f.id, f]));
      const today = new Date();
      return rows
        .map((r) => {
          const fp = fpMap.get(r.fp_id);
          const days = r.sold_date
            ? Math.max(0, Math.floor((today.getTime() - new Date(r.sold_date).getTime()) / 86400000))
            : 0;
          return { ...r, fp, days, open: fp ? !FP_CLOSED.includes(fp.status) : false };
        })
        .filter((r) => r.fp)
        .sort((a, b) => Number(b.open) - Number(a.open) || b.days - a.days); // ค้างนานสุดขึ้นก่อน
    },
  });

  const openRows = data.filter((r: any) => r.open);
  const doneRows = data.filter((r: any) => !r.open);
  const banks = [...new Set(data.map((r: any) => r.fp?.finance_institution).filter(Boolean))].sort();

  // ชิปอายุค้าง — นับจากรายการที่ยังไม่ปิดเท่านั้น (ที่ปิดแล้วไม่ใช่งานค้าง)
  const bandCount = (key: string) => {
    const b = AGE_BANDS.find((x) => x.key === key)!;
    return openRows.filter((r: any) => (b.test as any)(r.days)).length;
  };

  const kw = q.trim().toLowerCase();
  const match = (r: any) => {
    if (bank && r.fp?.finance_institution !== bank) return false;
    if (band !== 'all' && r.open) {
      const b = AGE_BANDS.find((x) => x.key === band)!;
      if (!(b.test as any)(r.days)) return false;
    }
    if (band !== 'all' && !r.open) return false;   // กรองตามอายุ = ดูเฉพาะงานค้าง
    if (!kw) return true;
    return [r.chassis_no, r.model, r.fp?.name, r.fp?.fp_no]
      .some((v) => String(v ?? '').toLowerCase().includes(kw));
  };

  const shown = (showDone ? [...openRows, ...doneRows] : openRows).filter(match);
  const totalDue = shown.filter((r: any) => r.open).reduce((s: number, r: any) => s + Number(r.amount ?? 0), 0);
  const pg = usePaged(shown);

  const exportExcel = () => {
    const rows = shown.map((r: any) => ({
      'เลขตัวถัง': r.chassis_no ?? '',
      'รุ่นรถ': r.model ?? '',
      'วงเงิน': r.fp?.name ?? r.fp?.fp_no ?? '',
      'ธนาคาร': r.fp?.finance_institution ?? '',
      'วันขาย': r.sold_date ?? '',
      'ค้างมา (วัน)': r.open ? r.days : '',
      'ที่มา': r.sold_source === 'netsuite' ? 'NetSuite' : 'กรอกเอง',
      'ยอดที่ต้องจ่ายคืน': Number(r.amount ?? 0),
      'สถานะวงเงิน': r.open ? 'ยังไม่ปิด — ต้องจ่ายคืนธนาคาร' : `ปิดแล้ว · ${r.fp?.status ?? ''}`,
    }));
    // แถวรวม — ยอดที่ต้องจ่ายคืน (เฉพาะวงเงินที่ยังไม่ปิด) เหมือนป้ายยอดรวมบนหน้าจอ
    const hasTotal = shown.some((r: any) => r.open);
    if (hasTotal) {
      rows.push({
        'เลขตัวถัง': 'รวม', 'รุ่นรถ': '', 'วงเงิน': '', 'ธนาคาร': '', 'วันขาย': '',
        'ค้างมา (วัน)': '', 'ที่มา': '', 'ยอดที่ต้องจ่ายคืน': totalDue, 'สถานะวงเงิน': '',
      } as any);
    }
    const ws = XLSX.utils.json_to_sheet(rows);
    styleHeaderRow(ws);
    if (hasTotal) boldLastRow(ws, rows.length, 9);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Pending Chassis Movement');
    XLSX.writeFile(wb, `Pending_Chassis_Movement_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <Card>
      <CardContent className="p-0">
        <div className="px-4 py-3 border-b border-line space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-muted flex-1">
              รถที่ขายแล้วแต่วงเงินยังไม่ปิด — ต้องปิดวงเงินและจ่ายคืนธนาคาร
            </p>
            {shown.some((r: any) => r.open) && (
              <Badge variant="default">ยอดที่ต้องจ่ายคืน {fmtMoney(totalDue)}</Badge>
            )}
            <button
              type="button" onClick={exportExcel} disabled={shown.length === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 text-xs font-medium
                         text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download size={14} /> ส่งออก Excel
            </button>
          </div>

          {/* ชิปอายุค้าง — เห็นยอดแต่ละกลุ่มทันที กดแล้วกรองได้ */}
          <div className="flex flex-wrap items-center gap-1.5">
            {AGE_BANDS.map((b) => {
              const n = b.key === 'all' ? openRows.length : bandCount(b.key);
              const active = band === b.key;
              return (
                <button
                  key={b.key} type="button" onClick={() => setBand(b.key)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition ${
                    active ? 'border-brand bg-brand-light font-medium text-brand'
                           : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                >
                  {b.dot && <span className={`h-1.5 w-1.5 rounded-full ${b.dot}`} />}
                  {b.label}
                  <span className="tabular-nums text-gray-400">{n}</span>
                </button>
              );
            })}

            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <input maxLength={200}
                value={q} onChange={(e) => setQ(e.target.value)}
                placeholder="ค้นหา เลขตัวถัง · รุ่นรถ · เลขวงเงิน"
                className="h-8 w-56 rounded-lg border border-gray-200 px-2.5 text-sm outline-none transition
                           placeholder:text-gray-400 focus:border-brand focus:ring-4 focus:ring-brand/10"
              />
              {banks.length > 1 && (
                <select
                  value={bank} onChange={(e) => setBank(e.target.value)}
                  className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-sm outline-none focus:border-brand"
                >
                  <option value="">ทุกธนาคาร</option>
                  {banks.map((b: any) => <option key={b} value={b}>{b}</option>)}
                </select>
              )}
              {(q || band !== 'all' || bank) && (
                <button
                  type="button"
                  onClick={() => { setQ(''); setBand('all'); setBank(''); }}
                  className="h-8 rounded-lg border border-gray-200 px-2.5 text-xs text-gray-600 transition hover:bg-gray-50"
                >
                  ล้างตัวกรอง
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
          {doneRows.length > 0 && (
            <button
              type="button"
              onClick={() => setShowDone((v) => !v)}
              className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-600 transition hover:bg-gray-50"
            >
              {showDone ? 'ซ่อนที่ปิดแล้ว' : `แสดงที่ปิดแล้ว (${doneRows.length})`}
            </button>
          )}
          </div>
        </div>

        <table className="table-base">
          <thead>
            <tr>
              <th>เลขตัวถัง</th><th>รุ่นรถ</th><th>วงเงิน</th><th>ธนาคาร</th>
              <th>วันขาย</th>
              <th className="text-right">ค้างมา</th>
              <th>ที่มา</th>
              <th className="text-right">ยอดที่ต้องจ่ายคืน</th>
              <th>สถานะวงเงิน</th>
            </tr>
          </thead>
          <tbody>
            {pg.rows.map((r: any) => (
              <tr key={r.id} className={r.open ? 'bg-amber-50/60 hover:bg-amber-50' : 'hover:bg-gray-50'}>
                <td className="font-mono text-xs">{r.chassis_no}</td>
                <td>{r.model ?? '—'}</td>
                <td><Link to={`/tx/fp/${r.fp_id}`} className="text-brand hover:underline font-medium">{r.fp.name ?? r.fp.fp_no}</Link></td>
                <td className="text-xs">{r.fp.finance_institution ?? '—'}</td>
                <td>{fmtDate(r.sold_date)}</td>
                <td className="text-right tabular-nums">
                  {r.open ? (
                    <span className={
                      r.days >= 30 ? 'font-semibold text-red-600'
                        : r.days >= 15 ? 'font-medium text-amber-600'
                          : 'text-gray-600'
                    }>
                      {r.days} วัน
                    </span>
                  ) : <span className="text-gray-400">—</span>}
                </td>
                <td className="text-xs">{r.sold_source === 'netsuite' ? 'NetSuite' : 'กรอกเอง'}</td>
                <td className="text-right tabular-nums">{fmtMoney(r.amount)}</td>
                <td>
                  {r.open
                    ? <Badge variant="warn">ยังไม่ปิด — ต้องจ่ายคืนธนาคาร</Badge>
                    : <Badge variant="success">ปิดแล้ว · {r.fp.status}</Badge>}
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={9} className="text-center text-muted py-8">
                  {data.length === 0
                    ? '— ยังไม่มีรถที่บันทึกการขาย —'
                    : (q || band !== 'all' || bank)
                      ? 'ไม่พบรายการตามเงื่อนไขที่เลือก'
                      : '✓ ไม่มีงานค้าง — รถที่ขายแล้วปิดวงเงินครบทุกคัน'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <Pagination {...pg} unit="คัน" />
      </CardContent>
    </Card>
  );
}

// =====================================================================
// Stock Intransit Report — MoM 30Sep2026 (ไฟล์ screen-capture (52) บรรทัด 313-319)
//   "ลืมมาทำสับ LC อยากได้หน้าโชว์ว่ามีกี่ตัว ยังไม่ได้ทำตัวรับ/สับ LC"
//   = LC แม่ที่ยัง Open และคงเหลือรอรับ (amount_foreign) > 0 → ของยังระหว่างทาง ยังไม่แตก sub ครบ
// =====================================================================
const LC_INTRANSIT_CLOSED = ['Draft', 'Closed', 'Cancelled', 'Rejected', 'Converted'];

function StockIntransitReport() {
  const [q, setQ] = useState('');
  const [bank, setBank] = useState('');
  const { codes: bankCodes } = useBankCodes(); // ธนาคารทั้งหมดในระบบ (Bank Master)

  const { data = [] } = useQuery({
    queryKey: ['rep-stock-intransit'],
    queryFn: async () => {
      const { supabase } = await import('@/lib/supabase');
      const closedList = `(${LC_INTRANSIT_CLOSED.map((x) => `"${x}"`).join(',')})`;
      // LC แม่ (parent_lc_id null) ที่ยัง open และยังมีของคงเหลือรอรับ
      const { data: parents } = await supabase
        .from('letters_of_credit')
        .select('id, lc_no, finance_institution, beneficiary, currency, amount_foreign, amount, issue_date, status, conversion_rate')
        .is('parent_lc_id', null)
        .not('status', 'in', closedList)
        .gt('amount_foreign', 0)
        .order('issue_date');
      const rows = (parents ?? []) as any[];
      if (rows.length === 0) return [];
      // นับ sub-LC ที่ทำไปแล้วต่อแม่ + ยอดที่รับไปแล้ว
      const ids = rows.map((r) => r.id);
      const { data: subs } = await supabase
        .from('letters_of_credit')
        .select('parent_lc_id, amount_foreign')
        .in('parent_lc_id', ids);
      const subMap = new Map<string, { count: number; foreign: number }>();
      for (const sl of (subs ?? []) as any[]) {
        const m = subMap.get(sl.parent_lc_id) ?? { count: 0, foreign: 0 };
        m.count += 1; m.foreign += Number(sl.amount_foreign ?? 0);
        subMap.set(sl.parent_lc_id, m);
      }
      const today = new Date();
      return rows.map((r) => {
        const sub = subMap.get(r.id) ?? { count: 0, foreign: 0 };
        const remainingForeign = Number(r.amount_foreign ?? 0);
        // คงเหลือเป็นบาท = คงเหลือรอรับ × อัตราแลกเปลี่ยน · ถ้าสกุลเป็น THB ใช้ rate=1 เสมอ
        // (เลี่ยงค่า amount ที่เก็บไว้ซึ่งบางเรคคอร์ด rate ผิด เช่น THB แต่ rate=35.2)
        const rate = String(r.currency).toUpperCase() === 'THB' ? 1 : Number(r.conversion_rate ?? 1) || 1;
        const remainingThb = remainingForeign * rate;
        const days = r.issue_date
          ? Math.max(0, Math.floor((today.getTime() - new Date(r.issue_date).getTime()) / 86400000))
          : 0;
        return {
          ...r,
          subCount: sub.count,
          receivedForeign: sub.foreign,
          remainingForeign,
          remainingThb,
          originalForeign: remainingForeign + sub.foreign,
          days,
          neverSplit: sub.count === 0,
        };
      }).sort((a, b) => b.days - a.days); // ค้างนานสุดขึ้นก่อน
    },
  });

  const kw = q.trim().toLowerCase();
  const shown = data.filter((r: any) => {
    if (bank && r.finance_institution !== bank) return false;
    if (!kw) return true;
    return [r.lc_no, r.beneficiary].some((v) => String(v ?? '').toLowerCase().includes(kw));
  });
  const pg = usePaged(shown);

  const exportExcel = () => {
    const rows = shown.map((r: any) => ({
      'LC No': r.lc_no ?? '',
      'ธนาคาร': r.finance_institution ?? '',
      'ผู้รับผลประโยชน์': r.beneficiary ?? '',
      'วันเปิด LC': r.issue_date ?? '',
      'ค้างมา (วัน)': r.days,
      'สกุล': r.currency ?? '',
      'ยอดตาม LC': Number(r.originalForeign ?? 0),
      'รับแล้ว': Number(r.receivedForeign ?? 0),
      'คงเหลือ (สกุล LC)': Number(r.remainingForeign ?? 0),
      'คงเหลือ (เทียบบาท)': Number(r.remainingThb ?? 0),
      'จำนวน sub ที่ทำแล้ว': r.subCount,
      'สถานะ': r.neverSplit ? 'ยังไม่รับของเลย' : 'รับบางส่วน — ยังไม่ครบ',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    styleHeaderRow(ws);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Stock Intransit');
    XLSX.writeFile(wb, `Stock_Intransit_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <Card>
      <CardContent className="p-0">
        <div className="space-y-2.5 border-b border-line px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1">
              <p className="text-sm font-medium text-gray-800">Stock Intransit Report</p>
              <p className="text-[11px] text-muted">LC ที่ยังรับของไม่ครบ — ของยังระหว่างทาง (in-transit) · ยังไม่ได้ทำ sub-LC เพื่อรับรถ</p>
            </div>
            <button
              type="button" onClick={exportExcel} disabled={shown.length === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 text-xs font-medium
                         text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download size={14} /> ส่งออก Excel
            </button>
          </div>

          <div className="rounded-xl bg-gray-50/70 p-3">
            <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
              <RField label="Search">
                <input maxLength={200}
                  value={q} onChange={(e) => setQ(e.target.value)}
                  placeholder="LC No · ผู้รับผลประโยชน์"
                  className={RCTRL + ' w-60'}
                />
              </RField>
              <RField label="ธนาคาร">
                <select value={bank} onChange={(e) => setBank(e.target.value)} className={RCTRL + ' min-w-[130px] cursor-pointer'}>
                  <option value="">All</option>
                  {bankCodes.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </RField>
              {(q || bank) && (
                <button type="button" onClick={() => { setQ(''); setBank(''); }}
                  className="h-9 self-end rounded-lg border border-gray-200 px-2.5 text-xs text-gray-600 transition hover:bg-gray-50">
                  ล้างตัวกรอง
                </button>
              )}
            </div>
          </div>
        </div>

        <table className="table-base">
          <thead>
            <tr>
              <th>LC No</th><th>ธนาคาร</th><th>ผู้รับผลประโยชน์</th>
              <th>วันเปิด LC</th><th className="text-right">ค้างมา</th>
              <th className="text-right">ยอดตาม LC</th>
              <th className="text-right">รับแล้ว</th>
              <th className="text-right">คงเหลือ (สกุล LC)</th>
              <th className="text-right">คงเหลือ (เทียบบาท)</th>
              <th className="text-right">sub ที่ทำ</th>
              <th>สถานะ</th>
            </tr>
          </thead>
          <tbody>
            {pg.rows.map((r: any) => (
              <tr key={r.id} className={r.neverSplit ? 'bg-red-50/60 hover:bg-red-50' : 'bg-amber-50/40 hover:bg-amber-50'}>
                <td><Link to={`/tx/lc/${r.id}`} className="text-brand hover:underline font-medium">{r.lc_no}</Link></td>
                <td className="text-xs">{r.finance_institution ?? '—'}</td>
                <td>{r.beneficiary ?? '—'}</td>
                <td>{fmtDate(r.issue_date)}</td>
                <td className="text-right tabular-nums">
                  <span className={r.days >= 30 ? 'font-semibold text-red-600' : r.days >= 15 ? 'font-medium text-amber-600' : 'text-gray-600'}>
                    {r.days} วัน
                  </span>
                </td>
                <td className="text-right tabular-nums">{fmtMoney(r.originalForeign)} <span className="text-[10px] text-muted">{r.currency}</span></td>
                <td className="text-right tabular-nums">{fmtMoney(r.receivedForeign)} <span className="text-[10px] text-muted">{r.currency}</span></td>
                <td className="text-right tabular-nums font-medium">{fmtMoney(r.remainingForeign)} <span className="text-[10px] text-muted">{r.currency}</span></td>
                <td className="text-right tabular-nums">{fmtMoney(r.remainingThb)} <span className="text-[10px] text-muted">THB</span></td>
                <td className="text-right tabular-nums">{r.subCount}</td>
                <td>
                  {r.neverSplit
                    ? <Badge variant="warn">ยังไม่รับของเลย</Badge>
                    : <Badge variant="default">รับบางส่วน — ยังไม่ครบ</Badge>}
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={11} className="text-center text-muted py-8">
                  {data.length === 0
                    ? '✓ ไม่มี LC ค้างรับ — รับของครบทุกใบแล้ว'
                    : 'ไม่พบรายการตามเงื่อนไขที่เลือก'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <Pagination {...pg} unit="ใบ" />
      </CardContent>
    </Card>
  );
}

// ตัวควบคุมตัวกรองสไตล์เดียวกับ Standard Report (label เล็กด้านบน + กล่องเทา)
const RCTRL = 'h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-sm outline-none transition ' +
             'placeholder:text-gray-400 hover:border-gray-300 focus:border-brand focus:ring-4 focus:ring-brand/10';
function RField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col">
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">{label}</p>
      {children}
    </div>
  );
}

// =====================================================================
// Guarantor Report — ผู้ค้ำประกันรายนี้ค้ำประกันสัญญาตัวไหนบ้าง
//   MoM (ไฟล์ screen-capture (50) บรรทัด 1483/1867) — แท็บ Guarantee ของ MA/CA
//   ดึงจาก ma_guarantors + ca_guarantors · จัดกลุ่มตามผู้ค้ำ (เลขบัตร/เลขภาษี · fallback ชื่อ)
// =====================================================================
function GuarantorReport() {
  const [q, setQ] = useState('');
  const [fType, setFType] = useState('');   // ประเภทผู้ค้ำ
  const [fLevel, setFLevel] = useState(''); // MA / CA
  const [fBank, setFBank] = useState('');   // ธนาคาร
  const [fStatus, setFStatus] = useState(''); // สถานะสัญญา
  const { codes: bankCodes } = useBankCodes(); // ธนาคารทั้งหมดในระบบ (Bank Master)
  const { data = [] } = useQuery({
    queryKey: ['rep-guarantor'],
    queryFn: async () => {
      const { supabase } = await import('@/lib/supabase');
      const [caG, maG] = await Promise.all([
        supabase.from('ca_guarantors')
          .select('ca_id, type, name, company_name, id_card_or_tax_id, amount, expiry_date, credit_agreements(ca_name, contract_number, finance_institution, status)'),
        supabase.from('ma_guarantors')
          .select('ma_id, type, name, company_name, id_card_or_tax_id, amount, expiry_date, master_agreements(ma_name, finance_institution, status)'),
      ]);
      const rows: any[] = [];
      for (const g of (caG.data ?? []) as any[]) {
        const ca = g.credit_agreements ?? {};
        rows.push({
          guarName: g.name ?? '—', company: g.company_name ?? null, type: g.type ?? '—',
          idno: g.id_card_or_tax_id ?? null, amount: g.amount, expiry: g.expiry_date,
          level: 'CA', contractId: g.ca_id,
          contractName: [ca.ca_name, ca.contract_number].filter(Boolean).join(' · ') || '—',
          bank: ca.finance_institution ?? '—', status: ca.status ?? '—', route: `/ca/${g.ca_id}`,
        });
      }
      for (const g of (maG.data ?? []) as any[]) {
        const ma = g.master_agreements ?? {};
        rows.push({
          guarName: g.name ?? '—', company: g.company_name ?? null, type: g.type ?? '—',
          idno: g.id_card_or_tax_id ?? null, amount: g.amount, expiry: g.expiry_date,
          level: 'MA', contractId: g.ma_id, contractName: ma.ma_name ?? '—',
          bank: ma.finance_institution ?? '—', status: ma.status ?? '—', route: `/ma/${g.ma_id}`,
        });
      }
      // จัดกลุ่มตามผู้ค้ำ: key = เลขบัตร/ภาษี ถ้าไม่มีใช้ชื่อ
      const key = (r: any) => (r.idno && String(r.idno).trim()) || r.guarName;
      rows.sort((a, b) => {
        const ka = key(a), kb = key(b);
        if (ka !== kb) return ka < kb ? -1 : 1;
        return a.level < b.level ? -1 : 1;
      });
      return rows;
    },
  });

  const statuses = [...new Set(data.map((r: any) => r.status).filter((x: any) => x && x !== '—'))].sort();
  const kw = q.trim().toLowerCase();
  const shown = data.filter((r: any) => {
    if (fType && r.type !== fType) return false;
    if (fLevel && r.level !== fLevel) return false;
    if (fBank && r.bank !== fBank) return false;
    if (fStatus && r.status !== fStatus) return false;
    if (!kw) return true;
    return [r.guarName, r.company, r.idno, r.contractName].some((v: any) => String(v ?? '').toLowerCase().includes(kw));
  });
  const distinctGuarantors = new Set(shown.map((r: any) => (r.idno && String(r.idno).trim()) || r.guarName)).size;
  const pg = usePaged(shown);

  const keyOf = (r: any) => (r.idno && String(r.idno).trim()) || r.guarName;

  const exportExcel = () => {
    const rows = shown.map((r: any) => ({
      'ผู้ค้ำประกัน': r.company || r.guarName || '',
      'ประเภท': r.type ?? '',
      'ผู้มีอำนาจลงนาม': (r.type || '').includes('นิติบุคคล') && r.guarName && r.guarName !== '—' ? r.guarName : '',
      'เลขบัตร/เลขภาษี': r.idno ?? '',
      'ระดับ': r.level,
      'สัญญาที่ค้ำ': r.contractName ?? '',
      'ธนาคาร': r.bank ?? '',
      'วงเงินค้ำ': r.amount != null ? Number(r.amount) : '',
      'วันหมดอายุค้ำ': r.expiry ?? '',
      'สถานะสัญญา': r.status ?? '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    styleHeaderRow(ws);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Guarantor');
    XLSX.writeFile(wb, `Guarantor_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <Card>
      <CardContent className="p-0">
        <div className="space-y-2.5 border-b border-line px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1">
              <p className="text-sm font-medium text-gray-800">Guarantor Report</p>
              <p className="text-[11px] text-muted">ผู้ค้ำประกันแต่ละรายค้ำประกันสัญญา (MA / CA)</p>
            </div>
            <button
              type="button" onClick={exportExcel} disabled={shown.length === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 text-xs font-medium
                         text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download size={14} /> ส่งออก Excel
            </button>
          </div>

          <div className="rounded-xl bg-gray-50/70 p-3">
            <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
              <RField label="Search">
                <input maxLength={200}
                  value={q} onChange={(e) => setQ(e.target.value)}
                  placeholder="ชื่อผู้ค้ำ · เลขบัตร/ภาษี · สัญญา"
                  className={RCTRL + ' w-60'}
                />
              </RField>
              <RField label="ประเภท">
                <select value={fType} onChange={(e) => setFType(e.target.value)} className={RCTRL + ' min-w-[150px] cursor-pointer'}>
                  <option value="">All</option>
                  <option value="บุคคลค้ำประกัน">บุคคลค้ำประกัน</option>
                  <option value="นิติบุคคลค้ำประกัน">นิติบุคคลค้ำประกัน</option>
                </select>
              </RField>
              <RField label="ระดับ">
                <select value={fLevel} onChange={(e) => setFLevel(e.target.value)} className={RCTRL + ' min-w-[110px] cursor-pointer'}>
                  <option value="">All</option>
                  <option value="MA">MA</option>
                  <option value="CA">CA</option>
                </select>
              </RField>
              <RField label="ธนาคาร">
                <select value={fBank} onChange={(e) => setFBank(e.target.value)} className={RCTRL + ' min-w-[130px] cursor-pointer'}>
                  <option value="">All</option>
                  {bankCodes.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </RField>
              <RField label="สถานะสัญญา">
                <select value={fStatus} onChange={(e) => setFStatus(e.target.value)} className={RCTRL + ' min-w-[130px] cursor-pointer'}>
                  <option value="">All</option>
                  {statuses.map((st: any) => <option key={st} value={st}>{st}</option>)}
                </select>
              </RField>
              {(q || fType || fLevel || fBank || fStatus) && (
                <button type="button" onClick={() => { setQ(''); setFType(''); setFLevel(''); setFBank(''); setFStatus(''); }}
                  className="h-9 self-end rounded-lg border border-gray-200 px-2.5 text-xs text-gray-600 transition hover:bg-gray-50">
                  ล้างตัวกรอง
                </button>
              )}
            </div>
          </div>
        </div>

        <table className="table-base">
          <thead>
            <tr>
              <th>ผู้ค้ำประกัน</th><th>ประเภท</th><th className="whitespace-nowrap">ผู้มีอำนาจลงนาม</th><th className="whitespace-nowrap">เลขบัตร/เลขภาษี</th>
              <th>ระดับ</th><th>สัญญาที่ค้ำ</th><th>ธนาคาร</th>
              <th className="text-right">วงเงินค้ำ</th><th>วันหมดอายุค้ำ</th><th>สถานะสัญญา</th>
            </tr>
          </thead>
          <tbody>
            {pg.rows.map((r: any, i: number) => {
              const prev = pg.rows[i - 1] as any;
              const firstOfGroup = !prev || keyOf(prev) !== keyOf(r);
              return (
                <tr key={`${r.level}-${r.contractId}-${i}`}>
                  <td className={firstOfGroup ? 'font-medium' : ''}>
                    {r.company || (r.guarName && r.guarName !== '—' ? r.guarName : '—')}
                  </td>
                  <td className="text-xs">{r.type || '—'}</td>
                  <td className="text-xs">{(r.type || '').includes('นิติบุคคล')
                    ? ((r.guarName && r.guarName !== '—') ? r.guarName : '—')
                    : '—'}</td>
                  <td className="font-mono text-xs">{r.idno ?? '—'}</td>
                  <td><Badge variant={r.level === 'MA' ? 'default' : 'success'}>{r.level}</Badge></td>
                  <td><Link to={r.route} className="text-brand hover:underline font-medium">{r.contractName}</Link></td>
                  <td className="text-xs">{r.bank}</td>
                  <td className="text-right tabular-nums">{r.amount != null ? fmtMoney(r.amount) : '—'}</td>
                  <td>{r.expiry ? fmtDate(r.expiry) : '—'}</td>
                  <td className="text-xs">{r.status}</td>
                </tr>
              );
            })}
            {shown.length === 0 && (
              <tr><td colSpan={10} className="text-center text-muted py-8">
                {data.length === 0 ? '— ยังไม่มีข้อมูลผู้ค้ำประกัน —' : 'ไม่พบรายการตามเงื่อนไขที่ค้นหา'}
              </td></tr>
            )}
          </tbody>
        </table>
        <Pagination {...pg} unit="รายการ" />
      </CardContent>
    </Card>
  );
}

const LEASE_LEGS = ['bb', 'add', 'remeasure', 'termination', 'repayment', 'eb'] as const;
type LeaseLeg = typeof LEASE_LEGS[number];
// รวม movement แต่ละ leg จากชุดสัญญา
function aggLeaseLegs(rows: any[], pick: (r: any) => any) {
  const o: Record<string, number> = {};
  for (const k of LEASE_LEGS) o[k] = rows.reduce((x, r) => x + Number(pick(r)[k] || 0), 0);
  return o;
}

function LeaseReport() {
  const today = new Date();
  const [asOf, setAsOf] = useState<string>(today.toISOString().slice(0, 10));
  const [asOfMonth, setAsOfMonth] = useState('');   // As of รายเดือน (YYYY-MM)
  const [assetType, setAssetType] = useState('');
  const [modeFilter, setModeFilter] = useState('');
  const [subsid, setSubsid] = useState('');   // บริษัทที่เจาะดู ('' = ดูเฉพาะยอดรวม)
  const [q, setQ] = useState('');

  // เลือกเดือน → As of = วันสุดท้ายของเดือนนั้น
  const applyMonth = (ym: string) => {
    setAsOfMonth(ym);
    if (!ym) return;
    const [y, m] = ym.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    setAsOf(`${ym}-${String(lastDay).padStart(2, '0')}`);
  };

  // 2 ช่วงตามฟอร์แมต SUM (TFRS16): ปีก่อน (เต็มปี) → ปีปัจจุบันถึง As of
  const asOfYear = Number(asOf.slice(0, 4));
  const priorYear = asOfYear - 1;
  const p1from = `${priorYear}-01-01`, p1to = `${priorYear}-12-31`;
  const p2from = `${asOfYear}-01-01`, p2to = asOf;

  const { data: raw1 = [] } = useQuery({
    queryKey: ['rep-lease-move', p1from, p1to],
    queryFn: () => getLeaseMovementSummary(p1from, p1to),
  });
  const { data: raw2 = [] } = useQuery({
    queryKey: ['rep-lease-move', p2from, p2to],
    queryFn: () => getLeaseMovementSummary(p2from, p2to),
  });

  const assetTypes = [...new Set([...raw1, ...raw2].map((r) => r.assetType).filter((x) => x && x !== '—'))].sort();
  const kw = q.trim().toLowerCase();
  const flt = (rows: any[]) => rows.filter((r) =>
    (!assetType || r.assetType === assetType) &&
    (!modeFilter || r.mode === modeFilter) &&
    (!kw || r.ref.toLowerCase().includes(kw)));
  const data1 = flt(raw1);
  const data2 = flt(raw2);

  // รายชื่อกลุ่ม (subsidiary) เรียง A→Z · '—' ไว้ท้าย
  const groups = [...new Set([...data1, ...data2].map((r) => r.subsidiary || '—'))]
    .sort((a, b) => (a === '—' ? 1 : b === '—' ? -1 : a < b ? -1 : 1));

  // สเปกบรรทัด movement (ซ้อน 2 ช่วง) — src 1 = ปีก่อน · 2 = ปีปัจจุบัน
  const fmtAsOfLabel = fmtDate(asOf);
  const lineSpecs: { label: string; leg: LeaseLeg; src: 1 | 2; bold?: boolean }[] = [
    { label: `BB 1 ม.ค. ${priorYear}`, leg: 'bb', src: 1, bold: true },
    { label: `Addition (${priorYear})`, leg: 'add', src: 1 },
    { label: `Remeasurement (${priorYear})`, leg: 'remeasure', src: 1 },
    { label: `Lease Termination (${priorYear})`, leg: 'termination', src: 1 },
    { label: `Repayment (${priorYear})`, leg: 'repayment', src: 1 },
    { label: `EB 31 ธ.ค. ${priorYear}`, leg: 'eb', src: 1, bold: true },
    { label: `Addition (${asOfYear})`, leg: 'add', src: 2 },
    { label: `Remeasurement (${asOfYear})`, leg: 'remeasure', src: 2 },
    { label: `Lease Termination (${asOfYear})`, leg: 'termination', src: 2 },
    { label: `Repayment (${asOfYear})`, leg: 'repayment', src: 2 },
    { label: `EB ${fmtAsOfLabel}`, leg: 'eb', src: 2, bold: true },
  ];

  // คำนวณ net/deferred ต่อกลุ่มต่อช่วง
  const blockFor = (rows1: any[], rows2: any[]) => ({
    net1: aggLeaseLegs(rows1, (r) => r.net), def1: aggLeaseLegs(rows1, (r) => r.deferred),
    net2: aggLeaseLegs(rows2, (r) => r.net), def2: aggLeaseLegs(rows2, (r) => r.deferred),
  });
  // คืนค่า [LL, Deferred(แสดงติดลบ), Net] ของบรรทัดหนึ่ง
  const lineVals = (blk: ReturnType<typeof blockFor>, spec: { leg: LeaseLeg; src: 1 | 2 }) => {
    const net = spec.src === 1 ? blk.net1 : blk.net2;
    const def = spec.src === 1 ? blk.def1 : blk.def2;
    return { ll: net[spec.leg] + def[spec.leg], defDisp: -def[spec.leg], net: net[spec.leg] };
  };

  const lineSpecsCurrentOnly: typeof lineSpecs = [
    { label: `BB 1 ม.ค. ${asOfYear}`, leg: 'eb', src: 1, bold: true },   // = EB ปีก่อน (= 0) = ยอดต้นปีปัจจุบัน
    { label: 'Addition', leg: 'add', src: 2 },
    { label: 'Remeasurement', leg: 'remeasure', src: 2 },
    { label: 'Lease Termination', leg: 'termination', src: 2 },
    { label: 'Repayment', leg: 'repayment', src: 2 },
    { label: `EB ${fmtAsOfLabel}`, leg: 'eb', src: 2, bold: true },
  ];

  const hasData = data1.length > 0 || data2.length > 0;
  const cell = (v: number) => <td className="text-right tabular-nums">{v < 0 ? `(${fmtMoney(-v)})` : fmtMoney(v)}</td>;

  const exportExcel = () => {
    const NUM_FMT = '#,##0.00;(#,##0.00)'; // พันคั่น + ค่าลบในวงเล็บ (เหมือนหน้าจอ)
    const applyNumFmt = (ws: any, cols: number[]) => {
      const range = XLSX.utils.decode_range(ws['!ref']);
      for (let R = range.s.r + 1; R <= range.e.r; R++) {
        for (const C of cols) {
          const ref = XLSX.utils.encode_cell({ r: R, c: C });
          if (ws[ref] && typeof ws[ref].v === 'number') ws[ref].z = NUM_FMT;
        }
      }
    };
    const rows: any[] = [];
    const push = (group: string, blk: ReturnType<typeof blockFor>) => {
      // ทุกบล็อกแบบปีปัจจุบัน (BB = ยอดต้นปี → เคลื่อนไหวปีนี้ → EB) ให้เท่ากันทุกบริษัท
      for (const spec of lineSpecsCurrentOnly) {
        const v = lineVals(blk, spec);
        rows.push({ 'กลุ่ม (Subsidiary)': group, 'Movement': spec.label, 'LL': v.ll, 'Deferred Interest': v.defDisp, 'Net': v.net });
      }
    };
    for (const g of groups) push(g, blockFor(data1.filter((r) => (r.subsidiary || '—') === g), data2.filter((r) => (r.subsidiary || '—') === g)));
    // รวมทั้งหมดเฉพาะเมื่อมีหลายกลุ่ม (เหมือนหน้าจอ)
    if (groups.length > 1) push('รวมทั้งหมด', blockFor(data1, data2));
    // รายสัญญา (ช่วงปัจจุบัน · Net)
    const perC = data2.map((r) => ({
      'กลุ่ม': r.subsidiary || '—', 'สัญญา': r.ref, 'ประเภท': r.mode, 'Asset Type': r.assetType,
      'ต้นงวด (Net)': Number(r.net.bb || 0), 'Addition': Number(r.net.add || 0),
      'Remeasurement': Number(r.net.remeasure || 0), 'Lease Termination': Number(r.net.termination || 0),
      'Repayment': Number(r.net.repayment || 0), 'ปลายงวด (Net)': Number(r.net.eb || 0),
    }));
    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(rows); styleHeaderRow(ws1);
    ws1['!cols'] = [{ wch: 16 }, { wch: 24 }, { wch: 16 }, { wch: 16 }, { wch: 16 }];
    applyNumFmt(ws1, [2, 3, 4]);
    XLSX.utils.book_append_sheet(wb, ws1, 'Movement (SUM)');
    const ws2 = XLSX.utils.json_to_sheet(perC); styleHeaderRow(ws2);
    ws2['!cols'] = [{ wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 14 }];
    applyNumFmt(ws2, [4, 5, 6, 7, 8, 9]);
    XLSX.utils.book_append_sheet(wb, ws2, 'By Contract');
    XLSX.writeFile(wb, `Lease_Movement_asof_${asOf}.xlsx`);
  };

  // บล็อก movement หนึ่งกลุ่ม (ซ้อน 2 ช่วง)
  const renderBlock = (title: string, blk: ReturnType<typeof blockFor>, isTotal = false) => (
    <>
      <tr className={isTotal ? 'bg-brand-light font-bold' : 'bg-soft font-semibold'}>
        <td colSpan={4}>{isTotal ? '▣ ' : ''}{title}</td>
      </tr>
      {lineSpecsCurrentOnly.map((spec, i) => {
        const v = lineVals(blk, spec);
        return (
          <tr key={`${title}-${i}`} className={spec.bold ? 'font-semibold border-t border-gray-200' : ''}>
            <td className="pl-6">{spec.label}</td>
            {cell(v.ll)}{cell(v.defDisp)}{cell(v.net)}
          </tr>
        );
      })}
    </>
  );

  return (
    <Card>
      <CardContent className="p-0">
        <div className="space-y-2.5 border-b border-line px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1">
              <p className="text-sm font-medium text-gray-800">Lease Movement</p>
            </div>
            <button type="button" onClick={exportExcel} disabled={!hasData}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 text-xs font-medium
                         text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50">
              <Download size={14} /> ส่งออก Excel
            </button>
          </div>
          <div className="rounded-xl bg-gray-50/70 p-3">
            <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
              <RField label="As of (รายเดือน)">
                <input type="month" value={asOfMonth} onChange={(e) => applyMonth(e.target.value)} className={RCTRL + ' w-40'} />
              </RField>
              <RField label="As of (วันที่)">
                <input type="date" value={asOf} onChange={(e) => { setAsOf(e.target.value); setAsOfMonth(''); }} className={RCTRL + ' w-40'} />
              </RField>
              <RField label="Asset Type">
                <select value={assetType} onChange={(e) => setAssetType(e.target.value)} className={RCTRL + ' min-w-[140px] cursor-pointer'}>
                  <option value="">All</option>
                  {assetTypes.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              </RField>
              <RField label="ประเภท">
                <select value={modeFilter} onChange={(e) => setModeFilter(e.target.value)} className={RCTRL + ' min-w-[150px] cursor-pointer'}>
                  <option value="">All</option>
                  <option value="Hire Purchase">Hire Purchase</option>
                  <option value="Leasing">Leasing</option>
                  <option value="Leasing Other">Leasing Other</option>
                </select>
              </RField>
              {groups.length > 1 && (
                <RField label="บริษัท (Subsidiary)">
                  <select value={subsid} onChange={(e) => setSubsid(e.target.value)} className={RCTRL + ' min-w-[160px] cursor-pointer'}>
                    <option value="">▣ ยอดรวม (ทุกบริษัท)</option>
                    {groups.map((g) => <option key={g} value={g}>{g === '—' ? 'ไม่ระบุนิติบุคคล' : g}</option>)}
                  </select>
                </RField>
              )}
              <RField label="Search">
                <input maxLength={100} value={q} onChange={(e) => setQ(e.target.value)} placeholder="เลขสัญญา" className={RCTRL + ' w-40'} />
              </RField>
              {(assetType || modeFilter || subsid || q) && (
                <button type="button" onClick={() => { setAssetType(''); setModeFilter(''); setSubsid(''); setQ(''); }}
                  className="h-9 self-end rounded-lg border border-gray-200 px-2.5 text-xs text-gray-600 transition hover:bg-gray-50">ล้างตัวกรอง</button>
              )}
            </div>
          </div>
        </div>

        {/* Movement แบบ SUM — แยกกลุ่ม + รวมทั้งหมด */}
        <table className="table-base">
          <thead>
            <tr>
              <th>Movement lease liabilities</th>
              <th className="text-right">LL</th>
              <th className="text-right">Deferred Interest</th>
              <th className="text-right">Net</th>
            </tr>
          </thead>
          <tbody>
            {!hasData && <tr><td colSpan={4} className="text-center text-muted py-6">ไม่มีความเคลื่อนไหวในช่วงที่เลือก</td></tr>}
            {/* หลายบริษัท → แสดงยอดรวมเสมอ · เลือกบริษัทจาก dropdown เพื่อเจาะดูรายละเอียด */}
            {hasData && groups.length > 1 && renderBlock('รวมทั้งหมด', blockFor(data1, data2), true)}
            {hasData && groups.length > 1 && subsid && groups.includes(subsid) &&
              renderBlock(subsid === '—' ? 'ไม่ระบุนิติบุคคล' : subsid,
                blockFor(data1.filter((r) => (r.subsidiary || '—') === subsid), data2.filter((r) => (r.subsidiary || '—') === subsid)))}
            {/* บริษัทเดียว → ไม่มียอดรวมแยก แสดงบล็อกเดียว */}
            {hasData && groups.length === 1 && renderBlock(groups[0] === '—' ? 'ไม่ระบุนิติบุคคล' : groups[0],
              blockFor(data1, data2))}
          </tbody>
        </table>

        {/* รายสัญญา ช่วงปัจจุบัน (Net) — แสดงเมื่อเลือกบริษัท หรือมีบริษัทเดียว */}
        {(() => {
          const drill = groups.length > 1 ? subsid : (groups[0] ?? '');
          const showPerC = groups.length <= 1 || !!subsid;
          const perCRows = showPerC
            ? data2.filter((r) => groups.length <= 1 || (r.subsidiary || '—') === drill)
            : [];
          if (!hasData) return null;
          if (!showPerC) {
            return (
              <div className="px-4 py-6 text-center text-sm text-muted">
                เลือกบริษัทจากช่อง “บริษัท (Subsidiary)” ด้านบน เพื่อดูรายสัญญา
              </div>
            );
          }
          return (
            <>
              <div className="px-4 pt-4">
                <p className="mb-1 text-xs font-semibold text-gray-700">
                  แยกรายสัญญา · ช่วงปัจจุบัน ({asOfYear}) — เงินต้น (Net)
                  {drill && drill !== '—' && <span className="ml-1 text-gray-500">· {drill}</span>}
                </p>
              </div>
              <table className="table-base">
                <thead>
                  <tr>
                    <th>กลุ่ม</th><th>สัญญา</th><th>ประเภท</th><th>Asset Type</th>
                    <th className="text-right">ต้นงวด</th><th className="text-right">Addition</th>
                    <th className="text-right">Remeasure</th><th className="text-right">Termination</th>
                    <th className="text-right">Repayment</th><th className="text-right">ปลายงวด</th>
                  </tr>
                </thead>
                <tbody>
                  {perCRows.map((r) => (
                    <tr key={r.id} className="hover:bg-gray-50">
                      <td className="text-xs">{r.subsidiary || '—'}</td>
                      <td className="font-medium">{r.ref}</td>
                      <td><Badge variant={r.mode === 'Hire Purchase' ? 'brand' : 'default'}>{r.mode}</Badge></td>
                      <td className="text-xs">{r.assetType}</td>
                      {cell(r.net.bb)}{cell(r.net.add)}{cell(r.net.remeasure)}{cell(r.net.termination)}{cell(r.net.repayment)}{cell(r.net.eb)}
                    </tr>
                  ))}
                  {perCRows.length === 0 && <tr><td colSpan={10} className="text-center text-muted py-6">ไม่มีความเคลื่อนไหวในช่วงปัจจุบัน</td></tr>}
                </tbody>
              </table>
            </>
          );
        })()}
      </CardContent>
    </Card>
  );
}

function FinancialPlaceholder() {
  return (
    <Card>
      <CardContent className="py-12 text-center">
        <div className="text-4xl mb-3">📊</div>
        <h3 className="font-semibold mb-1">Financial Report</h3>
        <p className="text-muted text-sm max-w-md mx-auto">
          รายงานงบการเงิน (จัดกลุ่ม Loan/Lease, หมายเหตุประกอบงบ, กระแสเงินสด)
          ส่วนนี้ยังไม่ยืนยันว่าจะอยู่ในระบบนี้หรือออกจาก NetSuite จึงทำเป็น placeholder ไว้ก่อน
          ระบบนี้เป็นแหล่งข้อมูล (Schedule, Movement, JE) ส่งต่อให้ NetSuite ออกงบ
        </p>
      </CardContent>
    </Card>
  );
}

// ═══════════════════════════════════════════════════════════════
// รายงานมาตรฐาน 6 ฉบับ ตามแบบฟอร์มที่ลูกค้ากำหนด
// ═══════════════════════════════════════════════════════════════

function StdMaReport() {
  const { data = [], isLoading } = useQuery({ queryKey: ['std-ma'], queryFn: getMaReport });
  const cols: ReportCol<MaReportRow>[] = [
    { key: 'no', label: "No.", kind: 'number' },
    { key: 'company', label: "Company" },
    { key: 'maName', label: "Master Agreement Name", min: 140,
      render: (r) => <span className="font-medium text-gray-800">{r.maName}</span> },
    { key: 'fiType', label: "Finance Institution Type" },
    { key: 'fiName', label: "Finance Institution Name" },
    { key: 'startDate', label: "Start Date", kind: 'date' },
    { key: 'endDate', label: "End Date", kind: 'date' },
    { key: 'status', label: "Status", render: (r) => <Badge variant={r.status === 'Approved' ? 'success' : 'default'}>{r.status}</Badge> },
    { key: 'deRatio', label: "D/E Ratio" },
    { key: 'dscrRatio', label: "DSCR Ratio" },
    { key: 'otherRequirement', label: "Other Requirement", min: 160 },
    { key: 'consentWaiver', label: "Consent / Waiver", min: 140 },
    { key: 'guarantee', label: "Guarantee", min: 140 },
    { key: 'collateral', label: "Collateral", min: 140 },
    { key: 'creditLine', label: "Credit Line", kind: 'money' },
    { key: 'utilization', label: "Line Utilization", kind: 'money' },
    { key: 'remaining', label: "Remaining Credit Line", kind: 'money' },
    { key: 'childSubsidiary', label: "Subsidiary" },
    { key: 'childCreditLine', label: "Credit Line (Child)", kind: 'money' },
    { key: 'childUtilization', label: "Line Utilization (Child)", kind: 'money' },
    { key: 'childRemaining', label: "Remaining Credit Line (Child)", kind: 'money' },
  ];
  return (
    <StandardReport
      title="Master Agreement Report"
      description="สัญญาวงเงินหลักทั้งหมด พร้อมเงื่อนไข ผู้ค้ำประกัน หลักประกัน และการจัดสรรวงเงินให้บริษัทย่อย"
      columns={cols} rows={data} isLoading={isLoading} unit="สัญญา"
      hideSearch
      filters={[
        { key: 'maName', label: "Master Agreement Name", kind: 'text' },
        { key: 'company', label: "Company" },
        { key: 'fiType', label: "Finance Institution Type" },
        { key: 'fiName', label: "Finance Institution Name" },
        { key: 'startDate', label: "Start Date", kind: 'dateRange' },
        { key: 'endDate', label: "End Date", kind: 'dateRange' },
        { key: 'status', label: "Status" },
      ]}
    />
  );
}

function StdCaReport() {
  const { data = [], isLoading } = useQuery({ queryKey: ['std-ca'], queryFn: getCaReport });
  const cols: ReportCol<CaReportRow>[] = [
    { key: 'no', label: "No.", kind: 'number' },
    { key: 'subsidiary', label: "Subsidiary" },
    { key: 'caName', label: "Credit Agreement Name", min: 150,
      render: (r) => <span className="font-medium text-gray-800">{r.caName}</span> },
    { key: 'caNumber', label: "Credit Agreement Number" },
    { key: 'maName', label: "Master Agreement Name", min: 130 },
    { key: 'fiType', label: "Finance Institution Type" },
    { key: 'fiName', label: "Finance Institution Name" },
    { key: 'facilityType', label: "Facility Type" },
    { key: 'purpose', label: "Purpose", min: 140 },
    { key: 'creditType', label: "Credit Type" },
    { key: 'startDate', label: "Start Date", kind: 'date' },
    { key: 'endDate', label: "End Date", kind: 'date' },
    { key: 'status', label: "Status", render: (r) => <Badge variant={r.status === 'Approved' ? 'success' : 'default'}>{r.status}</Badge> },
    { key: 'interestType', label: "Interest Type" },
    { key: 'interestRate', label: "Interest Rate (%)", kind: 'percent' },
    { key: 'creditLineForeign', label: "Credit Line (Currency)", kind: 'money' },
    { key: 'currency', label: "Currency" },
    { key: 'fxRate', label: "Conversion Rate", kind: 'number' },
    { key: 'creditLine', label: "Credit Line", kind: 'money' },
    { key: 'utilization', label: "Line Utilization", kind: 'money' },
    { key: 'remaining', label: "Remaining Credit Line", kind: 'money' },
  ];
  return (
    <StandardReport
      title="Credit Agreement Report"
      description="วงเงินสินเชื่อทุกประเภท พร้อมเงื่อนไขดอกเบี้ยและยอดใช้วงเงิน"
      columns={cols} rows={data} isLoading={isLoading} unit="วงเงิน" subtotalBy="currency"
      hideSearch
      filters={[
        { key: 'caName', label: "Credit Agreement Name", kind: 'text' },
        { key: 'subsidiary', label: "Subsidiary" },
        { key: 'fiType', label: "Finance Institution Type" },
        { key: 'facilityType', label: "Facility Type" },
        { key: 'creditType', label: "Credit Type" },
        { key: 'status', label: "Status" },
        { key: 'startDate', label: "Report Period", kind: 'dateRange' },
      ]}
    />
  );
}

function StdTxReport() {
  const { data = [], isLoading } = useQuery({ queryKey: ['std-tx'], queryFn: getTxReport });
  const cols: ReportCol<TxReportRow>[] = [
    { key: 'no', label: "No.", kind: 'number' },
    { key: 'subsidiary', label: "Subsidiary" },
    { key: 'txName', label: "Transaction Name", min: 150,
      render: (r) => <span className="font-medium text-gray-800">{r.txName}</span> },
    { key: 'txNumber', label: "Transaction Number" },
    { key: 'caName', label: "Credit Agreement Name", min: 130 },
    { key: 'fiType', label: "Finance Institution Type" },
    { key: 'fiName', label: "Finance Institution Name" },
    { key: 'facilityType', label: "Facility Type" },
    { key: 'status', label: "Status" },
    { key: 'transactionDate', label: "Transaction Date", kind: 'date' },
    { key: 'maturityDate', label: "Maturity Date", kind: 'date' },
    { key: 'term', label: "Term", kind: 'number' },
    { key: 'termType', label: "Term Type" },
    { key: 'interestType', label: "Interest Type / Fee Type" },
    { key: 'interestRate', label: "Interest Rate / Fee Rate (%)", kind: 'percent' },
    { key: 'amountForeign', label: "Transaction Amount (Currency)", kind: 'money' },
    { key: 'currency', label: "Currency" },
    { key: 'fxRate', label: "Conversion Rate", kind: 'number' },
    { key: 'amount', label: "Transaction Amount", kind: 'money' },
    { key: 'referenceContract', label: "Reference Contract", min: 120 },
    { key: 'chassis', label: "Chassis", min: 160 },
  ];
  return (
    <StandardReport
      title="Credit Transaction Report"
      description="รายการเบิกใช้วงเงินทุกประเภทรวมกัน — ตั๋วสัญญาใช้เงิน · หนังสือค้ำประกัน · เลตเตอร์ออฟเครดิต · สินเชื่อรถ · เงินเบิกเกินบัญชี · ทรัสต์รีซีท · สัญญาซื้อขายเงินตราล่วงหน้า · เงินกู้ · สัญญาเช่า"
      columns={cols} rows={data} isLoading={isLoading} subtotalBy="currency"
      hideSearch
      filters={[
        { key: 'txName', label: "Transaction Name", kind: 'text' },
        { key: 'subsidiary', label: "Subsidiary" },
        { key: 'fiType', label: "Finance Institution Type" },
        { key: 'facilityType', label: "Facility Type" },
        { key: 'status', label: "Status" },
        { key: 'transactionDate', label: "Report Period", kind: 'dateRange' },
      ]}
    />
  );
}

function StdCarStockReport() {
  const { data = [], isLoading } = useQuery({ queryKey: ['std-car'], queryFn: getCarStockReport });
  const cols: ReportCol<CarStockRow>[] = [
    { key: 'no', label: "No.", kind: 'number' },
    { key: 'subsidiary', label: "Subsidiary" },
    { key: 'chassis', label: "Chassis", min: 160,
      render: (r) => <span className="font-mono">{r.chassis}</span> },
    { key: 'carModel', label: "Car Model", min: 150 },
    { key: 'status', label: "Status",
      render: (r) => <Badge variant={r.status === 'ขายแล้ว' ? 'success' : 'default'}>{r.status}</Badge> },
    { key: 'originalLocation', label: "Original Location", min: 120 },
    { key: 'currentLocation', label: "Current Location", min: 120 },
    { key: 'fpNumber', label: "FP Number", min: 120 },
    { key: 'pnNumber', label: "PN Number", min: 120 },
    { key: 'trNumber', label: "TR Number", min: 120 },
    { key: 'lnNumber', label: "LN Number", min: 120 },
    { key: 'latestNumber', label: "Latest Number", min: 120 },
    { key: 'curtailDays', label: 'Curtailment (Days)', kind: 'number' },
    { key: 'curtailPct', label: 'Curtailment (%)', kind: 'percent' },
    { key: 'curtailAmount', label: 'Curtailment Amount', kind: 'money' },
    { key: 'startDate', label: 'Start Date', kind: 'date' },
    { key: 'dueDate', label: 'Due Date', kind: 'date' },
    { key: 'paidDate', label: 'Paid Date', kind: 'date' },
    { key: 'overdueDays', label: 'Overdue (Days)', kind: 'number',
      render: (r) => {
        const d = r.overdueDays ?? 0;
        if (!r.overdueDays) return <span className="text-gray-400">—</span>;
        const cls = d >= 30 ? 'font-semibold text-red-600' : d >= 15 ? 'font-medium text-amber-600' : 'text-gray-600';
        return <span className={cls}>{d}</span>;
      } },
    { key: 'totalPrincipal', label: 'Total Principal', kind: 'money' },
    { key: 'interestType', label: 'Interest Type' },
    { key: 'interestRate', label: 'Interest Rate (%)', kind: 'percent' },
    { key: 'totalInterest', label: 'Total Interest', kind: 'money' },
    { key: 'remainingInterest', label: 'Remaining Interest', kind: 'money' },
    { key: 'accumInterest', label: 'Accumulated Interest', kind: 'money' },
  ];
  return (
    <StandardReport
      title="Car Stock Movement Report"
      description="รถทุกคันที่ผูกกับวงเงิน — สถานที่จัดเก็บ สัญญาที่เกี่ยวข้อง และสถานะการขาย"
      columns={cols} rows={data} isLoading={isLoading} unit="คัน"
      hideSearch
      filters={[
        { key: 'chassis', label: "Chassis", kind: 'text' },
        { key: 'subsidiary', label: "Subsidiary" },
        { key: 'currentLocation', label: "Current Location" },
        { key: 'status', label: "Status" },
        { key: 'startDate', label: "Report Period", kind: 'dateRange' },
      ]}
    />
  );
}

function StdMaturityReport() {
  const { data = [], isLoading } = useQuery({ queryKey: ['std-maturity'], queryFn: getMaturityReport });
  const cols: ReportCol<MaturityReportRow>[] = [
    { key: 'no', label: "No.", kind: 'number' },
    { key: 'subsidiary', label: "Subsidiary" },
    { key: 'txName', label: "Transaction Name", min: 150,
      render: (r) => <span className="font-medium text-gray-800">{r.txName}</span> },
    { key: 'txNumber', label: "Transaction Number" },
    { key: 'fiType', label: "Finance Institution Type" },
    { key: 'fiName', label: "Finance Institution Name" },
    { key: 'facilityType', label: "Facility Type" },
    { key: 'transactionDate', label: "Transaction Date", kind: 'date' },
    { key: 'maturityDate', label: "Maturity Date", kind: 'date' },
    { key: 'daysToMaturity', label: "Days to Maturity", kind: 'number',
      render: (r) => {
        const d = r.daysToMaturity ?? 0;
        const cls = d < 0 ? 'font-semibold text-red-600' : d <= 30 ? 'font-medium text-amber-600' : 'text-gray-600';
        return <span className={cls}>{d < 0 ? `เลยมา ${Math.abs(d)}` : d}</span>;
      } },
    { key: 'term', label: "Term", kind: 'number' },
    { key: 'termType', label: "Term Type" },
    { key: 'interestType', label: "Interest Type / Fee Type" },
    { key: 'interestRate', label: "Interest Rate / Fee Rate (%)", kind: 'percent' },
    { key: 'amountForeign', label: "Transaction Amount (Currency)", kind: 'money' },
    { key: 'currency', label: "Currency" },
    { key: 'fxRate', label: "Conversion Rate", kind: 'number' },
    { key: 'amount', label: "Transaction Amount", kind: 'money' },
  ];
  return (
    <StandardReport
      title="Maturity Report"
      description="รายการที่ยังไม่ปิด เรียงตามวันครบกำหนดใกล้ที่สุด — เลยกำหนดแสดงสีแดง ใกล้ครบใน 30 วันแสดงสีส้ม"
      columns={cols} rows={data} isLoading={isLoading} subtotalBy="currency"
      hideSearch
      filters={[
        { key: 'txName', label: "Transaction Name", kind: 'text' },
        { key: 'subsidiary', label: "Subsidiary" },
        { key: 'fiType', label: "Finance Institution Type" },
        { key: 'facilityType', label: "Facility Type" },
        { key: 'maturityDate', label: "Maturity Date", kind: 'dateRange' },
      ]}
    />
  );
}

function StdRepaymentReport() {
  const { data = [], isLoading } = useQuery({ queryKey: ['std-repay'], queryFn: getRepaymentReport });
  const cols: ReportCol<RepaymentReportRow>[] = [
    { key: 'no', label: "No.", kind: 'number' },
    { key: 'subsidiary', label: "Subsidiary" },
    { key: 'txName', label: "Transaction Name", min: 150,
      render: (r) => <span className="font-medium text-gray-800">{r.txName}</span> },
    { key: 'txNumber', label: "Transaction Number" },
    { key: 'fiType', label: "Finance Institution Type" },
    { key: 'fiName', label: "Finance Institution Name" },
    { key: 'facilityType', label: "Facility Type" },
    { key: 'maturityDate', label: "Maturity Date", kind: 'date' },
    { key: 'term', label: "Term", kind: 'number' },
    { key: 'termType', label: "Term Type" },
    { key: 'interestRate', label: "Interest Rate (%)", kind: 'percent' },
    { key: 'payDate', label: "Payment Date", kind: 'date' },
    { key: 'currency', label: "Currency" },
    { key: 'paidPrincipal', label: "Paid Principal", kind: 'money' },
    { key: 'paidInterest', label: "Paid Interest", kind: 'money' },
    { key: 'accumPrincipal', label: "Accumulated Principal", kind: 'money' },
    { key: 'accumInterest', label: "Accumulated Interest", kind: 'money' },
    { key: 'status', label: "Status" },
  ];
  return (
    <StandardReport
      title="Repayment Report"
      description="รายการชำระที่บันทึกแล้ว พร้อมยอดสะสมต่อสัญญา (ไม่รวมรายการที่กลับรายการแล้ว)"
      columns={cols} rows={data} isLoading={isLoading} subtotalBy="currency"
      hideSearch
      filters={[
        { key: 'txName', label: "Transaction Name", kind: 'text' },
        { key: 'subsidiary', label: "Subsidiary" },
        { key: 'fiType', label: "Finance Institution Type" },
        { key: 'facilityType', label: "Facility Type" },
        { key: 'payDate', label: "Payment Date", kind: 'dateRange' },
      ]}
    />
  );
}

// คอลัมน์ร่วมของรายงานครบกำหนดชำระ / ค้างชำระ
function paymentCols(overdue: boolean): ReportCol<PaymentDueRow>[] {
  const base: ReportCol<PaymentDueRow>[] = [
    { key: 'no', label: 'No.', kind: 'number' },
    { key: 'subsidiary', label: 'Subsidiary' },
    { key: 'txName', label: 'Transaction Name', min: 150,
      render: (r) => <span className="font-medium text-gray-800">{r.txName}</span> },
    { key: 'txNumber', label: 'Transaction Number' },
    { key: 'fiType', label: 'Finance Institution Type' },
    { key: 'fiName', label: 'Finance Institution Name' },
    { key: 'facilityType', label: 'Facility Type' },
    { key: 'maturityDate', label: 'Maturity Date', kind: 'date' },
    { key: 'term', label: 'Term', kind: 'number' },
    { key: 'termType', label: 'Term Type' },
    { key: 'interestRate', label: 'Interest Rate / Fee Rate (%)', kind: 'percent' },
    { key: 'period', label: 'Period', kind: 'number' },
    { key: 'dueDate', label: 'Due Payment Date', kind: 'date' },
  ];
  if (overdue) {
    base.push({
      key: 'overdueDays', label: 'Overdue (Days)', kind: 'number',
      render: (r) => {
        const cls = r.overdueDays >= 30 ? 'font-semibold text-red-600'
          : r.overdueDays >= 15 ? 'font-medium text-amber-600' : 'text-gray-600';
        return <span className={cls}>{r.overdueDays}</span>;
      },
    });
  }
  base.push(
    { key: 'currency', label: 'Currency' },
    { key: 'installmentAmount', label: 'Installment Amount', kind: 'money' },
    { key: 'curtailBalloon', label: 'Curtailment / Balloon', kind: 'money' },
    { key: 'interestFee', label: 'Interest / Fee', kind: 'money' },
    { key: 'totalDue', label: 'Total Amount', kind: 'money' },
  );
  return base;
}

const PAYMENT_FILTERS: ReportFilter<PaymentDueRow>[] = [
  { key: 'txName', label: 'Transaction Name', kind: 'text' },
  { key: 'subsidiary', label: 'Subsidiary' },
  { key: 'fiType', label: 'Finance Institution Type' },
  { key: 'facilityType', label: 'Facility Type' },
];

function StdDueReport() {
  const { data = [], isLoading } = useQuery({ queryKey: ['std-due'], queryFn: getDuePaymentReport });
  return (
    <StandardReport
      title="Due Payment Report"
      description="งวดที่ยังไม่ถึงกำหนดชำระ — ใช้วางแผนเงินสดจ่ายล่วงหน้า"
      columns={paymentCols(false)} rows={data} isLoading={isLoading} unit="งวด" subtotalBy="currency"
      hideSearch
      filters={[...PAYMENT_FILTERS, { key: 'dueDate', label: 'Due Payment Date', kind: 'dateRange' }]}
    />
  );
}

function StdOverdueReport() {
  const { data = [], isLoading } = useQuery({ queryKey: ['std-overdue'], queryFn: getOverduePaymentReport });
  return (
    <StandardReport
      title="Overdue Payment Report"
      description="งวดที่เลยกำหนดแล้วยังไม่ชำระ เรียงค้างนานสุดขึ้นก่อน — เกิน 30 วันแสดงสีแดง"
      columns={paymentCols(true)} rows={data} isLoading={isLoading} unit="งวด" subtotalBy="currency"
      hideSearch
      filters={[...PAYMENT_FILTERS, { key: 'dueDate', label: 'Overdue Payment Date', kind: 'dateRange' }]}
    />
  );
}
