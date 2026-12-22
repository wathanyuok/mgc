import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Send, Search, FileText } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, Card, CardContent, Input, Select, Badge, Modal } from '@/components/ui';
import { fmtMoney, fmtDate } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import {
  sweepDueSchedules, generateVendorBills, pushVendorBillToNetSuite, syncVendorBillsFromSource, apBillJELines, type VendorBill,
} from '@/lib/ap-vendor-bill';
import { usePaymentMethods } from '@/lib/payment-methods';
import { confirmDelete } from '@/lib/confirm';

// วันที่ 1 และวันสิ้นเดือนของเดือนปัจจุบัน (ค่า default ของช่วง due date)
function monthRange(): { from: string; to: string } {
  const d = new Date();
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  return { from: iso(first), to: iso(last) };
}

const STATUS_BADGE: Record<string, 'default' | 'success' | 'warn' | 'danger'> = {
  draft: 'warn', sent: 'success', cancelled: 'danger', paid: 'success',
};

export function ApVendorBillList() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const canEdit = can('ap_vendor_bill', 'edit');
  const { options: pmOptions } = usePaymentMethods();   // ช่องทางจ่ายจาก master
  const pmShort = (label: string) => label.split(' (')[0];   // ตัดวงเล็บออกให้สั้น
  const def = useMemo(monthRange, []);
  // จำกัดการกวาดงวดย้อนหลังได้ไม่เกิน 1 ปี (กันเผลอกวาดงวดเก่าค้างจำนวนมาก · งวดค้างเกิน 1 ปีควรเช็คเป็น data issue)
  const minSweep = useMemo(() => {
    const d = new Date(); d.setFullYear(d.getFullYear() - 1);
    return d.toISOString().slice(0, 10);
  }, []);
  const [from, setFrom] = useState(def.from);
  const [to, setTo] = useState(def.to);
  const [statusFilter, setStatusFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [dueFrom, setDueFrom] = useState('');   // กรองรายการตามช่วง due date (คนละตัวกับช่วงกวาดงวดด้านบน)
  const [dueTo, setDueTo] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 20;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<VendorBill | null>(null);   // ใบที่กำลังดูคู่บัญชี

  const { data: bills = [], isLoading } = useQuery({
    queryKey: ['avb-list'],
    queryFn: async () => {
      // เปิดหน้า/รีเฟรช → sync จาก source ก่อน (ถ้าแก้ตัวเลขต้นทาง ใบจะอัปเดต + กลับเป็น draft เอง)
      try { await syncVendorBillsFromSource(); } catch { /* best-effort */ }
      const { data, error } = await supabase
        .from('ap_vendor_bills')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(2000);
      if (error) throw error;
      const list = (data ?? []) as VendorBill[];
      // แยก lease ย่อย (hp/lease/other) — ดึง leases.mode มาแปะ (facility_code = 'LEASE' รวมทั้ง 3)
      const leaseIds = [...new Set(list.filter((b) => b.facility_code === 'LEASE').map((b) => b.facility_id))];
      if (leaseIds.length) {
        const { data: ls } = await supabase.from('leases').select('id, mode').in('id', leaseIds);
        const modeMap = new Map(((ls ?? []) as any[]).map((l) => [l.id, l.mode]));
        for (const b of list) if (b.facility_code === 'LEASE') (b as any).lease_mode = modeMap.get(b.facility_id) ?? null;
      }
      // เลขสัญญาระบบ (name/xxx_no) — ให้ตรงกับ Repayment/CA · contract_no เดิมเป็นเลขอ้างอิงแบงก์ (optional/ซ้ำได้)
      const CODE_TABLE_LABEL: Record<string, [string, string]> = {
        PN: ['promissory_notes', 'name'], TR: ['trust_receipts', 'tr_no'],
        FP: ['floor_plans', 'fp_no'], LOAN: ['loans', 'loan_no'],
        LC: ['letters_of_credit', 'lc_no'], LEASE: ['leases', 'lease_no'],
      };
      const byCode: Record<string, Set<string>> = {};
      for (const b of list) {
        const code = (b.facility_code ?? '').toUpperCase();
        if (CODE_TABLE_LABEL[code] && b.facility_id) (byCode[code] ??= new Set()).add(b.facility_id);
      }
      const nameMap = new Map<string, string>();
      for (const [code, ids] of Object.entries(byCode)) {
        const [tbl, col] = CODE_TABLE_LABEL[code];
        const sel = code === 'PN' ? 'id, name, pn_number' : `id, ${col}`;
        const { data: rows } = await supabase.from(tbl).select(sel).in('id', [...ids]);
        (rows ?? []).forEach((r: any) => {
          const nm = code === 'PN'
            ? (String(r.name ?? '').trim() || String(r.pn_number ?? '').trim())
            : String(r[col] ?? '').trim();
          if (nm) nameMap.set(r.id, nm);
        });
      }
      for (const b of list) (b as any).contract_name = nameMap.get(b.facility_id) ?? b.contract_no ?? null;

      // เลขใบตัดชำระ (repayment) ที่ล้างใบตั้งหนี้นี้ — ผ่าน schedule_id → installment_schedules.repayment_id (MoM พี่ติ่ง: track ตัด/ยังตัด)
      const schedIds = [...new Set(list.map((b) => (b as any).schedule_id).filter(Boolean))] as string[];
      if (schedIds.length) {
        const { data: schs } = await supabase.from('installment_schedules').select('id, repayment_id').in('id', schedIds);
        const schToRep = new Map(((schs ?? []) as any[]).filter((s) => s.repayment_id).map((s) => [s.id, s.repayment_id as string]));
        const repIds = [...new Set([...schToRep.values()])] as string[];
        const repNoMap = new Map<string, string>();
        if (repIds.length) {
          const { data: reps } = await supabase.from('repayments').select('id, repayment_no').in('id', repIds);
          ((reps ?? []) as any[]).forEach((r) => repNoMap.set(r.id, r.repayment_no));
        }
        for (const b of list) {
          const repId = (b as any).schedule_id ? schToRep.get((b as any).schedule_id) : null;
          (b as any).repayment_id = repId ?? null;
          (b as any).repayment_no = repId ? (repNoMap.get(repId) ?? null) : null;
        }
      }
      return list;
    },
  });

  // Type ที่แสดง — LEASE แตกเป็น HP / Leasing / Lease Other ตาม leases.mode
  const LEASE_MODE_LABEL: Record<string, string> = { hp: 'HP', lease: 'Leasing', other: 'Lease Other' };
  // ใบ orphan (lease ถูกลบ → หา mode ไม่เจอ) เดาจากเลขสัญญา: HP → Hire Purchase · LSO → Lease Other · LSE → Leasing
  const guessLeaseLabel = (contractNo: string | null) => {
    const c = (contractNo ?? '').toUpperCase();
    if (c.includes('HP')) return 'HP';
    if (c.includes('LSO')) return 'Lease Other';
    if (c.includes('LSE')) return 'Leasing';
    return 'Lease Other';
  };
  const subType = (b: VendorBill) =>
    b.facility_code === 'LEASE'
      ? (LEASE_MODE_LABEL[(b as any).lease_mode] ?? guessLeaseLabel(b.contract_no))
      : b.facility_code;

  // ชนิดสัญญา (Type) ที่มีอยู่จริงในรายการ — ใช้เติม dropdown
  // ลำดับ Type ตามเมนู Sidebar (Transactions)
  const TYPE_ORDER = ['PN', 'LG', 'LC', 'FP', 'OD', 'TR', 'FX', 'LOAN', 'HP', 'Leasing', 'Lease Other'];
  const typeOptions = useMemo(
    () => [...new Set(bills.map((b) => subType(b)).filter(Boolean))]
      .sort((a, b) => {
        const ia = TYPE_ORDER.indexOf(a), ib = TYPE_ORDER.indexOf(b);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
      }),
    [bills],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bills.filter((b) =>
      (!statusFilter || (statusFilter === 'failed' ? b.sync_status === 'failed' : b.status === statusFilter)) &&
      (!paymentFilter || b.payment_method === paymentFilter) &&
      (!typeFilter || subType(b) === typeFilter) &&
      (!dueFrom || (b.due_date ?? '') >= dueFrom) &&
      (!dueTo || (b.due_date ?? '') <= dueTo) &&
      (!q || ((b as any).contract_name ?? b.contract_no ?? '').toLowerCase().includes(q) || (b.contract_no ?? '').toLowerCase().includes(q) || (b.bill_no ?? '').toLowerCase().includes(q)),
    );
  }, [bills, statusFilter, paymentFilter, typeFilter, dueFrom, dueTo, search]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const curPage = Math.min(page, pageCount);
  const rows = filtered.slice((curPage - 1) * PAGE_SIZE, curPage * PAGE_SIZE);

  // กวาดงวดครบกำหนด + สร้างใบตั้งหนี้ (draft)
  const gen = useMutation({
    mutationFn: async () => {
      const swept = await sweepDueSchedules(from, to);
      const { data: u } = await supabase.auth.getUser();
      const actor = u?.user?.email ?? 'user';
      const res = swept.length ? await generateVendorBills(swept, from, to, actor) : { created: 0, skipped: 0 };
      // sync ใบเดิมจาก source (กรณีแก้ตัวเลขที่ต้นทาง → re-snapshot + กลับเป็น draft)
      const sync = await syncVendorBillsFromSource(from, to);
      return { ...res, swept: swept.length, synced: sync.updated };
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['avb-list'] });
      if (r.swept === 0 && r.created === 0 && r.synced === 0) toast.info('ไม่มีงวดครบกำหนดใหม่/ไม่มีอะไรเปลี่ยนในช่วงนี้');
      else toast.success(
        `กวาดงวด ${r.swept} · สร้างใหม่ ${r.created}` +
        `${r.skipped ? ` · ข้าม(ซ้ำ) ${r.skipped}` : ''}` +
        `${r.synced ? ` · อัปเดตจาก source ${r.synced} (กลับเป็น draft)` : ''}`,
      );
    },
    onError: (e: any) => toast.error(e?.message ?? 'สร้างรายการไม่สำเร็จ'),
  });

  // ส่งตั้งหนี้ AP (เฉพาะที่เลือก + ยังเป็น draft)
  const push = useMutation({
    mutationFn: async () => {
      const targets = filtered.filter((b) => selected.has(b.id) && b.status === 'draft');
      if (targets.length === 0) throw new Error('เลือกรายการที่เป็น Draft ก่อนส่ง');
      let ok = 0; let fail = 0;
      for (const b of targets) {
        try {
          await pushVendorBillToNetSuite(b.id); ok++;
        } catch (e: any) {
          // ส่งไม่สำเร็จ → mark sync_status=failed (status ยังเป็น draft → retry ได้)
          await supabase.from('ap_vendor_bills')
            .update({ sync_status: 'failed', sync_error: e?.message ?? String(e) })
            .eq('id', b.id);
          fail++;
        }
      }
      return { ok, fail };
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['avb-list'] });
      setSelected(new Set());
      toast.success(`ส่งตั้งหนี้ AP (ตัวจำลอง) สำเร็จ ${r.ok}${r.fail ? ` · ไม่สำเร็จ ${r.fail}` : ''}`);
    },
    onError: (e: any) => toast.error(e?.message ?? 'ส่งไม่สำเร็จ'),
  });

  // แก้วิธีจ่าย — เทียบกับค่าที่ "ส่งไปจริง" (netsuite_payload.payment_method) ตาม MoM 56
  //   เปลี่ยนจากที่ส่ง → draft (ต้องส่งใหม่) · แก้กลับเท่าเดิม → กลับเป็น sent (ไม่ต้องส่งซ้ำ)
  const setMethod = async (b: VendorBill, v: string) => {
    const sentPm = (b as any).netsuite_payload?.payment_method as string | undefined;
    const wasSent = !!b.netsuite_ap_id;   // เคยส่งไปแล้ว
    const patch: Record<string, any> = { payment_method: v };
    if (wasSent && sentPm !== undefined) {
      if (v === sentPm) { patch.status = 'sent'; patch.sync_status = 'synced'; }   // เท่าที่ส่งไป → sent
      else { patch.status = 'draft'; patch.sync_status = null; }                   // ต่างจากที่ส่ง → draft
    }
    await supabase.from('ap_vendor_bills').update(patch).eq('id', b.id);
    qc.invalidateQueries({ queryKey: ['avb-list'] });
  };

  // Reverse = void ใบตั้งหนี้ทิ้ง (NS void + ปลดลิงก์งวด) · guard: paid ต้องกลับ Repayment ก่อน
  // หมายเหตุ: การแก้ข้อมูลไม่ต้องใช้ตัวนี้ — แก้ต้นทาง → draft → ส่งใหม่ (NS upsert ทับด้วย externalid เดิม AVB-<bill_no>)
  const cancelBill = useMutation({
    mutationFn: async (b: VendorBill) => {
      const reallyPaid = b.status === 'paid' && !!(b as any).repayment_no;
      if (reallyPaid) throw new Error('ใบนี้ถูกตัดชำระแล้ว — กลับรายการที่ Repayment ก่อน จึงจะยกเลิกได้');
      // TODO(NetSuite): void Vendor Bill ฝั่ง NS (F13) — stub
      await supabase.from('ap_vendor_bills')
        .update({ status: 'cancelled', sync_status: null, netsuite_ap_id: null })
        .eq('id', b.id);
      // ปลดลิงก์งวด → กวาดตั้งหนี้ใหม่ได้
      if ((b as any).schedule_id) {
        await supabase.from('installment_schedules')
          .update({ ap_vendor_bill_id: null, ap_billed: false })
          .eq('id', (b as any).schedule_id);
      }
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['avb-list'] }); toast.success('ยกเลิกใบตั้งหนี้แล้ว (void NS · stub) · งวดนี้กวาดตั้งใหม่ได้'); },
    onError: (e: any) => toast.error(e?.message ?? 'ยกเลิกไม่สำเร็จ'),
  });

  const toggle = (id: string) =>
    setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const draftRows = rows.filter((b) => b.status === 'draft');
  const allDraftSelected = draftRows.length > 0 && draftRows.every((b) => selected.has(b.id));
  const toggleAll = () =>
    setSelected((s) => {
      const n = new Set(s);
      if (allDraftSelected) draftRows.forEach((b) => n.delete(b.id));
      else draftRows.forEach((b) => n.add(b.id));
      return n;
    });

  const selectedDraftCount = filtered.filter((b) => selected.has(b.id) && b.status === 'draft').length;

  return (
    <div className="max-w-7xl mx-auto">
      <div className="mb-4">
        <h1 className="text-2xl font-bold">AP Vendor Bill</h1>
        <p className="text-muted text-sm">ตั้งหนี้ทำจ่าย — กวาดงวดครบกำหนดตามช่วง due date แล้วส่งตั้งหนี้เข้า NetSuite AP</p>
      </div>

      {/* สร้างรอบใหม่ */}
      <Card className="mb-4">
        <CardContent>
          <div className="text-sm font-semibold text-brand mb-2">สร้างใบตั้งหนี้รอบใหม่ (กวาดงวดครบกำหนด)</div>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">DUE DATE — ตั้งแต่</p>
              <Input type="date" value={from} min={minSweep} max={to || undefined}
                onChange={(e) => { let v = e.target.value; if (v && v < minSweep) v = minSweep; setFrom(v); if (v && to && v > to) setTo(v); }} />
            </div>
            <div>
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">ถึง</p>
              <Input type="date" value={to} min={from || minSweep}
                onChange={(e) => { let v = e.target.value; if (v && v < minSweep) v = minSweep; setTo(v); if (v && from && v < from) setFrom(v); }} />
            </div>
            <Button variant="primary" disabled={!canEdit || gen.isPending} onClick={() => gen.mutate()}>
              <Search className="w-4 h-4" /> {gen.isPending ? 'กำลังกวาด...' : 'กวาดงวด + สร้าง Draft'}
            </Button>
            <span className="text-xs text-muted">
              กวาดงวดที่ครบกำหนดในช่วงนี้ (ยังไม่จ่าย · ยังไม่เคยตั้งหนี้) จากทุกสัญญา · default = เดือนปัจจุบัน · ย้อนหลังได้ไม่เกิน 1 ปี
            </span>
          </div>
        </CardContent>
      </Card>

      {/* รายการ + ส่งตั้งหนี้ */}
      <Card>
        <CardContent className="p-0">
          {/* ตัวกรอง — เรียงตามมาตรฐาน Standard Report: กล่องเทา + label บน · Search → dropdowns → date range → ล้างตัวกรอง */}
          <div className="p-3 border-b border-line space-y-3">
            <div className="rounded-xl bg-gray-50/70 p-3">
              <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
                <div className="flex flex-col">
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">Search</p>
                  <Input placeholder="เลขสัญญา / Bill No" value={search}
                    onChange={(e) => { setSearch(e.target.value); setPage(1); }} className="w-52" />
                </div>
                <div className="flex flex-col">
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">สถานะ</p>
                  <Select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="min-w-[130px]">
                    <option value="">All</option>
                    <option value="draft">Draft</option>
                    <option value="sent">Sent</option>
                    <option value="failed">ส่งไม่สำเร็จ</option>
                  </Select>
                </div>
                <div className="flex flex-col">
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">Type</p>
                  <Select value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }} className="min-w-[120px]">
                    <option value="">All</option>
                    {typeOptions.map((t) => <option key={t} value={t}>{t}</option>)}
                  </Select>
                </div>
                <div className="flex flex-col">
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">วิธีจ่าย</p>
                  <Select value={paymentFilter} onChange={(e) => { setPaymentFilter(e.target.value); setPage(1); }} className="min-w-[150px]">
                    <option value="">All</option>
                    {pmOptions.map(([k, label]) => <option key={k} value={k}>{pmShort(label)}</option>)}
                  </Select>
                </div>
                <div className="flex flex-col">
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">Due date</p>
                  <div className="flex items-center gap-1">
                    <Input type="date" value={dueFrom} max={dueTo || undefined}
                      onChange={(e) => { const v = e.target.value; setDueFrom(v); if (v && dueTo && v > dueTo) setDueTo(v); setPage(1); }} className="w-[150px]" />
                    <span className="text-muted">–</span>
                    <Input type="date" value={dueTo} min={dueFrom || undefined}
                      onChange={(e) => { const v = e.target.value; setDueTo(v); if (v && dueFrom && v < dueFrom) setDueFrom(v); setPage(1); }} className="w-[150px]" />
                  </div>
                </div>
                {(search || statusFilter || typeFilter || paymentFilter || dueFrom || dueTo) && (
                  <button type="button"
                    onClick={() => { setSearch(''); setStatusFilter(''); setTypeFilter(''); setPaymentFilter(''); setDueFrom(''); setDueTo(''); setPage(1); }}
                    className="h-9 self-end rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-600 transition hover:border-gray-300 hover:bg-gray-50">
                    ล้างตัวกรองทั้งหมด
                  </button>
                )}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex-1" />
              <span className="text-xs text-muted">{selectedDraftCount > 0 ? `เลือก ${selectedDraftCount} รายการ` : ''}</span>
              <Button variant="primary" disabled={!canEdit || push.isPending || selectedDraftCount === 0} onClick={() => push.mutate()}>
                <Send className="w-4 h-4" /> {push.isPending ? 'กำลังส่ง...' : 'ส่งตั้งหนี้ AP (Vendor Bill)'}
              </Button>
            </div>
          </div>

          {isLoading ? (
            <div className="p-6 text-muted text-sm">กำลังโหลด...</div>
          ) : rows.length === 0 ? (
            <div className="p-12 text-center text-muted">
              <div className="text-4xl mb-2">🧾</div>
              <p>ยังไม่มีใบตั้งหนี้ — กด <strong>กวาดงวด + สร้าง Draft</strong> ด้านบน</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table-base text-sm">
                <thead>
                  <tr>
                    <th className="w-8"><input type="checkbox" checked={allDraftSelected} onChange={toggleAll} disabled={draftRows.length === 0} /></th>
                    <th>Bill No</th>
                    <th>Type</th>
                    <th>Contract</th>
                    <th>Period</th>
                    <th>Due</th>
                    <th className="text-right">Amount</th>
                    <th className="text-right">Principal</th>
                    <th className="text-right">Interest</th>
                    <th className="text-right">Fee</th>
                    <th className="text-right">VAT</th>
                    <th>Payment Method</th>
                    <th>Journal</th>
                    <th>Status</th>
                    <th>Repayment</th>
                    <th>NetSuite AP</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((b) => (
                    <tr key={b.id} className="hover:bg-gray-50">
                      <td>
                        <input type="checkbox" checked={selected.has(b.id)} disabled={b.status !== 'draft'}
                          onChange={() => toggle(b.id)} />
                      </td>
                      <td className="tabular-nums font-medium">{b.bill_no ?? '—'}</td>
                      <td><Badge variant="default">{subType(b)}</Badge></td>
                      <td>{(b as any).contract_name ?? b.contract_no ?? '—'}</td>
                      <td className="text-center tabular-nums">{b.period}</td>
                      <td>{fmtDate(b.due_date)}</td>
                      <td className="text-right tabular-nums font-semibold">{fmtMoney(b.amount)}</td>
                      <td className="text-right tabular-nums">{fmtMoney(b.principal)}</td>
                      <td className="text-right tabular-nums text-amber-700">{fmtMoney(b.interest)}</td>
                      <td className="text-right tabular-nums">{fmtMoney(b.fee)}</td>
                      <td className="text-right tabular-nums">{fmtMoney(b.vat)}</td>
                      <td>
                        {b.status !== 'cancelled' ? (
                          <Select value={b.payment_method} onChange={(e) => setMethod(b, e.target.value)} className="min-w-[150px]"
                            title={b.status === 'sent' ? 'แก้วิธีจ่าย → ใบนี้กลับเป็น draft ให้ส่งใหม่ได้' : ''}>
                            {pmOptions.map(([k, label]) => <option key={k} value={k}>{pmShort(label)}</option>)}
                          </Select>
                        ) : (
                          <span className="text-xs">{b.payment_method === 'cheque' ? 'Cheque' : 'Bank Statement'}</span>
                        )}
                      </td>
                      <td>
                        <button type="button" onClick={() => setPreview(b)} title="ดูคู่บัญชีที่จะส่ง"
                          className="inline-flex items-center gap-1 text-xs text-brand hover:underline">
                          <FileText className="w-3.5 h-3.5" /> ดู
                        </button>
                      </td>
                      <td>
                        {b.status === 'draft' && b.sync_status === 'failed'
                          ? <Badge variant="danger" title={(b as any).sync_error ?? ''}>⚠ ส่งไม่สำเร็จ</Badge>
                          : (() => {
                              // paid จริงก็ต่อเมื่อมี repayment ผูกอยู่จริง — กัน badge ค้าง (status=paid แต่ repayment ถูกลบ/ยกเลิก)
                              const reallyPaid = b.status === 'paid' && !!(b as any).repayment_no;
                              const shown = b.status === 'paid' && !reallyPaid ? 'sent' : b.status;
                              return <Badge variant={STATUS_BADGE[shown] ?? 'default'}>{shown === 'paid' ? 'ตัดชำระแล้ว' : shown}</Badge>;
                            })()}
                      </td>
                      <td>
                        {(b as any).repayment_no
                          ? <a href={`/tx/repayment/${(b as any).repayment_id}`} className="text-xs text-brand hover:underline tabular-nums">{(b as any).repayment_no}</a>
                          : <span className="text-xs text-muted">รอตัดชำระ</span>}
                      </td>
                      <td className="text-[11px] font-mono text-muted">{b.netsuite_ap_id ?? '—'}</td>
                      <td className="whitespace-nowrap">
                        {(() => {
                          // ใช้ logic เดียวกับ badge: paid จริงต้องมี repayment ผูกอยู่ · ไม่งั้นถือเป็น sent (reverse ได้)
                          const reallyPaid = b.status === 'paid' && !!(b as any).repayment_no;
                          const effStatus = b.status === 'paid' && !reallyPaid ? 'sent' : b.status;
                          if (effStatus === 'sent') {
                            // ปุ่มเดียว "Reverse" = void ใบตั้งหนี้ทิ้ง (NS void + ปลดลิงก์งวด)
                            // แก้ข้อมูลไม่ต้องใช้ปุ่มนี้ — แก้ต้นทาง → draft → ส่งใหม่ (NS upsert ทับด้วย externalid เดิม)
                            return (
                              <Button type="button" variant="outline" size="sm"
                                disabled={cancelBill.isPending}
                                onClick={async () => {
                                  const ok = await confirmDelete({
                                    title: `Reverse ใบตั้งหนี้ ${b.bill_no ?? ''}?`,
                                    html: 'ใบนี้จะถูก void ที่ NetSuite และงวดนี้จะกลับเป็นยังไม่ตั้งหนี้<br/>ใช้เฉพาะเมื่อไม่ต้องตั้งหนี้ใบนี้แล้ว<br/><br/><span style="color:#6b7280;font-size:0.82em">(กรณีแก้ข้อมูล: ไม่ต้อง Reverse — แก้ที่ต้นทางแล้วส่งใหม่ได้เลย)</span>',
                                    confirmText: 'Reverse',
                                  });
                                  if (ok) cancelBill.mutate(b);
                                }}
                                title="Reverse — void Vendor Bill ที่ NetSuite + ปลดลิงก์งวด (สำหรับใบที่ไม่ต้องตั้งหนี้แล้ว)">
                                ↩ Reverse
                              </Button>
                            );
                          }
                          if (reallyPaid) {
                            return <span className="text-[11px] text-muted" title="ตัดชำระแล้ว — ยกเลิกต้องกลับรายการที่ Repayment ก่อน">กลับที่ Repayment</span>;
                          }
                          return <span className="text-muted">—</span>;
                        })()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {filtered.length > 0 && (
            <div className="flex items-center justify-between gap-3 p-3 border-t border-line text-sm">
              <span className="text-xs text-muted">
                ทั้งหมด {filtered.length} รายการ · หน้า {curPage}/{pageCount}
              </span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={curPage <= 1} onClick={() => setPage(curPage - 1)}>ก่อนหน้า</Button>
                <Button variant="outline" size="sm" disabled={curPage >= pageCount} onClick={() => setPage(curPage + 1)}>ถัดไป</Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      <p className="text-[11px] text-muted italic mt-2">
        <FileText className="w-3 h-3 inline" /> ยอดอิงตารางผ่อน · วิธีจ่าย (Bank Statement/Cheque) มาจากสัญญา แก้ได้ที่นี่ก่อนส่ง · การส่งยังเป็นตัวจำลอง (stub)
      </p>

      {/* Preview คู่บัญชี ที่จะส่งไป NetSuite (read-only · คำนวณต่อใบ) */}
      <Modal open={!!preview} onClose={() => setPreview(null)}
        title={`คู่บัญชีตั้งหนี้ — ${preview?.bill_no ?? ''} (${preview ? subType(preview) : ''} · งวด ${preview?.period ?? ''})`}>
        {preview && (() => {
          const je = apBillJELines(preview);
          const drs = je.filter((l) => l.dr != null);
          const cr = je.find((l) => l.cr != null);
          return (
            <div className="space-y-3">
              <p className="text-xs text-muted">ตั้งหนี้ (AP Vendor Bill) → NetSuite ลง Dr/Cr · line = Dr · header = Cr เจ้าหนี้</p>
              <table className="table-base text-sm w-full">
                <thead>
                  <tr><th className="text-left">บัญชี</th><th className="text-right">เดบิต</th><th className="text-right">เครดิต</th></tr>
                </thead>
                <tbody>
                  {drs.map((l, i) => (
                    <tr key={i}>
                      <td>{l.account_code} {l.account_name} <span className="text-muted">— {l.memo}</span></td>
                      <td className="text-right tabular-nums">{fmtMoney(l.dr!)}</td>
                      <td></td>
                    </tr>
                  ))}
                  {cr && (
                    <tr className="border-t border-line">
                      <td>{cr.account_code} {cr.account_name} <span className="text-muted">— {cr.memo}</span></td>
                      <td></td>
                      <td className="text-right tabular-nums">{fmtMoney(cr.cr!)}</td>
                    </tr>
                  )}
                  <tr className="font-semibold">
                    <td className="text-right">รวม</td>
                    <td className="text-right tabular-nums">{fmtMoney(drs.reduce((s, l) => s + (l.dr ?? 0), 0))}</td>
                    <td className="text-right tabular-nums">{fmtMoney(cr?.cr ?? 0)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}
