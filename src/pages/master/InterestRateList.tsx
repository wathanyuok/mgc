import { useRef, useState } from 'react';
import { confirmDelete } from '@/lib/confirm';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Trash2, RefreshCw, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { syncBotRatesToMaster } from '@/lib/bot-rate-feed';
import { Button, Card, CardContent, Input, Select, Badge, usePaged, Pagination } from '@/components/ui';
import { fmtDate, fmtPercent } from '@/lib/format';
import {
  type InterestRate,
  INTEREST_TYPES,
} from '@/types/database';
import { useBankCodes } from '@/lib/banks';
import * as XLSX from 'xlsx-js-style';
import { effectiveIRStatus, isIRExpired } from '@/lib/interest-rate-status';

import { logDelete } from '@/lib/audit-trail';
import { useAuth } from '@/lib/auth';
import { useReadOnly } from '@/lib/readonly';

// ตำแหน่งทศนิยมของอัตรา — ล้อตามความละเอียดของ base/margin (ขั้นต่ำ 2 สูงสุด 4)
// ให้ตรงกับหน้า detail: กรอก 2.3333 → แสดง 2.3333%, กรอก 7.60 → แสดง 7.60%
const decimalsOf = (n: number) => {
  const s = String(n); const i = s.indexOf('.');
  return i < 0 ? 0 : s.length - i - 1;
};
const rateDecimals = (base: number, margin: number) =>
  Math.min(4, Math.max(2, decimalsOf(base), decimalsOf(margin)));

export function InterestRateList() {
  const { codes: bankCodes } = useBankCodes(); // Bank Master (vendors)
  const [search, setSearch] = useState('');
  const [fi, setFi] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { can } = useAuth();
  const viewOnly = useReadOnly();
  const canEdit = !viewOnly && can('master_interest', 'edit');
  const fileRef = useRef<HTMLInputElement>(null);

  // นำเข้าจากไฟล์ Template (.xlsx) — อ่านชีต "Interest Rate" แล้ว bulk insert
  const importXlsx = useMutation({
    mutationFn: async (file: File) => {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { cellDates: true });
      const ws = wb.Sheets['Interest Rate'] ?? wb.Sheets[wb.SheetNames[0]];
      if (!ws) throw new Error('ไม่พบชีต "Interest Rate" ในไฟล์');
      const raw = XLSX.utils.sheet_to_json<any>(ws, { defval: null });
      const pick = (r: any, ...keys: string[]) => {
        for (const k of Object.keys(r)) {
          const nk = k.replace(/\s*\*/g, '').trim().toUpperCase();
          if (keys.some((x) => nk === x)) return r[k];
        }
        return null;
      };
      const toISO = (v: any): string | null => {
        if (v == null || v === '') return null;
        if (v instanceof Date) {
          return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
        }
        const str = String(v).trim();
        return str || null;
      };
      const rows: any[] = [];
      const errors: string[] = [];
      let exampleSkipped = 0;
      raw.forEach((r, i) => {
        const line = i + 2; // แถวที่ 1 = header
        const fi = pick(r, 'FINANCE INSTITUTION');
        const type = pick(r, 'INTEREST TYPE');
        const base = pick(r, 'BASE RATE (%)', 'BASE RATE');
        const remark = pick(r, 'REMARK');
        // ข้ามแถวตัวอย่าง (REMARK ขึ้นต้นด้วย "ตัวอย่าง") และแถวว่าง
        if (!fi && !type && base == null) return;
        if (typeof remark === 'string' && remark.trim().startsWith('ตัวอย่าง')) { exampleSkipped++; return; }
        const typeStr = String(type ?? '').trim();
        const baseNum = Number(base);
        const dateEff = toISO(pick(r, 'DATE EFFECTIVE'));
        if (!fi) { errors.push(`แถว ${line}: ไม่มี FINANCE INSTITUTION`); return; }
        if (!INTEREST_TYPES.includes(typeStr as any)) { errors.push(`แถว ${line}: INTEREST TYPE ไม่ถูกต้อง (${typeStr})`); return; }
        if (!(baseNum > 0)) { errors.push(`แถว ${line}: BASE RATE ต้องมากกว่า 0`); return; }
        if (!dateEff) { errors.push(`แถว ${line}: ไม่มี DATE EFFECTIVE`); return; }
        const statusRaw = String(pick(r, 'STATUS') ?? '').trim();
        rows.push({
          finance_institution: String(fi).trim(),
          interest_type: typeStr,
          base_rate: baseNum,
          margin: 0,
          date_effective: dateEff,
          end_effective_date: toISO(pick(r, 'END EFFECTIVE DATE')),
          status: statusRaw === 'Inactive' ? 'Inactive' : 'Active',
          remark: (typeof remark === 'string' && remark.trim()) ? remark.trim() : null,
        });
      });
      if (rows.length === 0) {
        if (errors.length) throw new Error(`ไม่มีแถวที่นำเข้าได้\n${errors.slice(0, 5).join('\n')}`);
        if (exampleSkipped > 0) throw new Error('ไฟล์มีแต่แถวตัวอย่าง — ยังไม่ได้กรอกข้อมูลจริง (พิมพ์อัตราของคุณลงในแถวว่างก่อนนำเข้า)');
        throw new Error('ไม่พบข้อมูลในไฟล์ — กรุณากรอกข้อมูลในชีต Interest Rate ก่อน');
      }
      const { error } = await supabase.from('interest_rates').insert(rows);
      if (error) throw error;
      return { inserted: rows.length, skipped: errors };
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['ir-list'] });
      toast.success(`นำเข้าสำเร็จ ${r.inserted} รายการ${r.skipped.length ? ` · ข้าม ${r.skipped.length} แถวที่ไม่ผ่าน` : ''}`);
      if (r.skipped.length) toast.warning(r.skipped.slice(0, 5).join(' · '), { duration: 8000 });
    },
    onError: (e: any) => toast.error(`นำเข้าไม่สำเร็จ: ${e.message}`),
  });

  const { data, isLoading } = useQuery({
    queryKey: ['ir-list', search, fi, type, status],
    queryFn: async () => {
      let q = supabase.from('interest_rates').select('*').order('id');
      if (fi) q = q.eq('finance_institution', fi);
      if (type) q = q.eq('interest_type', type);
      const { data, error } = await q;
      if (error) throw error;
      let rows = (data ?? []) as InterestRate[];
      // กรองตาม "สถานะที่แสดงจริง" (Expired = Active ที่เลยกำหนด) ไม่ใช่สถานะดิบใน DB
      //   ทำฝั่ง client เพราะ Expired คำนวณจากวันที่ · เดิมกรอง Active จะรวม Expired มาด้วย
      if (status) rows = rows.filter((r) => effectiveIRStatus(r) === status);
      if (search) {
        const s = search.toLowerCase();
        rows = rows.filter(
          (r) =>
            r.finance_institution.toLowerCase().includes(s) ||
            r.interest_type.toLowerCase().includes(s),
        );
      }
      return rows;
    },
  });

  // BR-MST-IR-002 — Block delete if interest_type is referenced by any TX rate_cards
  const del = useMutation({
    mutationFn: async (id: number) => {
      // 1. Load the rate to get interest_type (needed for jsonb contains check)
      const { data: rate, error: rateErr } = await supabase
        .from('interest_rates')
        .select('interest_type, finance_institution')
        .eq('id', id)
        .single();
      if (rateErr) throw rateErr;

      // 2. ไล่ทุกตารางที่เก็บการ์ดอัตราดอกเบี้ย — เดิมตรวจแค่ 5 ตารางธุรกรรม
      //    ทำให้อัตราที่ถูกใช้เฉพาะในวงเงินหรือหนังสือค้ำประกันถูกลบทิ้งได้
      //    โครงสร้างการ์ด: [{ type, rate, condition, ... }]
      const tables = [
        'credit_agreements', 'letter_guarantees',
        'promissory_notes', 'floor_plans', 'overdrafts', 'trust_receipts', 'loans',
      ] as const;
      const TABLE_LABEL: Record<string, string> = {
        credit_agreements: 'วงเงิน',
        letter_guarantees: 'หนังสือค้ำประกัน',
        promissory_notes: 'ตั๋วสัญญาใช้เงิน',
        floor_plans: 'สินเชื่อสต๊อกรถ',
        overdrafts: 'เบิกเกินบัญชี',
        trust_receipts: 'ทรัสต์รีซีท',
        loans: 'เงินกู้',
      };
      const usageCounts: Record<string, number> = {};
      let totalUsage = 0;

      for (const tbl of tables) {
        const { count, error } = await supabase
          .from(tbl)
          .select('id', { count: 'exact', head: true })
          .filter('rate_cards', 'cs', JSON.stringify([{ type: rate.interest_type }]));
        if (error) {
          // Treat error as 0 (don't block legitimate delete due to query bug)
          console.warn(`[BR-IR-002] ${tbl} check error (treating as 0):`, error);
          continue;
        }
        if ((count ?? 0) > 0) {
          usageCounts[tbl] = count ?? 0;
          totalUsage += count ?? 0;
        }
      }

      // 3. Block if any usage
      if (totalUsage > 0) {
        const parts = Object.entries(usageCounts).map(
          ([tbl, n]) => `${TABLE_LABEL[tbl] ?? tbl} ${n} รายการ`,
        );
        const msg = `ลบไม่ได้ — อัตรา ${rate.interest_type} ของ ${rate.finance_institution} ถูกใช้อยู่ที่ ${parts.join(' · ')} · ถ้าต้องการเลิกใช้ ให้เปลี่ยนสถานะเป็น Inactive แทน`;
        throw new Error(msg);
      }

      // 4. Safe to delete
      const { error } = await supabase.from('interest_rates').delete().eq('id', id);
      if (error) throw error;
      logDelete('interest_rates', String(id));
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ir-list'] });
      toast.success('ลบแล้ว');
    },
    onError: (e: any) => {
      console.error('[BR-IR-002] onError fired:', e);
      const msg = e?.message || 'ลบไม่ได้ — เกิดข้อผิดพลาด';
      toast.error(msg, { duration: 8000 });
    },
  });

  const syncBot = useMutation({
    mutationFn: async () => syncBotRatesToMaster(),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['ir-list'] });
      {
        // โชว์เฉพาะที่ sync ทำจริง (เพิ่ม/อัปเดต) — ไม่โชว์ "คงเดิม" เพราะเป็นของรอบ feed
        // ไม่เกี่ยวกับยอดทั้งตาราง ทำให้ผู้ใช้งงเวลาเอาไปเทียบ
        toast.success(r.inserted + r.updated > 0
          ? `✓ ซิงก์อัตราดอกเบี้ยจาก BOT สำเร็จ — เพิ่มอัตราใหม่ ${r.inserted} · อัปเดต ${r.updated} รายการ`
          : '✓ ซิงก์อัตราดอกเบี้ยจาก BOT สำเร็จ — ข้อมูลเป็นปัจจุบันแล้ว ไม่มีอัตราใหม่');
      }
    },
    onError: (e: any) => toast.error(`BOT sync failed: ${e.message}`),
  });


  const pg = usePaged(data);   // แบ่งหน้ารายการ
  return (
    <div className="max-w-[1400px] mx-auto">
      <div className="mb-2">
        <h1 className="text-2xl font-bold">Master Interest Rate</h1>
        <p className="text-muted text-sm">List</p>
      </div>

      <div className="mb-4 flex items-center gap-2">
        <Button variant="primary" disabled={!canEdit} title={canEdit ? '' : 'ไม่มีสิทธิ์แก้ไข'} onClick={() => navigate('/master/interest-rate/new')}>
          <Plus className="w-4 h-4" /> New Master Interest Rate
        </Button>
        <Button
          variant="outline"
          onClick={() => syncBot.mutate()}
          disabled={syncBot.isPending || !canEdit}
          title="ดึงอัตราดอกเบี้ยอ้างอิงธนาคารพาณิชย์ (MLR/MOR/MRR) จาก BOT มา update master · ปัจจุบันเป็น stub รอ API key จาก BOT"
        >
          <RefreshCw className={`w-4 h-4 ${syncBot.isPending ? 'animate-spin' : ''}`} /> {syncBot.isPending ? 'Syncing...' : 'Sync from BOT'}
        </Button>
        <input
          ref={fileRef} type="file" accept=".xlsx" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) importXlsx.mutate(f); e.target.value = ''; }}
        />
        <Button
          variant="outline"
          onClick={() => fileRef.current?.click()}
          disabled={importXlsx.isPending || !canEdit}
          title="นำเข้าอัตราดอกเบี้ยจากไฟล์ Template (.xlsx) — ชีต Interest Rate"
        >
          <Upload className={`w-4 h-4 ${importXlsx.isPending ? 'animate-pulse' : ''}`} /> {importXlsx.isPending ? 'กำลังนำเข้า...' : 'นำเข้า Excel'}
        </Button>
      </div>

      <Card className="mb-4">
        <CardContent className="!py-3">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="field-label">Search</label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-muted" />
                <Input
                  className="pl-8"
                  placeholder="🔍 ค้นหา…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="field-label">FINANCE INSTITUTION</label>
              <Select value={fi} onChange={(e) => setFi(e.target.value)}>
                <option value="">– All –</option>
                {bankCodes.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="field-label">INTEREST TYPE</label>
              <Select value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">– All –</option>
                {INTEREST_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="field-label">STATUS</label>
              <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">– All –</option>
                <option>Active</option>
                <option>Expired</option>
                <option>Inactive</option>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6 text-muted text-sm">กำลังโหลด...</div>
          ) : !data || data.length === 0 ? (
            <div className="p-12 text-center text-muted">
              <div className="text-4xl mb-2">📊</div>
              <p>ไม่พบ Interest Rate</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="w-24">Edit | View</th>
                    <th className="text-right w-12">ID</th>
                    <th>Finance Institution</th>
                    <th>Interest Type</th>
                    <th>Date Effective</th>
                    <th>End Effective Date</th>
                    <th className="text-right">Base Rate</th>
                    <th className="text-right">Margin</th>
                    <th className="text-right">Effective Rate</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {pg.rows.map((r) => (
                    <tr key={r.id} className="hover:bg-gray-50">
                      <td>
                        <div className="flex gap-2 text-xs">
                          <Link to={`/master/interest-rate/${r.id}`} className="text-brand hover:underline">
                            Edit
                          </Link>
                          <span className="text-gray-300">|</span>
                          <Link to={`/master/interest-rate/${r.id}?view=1`} className="text-brand hover:underline">
                            View
                          </Link>
                        </div>
                      </td>
                      <td className="text-right tabular-nums">{r.id}</td>
                      <td>{r.finance_institution}</td>
                      <td className="font-medium">{r.interest_type}</td>
                      <td>{fmtDate(r.date_effective)}</td>
                      <td>{r.end_effective_date ? fmtDate(r.end_effective_date) : '—'}</td>
                      <td className="text-right tabular-nums">{fmtPercent(r.base_rate, rateDecimals(r.base_rate, r.margin))}</td>
                      <td className="text-right tabular-nums text-muted">
                        {r.margin >= 0 ? '+' : ''}
                        {r.margin.toFixed(rateDecimals(r.base_rate, r.margin))}%
                      </td>
                      <td className="text-right tabular-nums font-semibold text-brand">
                        {fmtPercent(r.effective_rate, rateDecimals(r.base_rate, r.margin))}
                      </td>
                      <td>
                        {/* BR/AC-MST-IR-003: สถานะที่แสดงจริง = Expired ถ้า Active แต่เลย end_effective_date */}
                        {isIRExpired(r) ? (
                          <Badge
                            variant="warn"
                            title={`End Effective: ${r.end_effective_date} (เลยกำหนดแล้ว — TX ใหม่จะไม่ pre-fill rate นี้)`}
                          >
                            ⏱ Expired
                          </Badge>
                        ) : (
                          <Badge variant={r.status === 'Active' ? 'success' : 'default'}>
                            {r.status}
                          </Badge>
                        )}
                      </td>
                      <td className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={!canEdit || del.isPending}
                          title={canEdit ? 'ลบ' : 'ไม่มีสิทธิ์แก้ไข'}
                          onClick={async () => {
                            if (await confirmDelete({ title: `ลบ Interest Rate #${r.id}?` })) del.mutate(r.id);
                          }}
                        >
                          <Trash2 className={`w-3.5 h-3.5 ${canEdit ? 'text-danger' : 'text-muted opacity-40'}`} />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
        <Pagination {...pg} />
            </div>
          )}
        </CardContent>
      </Card>

      <div className="mt-4 bg-brand-light border-l-4 border-brand p-3 text-sm text-ink rounded">
        💡 <strong>Master Interest Rate</strong> — อัตราดอกเบี้ยอ้างอิงของธนาคาร (MLR · MOR · MRR ฯลฯ)
        ใช้สำหรับคำนวณดอกเบี้ยใน CA / P/N / OD / TR ที่ใช้ Floating Rate · เมื่อธนาคารเปลี่ยนอัตรา
        ให้สร้างรายการใหม่ แล้วปิดรายการเก่าด้วยการใส่วันที่สิ้นสุด หรือเปลี่ยนสถานะเป็น Inactive
      </div>
    </div>
  );
}
