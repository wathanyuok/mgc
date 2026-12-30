import { useEffect, useMemo, useState } from 'react';
import { confirmDelete } from '@/lib/confirm';
import { ClearFilters } from '@/components/shared/ClearFilters';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus as AddIcon, Search as SearchIcon, Trash2 as DeleteIcon } from 'lucide-react';
import { toast } from 'sonner';
import {
  Box, Stack, Typography, Button, TextField, MenuItem, InputAdornment, Card, CardContent,
  Table, TableHead, TableBody, TableRow, TableCell, TableContainer, Chip, IconButton, Link as MuiLink,
  Dialog, DialogTitle, DialogContent, DialogActions, Checkbox,
} from '@mui/material';
import { supabase } from '@/lib/supabase';
import { statusBadgeColor } from '@/lib/status-lock';
import { fmtDate, fmtDateISO, fmtMoney } from '@/lib/format';
import { type FXForward } from '@/types/database';
import { useModuleFilter } from '@/stores/useFiltersStore';
import { computeMTM, findActiveForValuation, postFXValuationJE, assertNoValuationJE, valuationPeriod } from '@/lib/fx-valuation';
import { fetchSpotRatesFromNetSuite } from '@/lib/netsuite-stub';
import { useBankCodes } from '@/lib/banks';
import { usePaged, Pagination } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { filterByScope } from '@/lib/scope-filter';

import { logDelete } from '@/lib/audit-trail';


const STATUS_FILTER_OPTIONS = ['Draft', 'Pending Approval', 'Active', 'Settled', 'Closed', 'Cancelled'];

export function FXFList() {
  const { codes: bankCodes } = useBankCodes(); // Bank Master (vendors)
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { can, scope } = useAuth();   // scope = บริษัทที่ผู้ใช้ดูแล
  const { filter, patch, clear } = useModuleFilter('fxf');
  const { search, bank: fi, statusFilter: status, lcLink } = filter;
  const [valuationOpen, setValuationOpen] = useState(false);

  // MoM 30Sep2026 — ต้องตรวจสอบ FX ที่ยังไม่ได้ Map กับ LC ได้
  //   "ผูกแล้ว" = fxf.id โผล่ใน lc_fx_links (ผูกหลายตัว · ใหม่) หรือ letters_of_credit.reference_fxf_id (เดี่ยว · เดิม)
  const { data: mappedFxIds } = useQuery({
    queryKey: ['fxf-lc-mapped-ids'],
    queryFn: async () => {
      // LC ที่ "ตายแล้ว" (Cancelled/Rejected) ไม่นับว่าผูก FX อีกต่อไป — FX ว่างกลับมาใช้ได้
      const DEAD_LC = ['Cancelled', 'Rejected'];
      const [links, lcs] = await Promise.all([
        supabase.from('lc_fx_links').select('fxf_id, lc_id'),
        supabase.from('letters_of_credit').select('id, status, reference_fxf_id'),
      ]);
      // เซ็ต LC ที่ยังมีผล (ไม่ Cancelled/Rejected)
      const aliveLc = new Set<string>();
      (lcs.data ?? []).forEach((l: any) => { if (!DEAD_LC.includes(l.status)) aliveLc.add(l.id); });
      const s = new Set<string>();
      // ผูกหลายตัว (lc_fx_links) — นับเฉพาะ link ที่ LC ยังมีผล
      (links.data ?? []).forEach((r: any) => { if (r.fxf_id && aliveLc.has(r.lc_id)) s.add(r.fxf_id); });
      // ผูกเดี่ยว (reference_fxf_id) — นับเฉพาะ LC ที่ยังมีผล
      (lcs.data ?? []).forEach((l: any) => {
        if (l.reference_fxf_id && !DEAD_LC.includes(l.status)) s.add(l.reference_fxf_id);
      });
      return s;
    },
  });
  const isMapped = (id: string) => mappedFxIds?.has(id) ?? false;

  const { data, isLoading } = useQuery({
    queryKey: ['fxf-list', search, fi, status, scope.all, scope.codes.join(',')],
    queryFn: async () => {
      let q = supabase.from('fx_forwards').select('*').order('created_at', { ascending: false });
      if (fi) q = q.eq('finance_institution', fi);
      if (status) q = q.eq('status', status);
      const { data, error } = await q;
      if (error) throw error;
      let rows = (data ?? []) as FXForward[];
      if (search) rows = rows.filter((r) => r.fxf_no.toLowerCase().includes(search.toLowerCase()));
      // จำกัดตามบริษัทที่ผู้ใช้ดูแล — บริษัทของรายการมาจากวงเงินย่อยที่ผูกอยู่
      const scoped = await filterByScope(rows as any[], scope);
      return scoped as typeof rows;
    },
  });

  // ลบสัญญา — เดิมไม่ตรวจอะไรเลย
  //   • ใครเปิดหน้าได้ก็ลบได้
  //   • ลบสัญญาที่ปิดไปแล้วได้ ใบสำคัญค้างโดยไม่มีต้นเรื่อง
  //   • หนังสือเครดิตที่ผูกสัญญานี้ไว้ถูกล้างการอ้างอิงเงียบๆ (ฐานข้อมูลตั้งค่าเป็นล้างให้อัตโนมัติ)
  const del = useMutation({
    mutationFn: async (row: FXForward) => {
      if (!can('fxf', 'edit')) throw new Error('ไม่มีสิทธิ์ลบสัญญาซื้อขายเงินตราล่วงหน้า');
      // ลบได้เฉพาะสถานะที่ยังไม่มีผล/ถูกยกเลิก — ให้ตรงมาตรฐานเดียวกับ PN/OD/LG
      // เดิมบล็อกเฉพาะ "จบแล้ว" (Settled/Closed/Cancelled/Rejected) ทำให้ลบ Active/Pending ได้ (หลวมไป)
      // และเผลอบล็อก Cancelled ที่จริงควรลบได้ (เข้มผิดจุด)
      if (!['Draft', 'Cancelled', 'Rejected'].includes(row.status)) {
        throw new Error(`ลบได้เฉพาะสถานะ Draft, Cancelled หรือ Rejected — สถานะปัจจุบัน: ${row.status}`);
      }

      const { data: jes } = await supabase
        .from('journal_entries')
        .select('je_number')
        .eq('source_id', row.id)
        .limit(1);
      if (jes && jes.length > 0) {
        throw new Error(`ลบไม่ได้ — มีใบสำคัญ ${jes[0].je_number} อ้างอิงสัญญานี้อยู่ · ต้องกลับรายการใบสำคัญก่อน`);
      }

      const { data: lcs } = await supabase
        .from('letters_of_credit')
        .select('lc_no')
        .eq('reference_fxf_id', row.id);
      if (lcs && lcs.length > 0) {
        const list = lcs.map((l: any) => l.lc_no).join(', ');
        const ok = await confirmDelete({
          title: 'ยืนยันการลบ',
          html: `หนังสือเครดิต <b>${list}</b> ผูกสัญญานี้ไว้อยู่<br>ถ้าลบ การอ้างอิงและอัตราที่ดึงจากสัญญานี้จะหายไป`,
        });
        if (!ok) throw new Error('ยกเลิกการลบ');
      }

      const { error } = await supabase.from('fx_forwards').delete().eq('id', row.id);
      if (error) throw error;
      logDelete('fx_forwards', row.id);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['fxf-list'] }); toast.success('ลบแล้ว'); },
    onError: (e: any) => { if (e.message !== 'ยกเลิกการลบ') toast.error(e.message); },
  });


  // กรองตามสถานะการผูก L/C (ทำฝั่ง client เพราะอิง 2 ตารางรวมกัน)
  const filtered = useMemo(() => {
    if (!data) return data;
    if (lcLink === 'linked') return data.filter((r) => isMapped(r.id));
    if (lcLink === 'unlinked') return data.filter((r) => !isMapped(r.id));
    return data;
  }, [data, lcLink, mappedFxIds]);

  const pg = usePaged(filtered);   // แบ่งหน้ารายการ
  return (
    <Box sx={{ maxWidth: 1400, mx: 'auto' }}>
      <Stack sx={{ mb: 1 }}>
        <Typography sx={{ fontSize: '1.5rem', fontWeight: 700 }}>FX Forward Rate</Typography>
        <Typography variant="body2" color="text.secondary">List</Typography>
      </Stack>
      <Box sx={{ mb: 2, display: 'flex', gap: 1 }}>
        <Button variant="contained" startIcon={<AddIcon size={16} />} onClick={() => navigate('/tx/fxf/new')}>New FX Forward</Button>
        <Button variant="outlined"
          disabled={!can('fxf', 'edit')}
          title={!can('fxf', 'edit') ? 'ไม่มีสิทธิ์ลงบัญชีตีราคา' : ''}
          onClick={() => setValuationOpen(true)}>
          ตีราคาสิ้นเดือนทั้งพอร์ต
        </Button>
      </Box>

      <MonthlyValuationDialog
        open={valuationOpen}
        canPost={can('fxf', 'edit')}
        onClose={() => setValuationOpen(false)}
        onPosted={() => qc.invalidateQueries({ queryKey: ['fxf-list'] })}
      />

      <Card sx={{ mb: 2 }}>
        <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(4, 1fr) auto' }, gap: 1.5 }}>
            <TextField inputProps={{ maxLength: 200 }} label="Search" placeholder="FXF No" value={search} onChange={(e) => patch({ search: e.target.value })}
              slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon size={14} /></InputAdornment> } }} />
            <TextField label="Finance Institution" select value={fi} onChange={(e) => patch({ bank: e.target.value })}>
              <MenuItem value="">– All –</MenuItem>{bankCodes.map((f) => <MenuItem key={f} value={f}>{f}</MenuItem>)}
            </TextField>
            <TextField label="Status" select value={status} onChange={(e) => patch({ statusFilter: e.target.value })}>
              <MenuItem value="">– All –</MenuItem>{STATUS_FILTER_OPTIONS.map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
            </TextField>
            <TextField label="ผูก L/C" select value={lcLink} onChange={(e) => patch({ lcLink: e.target.value })}>
              <MenuItem value="">– ทั้งหมด –</MenuItem>
              <MenuItem value="linked">ผูกแล้ว</MenuItem>
              <MenuItem value="unlinked">ยังไม่ผูก</MenuItem>
            </TextField>
            <ClearFilters filter={filter} onClear={clear} />
          </Box>
        </CardContent>
      </Card>

      <Card>
        {isLoading ? <Box sx={{ p: 3, color: 'text.secondary' }}>กำลังโหลด...</Box> : !filtered || filtered.length === 0 ? (
          <Box sx={{ py: 4, textAlign: 'center', color: 'text.secondary', fontSize: 14 }}>
            {lcLink === 'unlinked' ? 'ไม่มี FX ที่ยังไม่ผูก L/C' : lcLink === 'linked' ? 'ไม่มี FX ที่ผูก L/C แล้ว' : 'ไม่พบ FX Forward'}
          </Box>
        ) : (
          <><TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ width: 110 }}>Edit | View</TableCell>
                  <TableCell>FXF No</TableCell><TableCell>FI</TableCell><TableCell>Direction</TableCell>
                  <TableCell>Pair</TableCell>
                  <TableCell align="right">Amount Buy</TableCell><TableCell align="right">Amount Sell</TableCell>
                  <TableCell align="right">Forward Rate</TableCell>
                  <TableCell>Deal Date</TableCell><TableCell>Value Date</TableCell><TableCell>Status</TableCell><TableCell>ผูก L/C</TableCell><TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {pg.rows.map((r) => (
                  <TableRow key={r.id} hover>
                    <TableCell>
                      <Stack direction="row" spacing={1} sx={{ fontSize: 12 }}>
                        <MuiLink component={Link} to={`/tx/fxf/${r.id}`} underline="hover">Edit</MuiLink>
                        <Box sx={{ color: 'grey.400' }}>|</Box>
                        <MuiLink component={Link} to={`/tx/fxf/${r.id}?view=1`} underline="hover">View</MuiLink>
                      </Stack>
                    </TableCell>
                    <TableCell><MuiLink component={Link} to={`/tx/fxf/${r.id}`} underline="hover" sx={{ fontWeight: 500 }}>{r.fxf_no}</MuiLink></TableCell>
                    <TableCell>{r.finance_institution}</TableCell>
                    <TableCell><Chip size="small" label={r.direction} color={r.direction === 'Buy' ? 'success' : 'warning'} /></TableCell>
                    <TableCell>{r.ccy_buy}/{r.ccy_sell}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{fmtMoney(r.amount_buy, { decimals: 4 })}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{fmtMoney(r.amount_sell, { decimals: 2 })}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{r.forward_rate.toFixed(4)}</TableCell>
                    <TableCell>{fmtDate(r.deal_date)}</TableCell>
                    <TableCell>{fmtDate(r.value_date)}</TableCell>
                    <TableCell>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'nowrap' }}>
                        <Chip size="small" label={r.status} color={statusBadgeColor(r.status)} />
                        {/* ฉบับร่างที่เคยถูกตีกลับ — แยกจากร่างที่ยังไม่เคยส่ง (เหมือน MA/CA) */}
                        {r.status === 'Draft' && (r as any).rejection_reason && (
                          <Chip size="small" label="ถูกส่งกลับแก้" color="warning" variant="outlined"
                            title={String((r as any).rejection_reason)} />
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      {isMapped(r.id)
                        ? <Chip size="small" label="ผูกแล้ว" color="success" variant="outlined" />
                        : <Chip size="small" label="ยังไม่ผูก" color="warning" />}
                    </TableCell>
                    <TableCell align="right">
                      <IconButton size="small" sx={{ color: 'error.main' }} disabled={!can('fxf', 'edit')}
                        title={!can('fxf', 'edit') ? 'ไม่มีสิทธิ์ลบ' : 'ลบรายการ'}
                        onClick={async () => { if (await confirmDelete({ title: `ลบ ${r.fxf_no}?` })) del.mutate(r); }}>
                        <DeleteIcon size={14} />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
            <Pagination {...pg} />
          </>
        )}
      </Card>
    </Box>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// กล่องตีราคาสิ้นเดือนทั้งพอร์ต — ลงบัญชีผ่านทางเดียวกับปุ่มในหน้ารายละเอียด (lib/fx-valuation)
// ════════════════════════════════════════════════════════════════════════════

function lastDayOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}

// เก็บ "การดึง rate ล่าสุด" ที่ยังไม่ได้ Replace ไว้ใน localStorage
//   → refresh แล้วไม่หาย (เฉพาะ browser นี้) · พอ Replace แล้ว DB จะเป็นตัวจริงที่ shared ทุกเครื่อง
const FX_PENDING_KEY = 'fx_mtm_pending_fetch';
type PendingFetch = { asOf: string; ratesText: string };
function readPendingFetch(): PendingFetch | null {
  try {
    const raw = localStorage.getItem(FX_PENDING_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return p?.asOf ? { asOf: p.asOf, ratesText: p.ratesText ?? '' } : null;
  } catch { return null; }
}
function writePendingFetch(p: PendingFetch) {
  try { localStorage.setItem(FX_PENDING_KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

interface PreviewRow {
  fxf: FXForward;
  currentRate: number;    // อัตราปัจจุบัน (จาก Draft ที่บันทึกไว้ หรือช่องวางเอง)
  nsRate: number | null;  // อัตราที่ดึงจาก NetSuite (null = ยังไม่ดึง)
  replace: boolean;       // ใช้ NetSuite แทนอัตราปัจจุบันไหม
  alreadyPosted: boolean; // ลง JE งวดนี้แล้ว (status = Posted)
  savedDraft: boolean;    // บันทึกอัตราเป็น Draft ไว้แล้ว (ยังไม่ลง JE)
}

function MonthlyValuationDialog({
  open, canPost, onClose, onPosted,
}: {
  open: boolean;
  canPost: boolean;
  onClose: () => void;
  onPosted: () => void;
}) {
  const [valuationDate, setValuationDate] = useState<string>(() => fmtDateISO(lastDayOfMonth(new Date())));
  // Per-currency spot rates the user pastes in (e.g. USD=35.60)
  const [ratesText, setRatesText] = useState<string>('USD=35.6000\nJPY=0.2400\nEUR=38.5000');
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<PreviewRow[] | null>(null);
  const [posting, setPosting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fetchingRates, setFetchingRates] = useState(false);
  // อัตราที่ดึงจาก NetSuite — แยกจากช่องวางเอง (ratesText) เพื่อ "เทียบ" แล้วให้เลือก replace รายสัญญา
  const [nsRates, setNsRates] = useState<Map<string, number>>(new Map());
  // เวลาที่ดึง rate จาก NetSuite ล่าสุด + วันที่ที่ขอ (as-of) — โชว้ให้รู้ว่าค่าในกล่องมาจากตอนไหน
  const [spotFetchedAt, setSpotFetchedAt] = useState<{ asOf: string } | null>(null); // asOf = วันของข้อมูล (โชว้แค่วันที่)

  // เปิด dialog → โหลด valuation ล่าสุดจาก DB ก่อน (ให้เห็นข้อมูลเดียวกันทุก browser/เครื่อง)
  //   ถ้ายังไม่เคยมี valuation → ค่อย default สิ้นเดือน + ดึง rate ใหม่จาก NetSuite
  useEffect(() => {
    if (open) loadLastValuation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // โหลด valuation ล่าสุดที่บันทึกไว้ (วันที่ + rate + เวลาที่ดึง) จาก DB — shared ทุกเครื่อง
  async function loadLastValuation() {
    setFetchingRates(true);
    try {
      // valuation ที่ "ทำล่าสุด" = created_at ใหม่สุด (ไม่ใช่ valuation_date มากสุด)
      const { data: latest } = await supabase
        .from('fx_valuations').select('valuation_date')
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (!(latest as any)?.valuation_date) {
        // DB ยังไม่มี valuation — แต่ถ้ามีการ "ดึง" ค้างในเครื่องนี้ ให้ restore ก่อน (refresh แล้วไม่หาย)
        const pending = readPendingFetch();
        if (pending?.ratesText) {
          const pm = new Map<string, number>();
          pending.ratesText.split('\n').forEach((line) => {
            const [c, r] = line.split('=').map((s) => s.trim());
            const n = Number(r);
            if (c && Number.isFinite(n) && n > 0) pm.set(c.toUpperCase(), n);
          });
          setRatesText(pending.ratesText);
          setSpotFetchedAt({ asOf: pending.asOf });
          if (pm.size > 0) setNsRates(pm);
          await runPreview(pm);
          return;
        }
        await fetchRatesFromNS(); return; // ยังไม่มีทั้งคู่ → ดึงใหม่
      }
      const vdate = (latest as any).valuation_date as string;
      const { data: rows } = await supabase
        .from('fx_valuations')
        .select('month_end_rate, fx_forwards(currency)')
        .eq('valuation_date', vdate);
      const m = new Map<string, number>();
      for (const r of (rows ?? []) as any[]) {
        const ccy = (r.fx_forwards?.currency ?? '').toUpperCase();
        if (ccy && !m.has(ccy)) m.set(ccy, Number(r.month_end_rate));
      }
      // ไม่ทับ valuationDate (คงเป็น default สิ้นเดือน) · vdate = วันของข้อมูลที่โหลดมา (โชว้แค่วันที่)
      setNsRates(m);
      if (m.size > 0) {
        setRatesText([...m].map(([c, r]) => `${c}=${r.toFixed(4)}`).join('\n'));
        setSpotFetchedAt({ asOf: vdate });
      }
      // ถ้ามีการ "ดึง" ค้างไว้ในเครื่องนี้ที่ยังไม่ได้ Replace → ใช้ทับ (refresh แล้วไม่หาย)
      const pending = readPendingFetch();
      if (pending) {
        setSpotFetchedAt({ asOf: pending.asOf });
        if (pending.ratesText) {
          setRatesText(pending.ratesText);
          const pm = new Map<string, number>();
          pending.ratesText.split('\n').forEach((line) => {
            const [c, r] = line.split('=').map((s) => s.trim());
            const n = Number(r);
            if (c && Number.isFinite(n) && n > 0) pm.set(c.toUpperCase(), n);
          });
          if (pm.size > 0) { setNsRates(pm); await runPreview(pm); return; }
        }
      }
      await runPreview(m);
    } catch (e: any) {
      toast.error(e.message ?? 'load valuation failed');
    } finally {
      setFetchingRates(false);
    }
  }

  async function fetchRatesFromNS() {
    setFetchingRates(true);
    try {
      // Find currencies of currently-active FX Forwards so we only fetch what we need
      const active = await findActiveForValuation(valuationDate);
      const ccysNeeded = Array.from(new Set(
        active
          .map((a) => (a.currency || a.ccy_buy || '').toUpperCase())
          .filter(Boolean),
      ));
      const list = await fetchSpotRatesFromNetSuite(
        valuationDate,
        ccysNeeded.length > 0 ? ccysNeeded : undefined,
      );
      const m = new Map<string, number>();
      list.forEach((r) => m.set(r.ccy.toUpperCase(), r.rate));
      setNsRates(m);
      // เติมค่าที่ดึงจาก NetSuite ลงกล่อง "Spot Rates per Currency" ด้วย — ผู้ใช้เห็นค่าเดียวกัน (แก้ manual override ต่อได้)
      if (list.length > 0) {
        // format 4 ตำแหน่งให้ตรงกับคอลัมน์ในตาราง (SPOT RATE เดิม/ใหม่)
        setRatesText(list.map((r) => `${r.ccy.toUpperCase()}=${r.rate.toFixed(4)}`).join('\n'));
      }
      setSpotFetchedAt({ asOf: valuationDate });
      // เก็บไว้ใน localStorage → refresh ก่อน Replace แล้วไม่หาย (เฉพาะ browser นี้)
      writePendingFetch({
        asOf: valuationDate,
        ratesText: list.length > 0 ? list.map((r) => `${r.ccy.toUpperCase()}=${r.rate.toFixed(4)}`).join('\n') : ratesText,
      });
      toast.success(`✓ ดึง rate จาก NetSuite สำเร็จ (${list.length} สกุล) — เทียบด้านล่างแล้วติ๊ก Replace`);
      await runPreview(m);   // preview ทันทีหลังดึง
    } catch (e: any) {
      toast.error(e.message ?? 'fetch rates failed');
    } finally {
      setFetchingRates(false);
    }
  }

  const ratesMap = useMemo(() => {
    const m = new Map<string, number>();
    ratesText.split('\n').forEach((line) => {
      const [ccy, rate] = line.split('=').map((s) => s.trim());
      const n = Number(rate);
      if (ccy && Number.isFinite(n) && n > 0) m.set(ccy.toUpperCase(), n);
    });
    return m;
  }, [ratesText]);

  async function runPreview(nsMapArg?: Map<string, number>, dateArg?: string) {
    setPreviewing(true);
    try {
      const nsMap = nsMapArg ?? nsRates;
      const vdate = dateArg ?? valuationDate;
      const active = await findActiveForValuation(vdate);
      // Find already-posted to avoid double-posting
      const ids = active.map((a) => a.id);
      const postedSet = new Set<string>();
      const draftRate = new Map<string, number>();
      if (ids.length > 0) {
        const { data: existing } = await supabase
          .from('fx_valuations')
          .select('fxf_id, status, month_end_rate')
          .in('fxf_id', ids)
          .eq('valuation_date', vdate);
        (existing ?? []).forEach((r: any) => {
          if (r.status === 'Posted') postedSet.add(r.fxf_id);
          else if (r.status === 'Draft') draftRate.set(r.fxf_id, Number(r.month_end_rate));
        });
      }
      const rows: PreviewRow[] = active.map((fxf) => {
        const ccy = (fxf.currency || fxf.ccy_buy || '').toUpperCase();
        // อัตราปัจจุบัน = Draft ที่บันทึกไว้ (ถ้ามี) · ไม่งั้นใช้ช่องวางเอง
        const currentRate = draftRate.has(fxf.id) ? draftRate.get(fxf.id)! : (ratesMap.get(ccy) ?? 0);
        const nsRate = nsMap.has(ccy) ? nsMap.get(ccy)! : null;
        // ถ้าดึง NS ได้และต่างจากอัตราปัจจุบัน → ตั้ง default ให้ติ๊ก Replace ไว้
        const replace = nsRate != null && Math.abs(nsRate - currentRate) > 1e-9;
        return { fxf, currentRate, nsRate, replace, alreadyPosted: postedSet.has(fxf.id), savedDraft: draftRate.has(fxf.id) };
      });
      setPreview(rows);
      if (rows.length === 0) toast.info('ไม่มี FX Forward ที่ Active ณ วันที่นี้');
    } catch (e: any) {
      toast.error(e.message ?? 'preview failed');
    } finally {
      setPreviewing(false);
    }
  }

  // อัตราที่ใช้จริงต่อแถว = NetSuite (ถ้าติ๊ก replace) · ไม่งั้นใช้อัตราปัจจุบัน
  const effRateOf = (r: PreviewRow) => (r.replace && r.nsRate != null ? r.nsRate : r.currentRate);
  const toggleReplace = (id: string) =>
    setPreview((rows) => (rows ? rows.map((r) => (r.fxf.id === id ? { ...r, replace: !r.replace } : r)) : rows));
  // เลือก/ยกเลิก Replace ทั้งหมด — เฉพาะแถวที่ดึง NetSuite ได้และยังไม่ posted
  const setAllReplace = (val: boolean) =>
    setPreview((rows) => (rows ? rows.map((r) => (r.nsRate != null && !r.alreadyPosted ? { ...r, replace: val } : r)) : rows));
  const replaceable = (preview ?? []).filter((r) => r.nsRate != null && !r.alreadyPosted);
  const allReplaceOn = replaceable.length > 0 && replaceable.every((r) => r.replace);
  const someReplaceOn = replaceable.some((r) => r.replace);

  // ขั้น 1 — บันทึกอัตราที่เลือกลง DB เป็น Draft (ยังไม่ลง JE) · กดอีกครั้งจะอัปเดตทับ
  async function saveDraftRates() {
    if (!preview) return;
    if (!canPost) { toast.error('ไม่มีสิทธิ์บันทึกอัตรา'); return; }
    setSaving(true);
    let saved = 0, skipped = 0;
    try {
      for (const row of preview) {
        if (row.alreadyPosted) { skipped++; continue; }   // ลง JE แล้ว ไม่แตะ
        if (!row.replace) { skipped++; continue; }          // เฉพาะแถวที่ติ๊ก Replace
        const rate = effRateOf(row);                         // = Spot Rate ใหม่ (NetSuite)
        if (rate <= 0) { skipped++; continue; }
        const { mtm_thb, notional_thb } = computeMTM(row.fxf, rate, valuationDate);
        const { error } = await supabase
          .from('fx_valuations')
          .upsert({
            fxf_id: row.fxf.id,
            valuation_date: valuationDate,
            month_end_rate: rate,
            contract_rate: row.fxf.forward_rate,
            notional_amount: row.fxf.notional_amount_foreign ?? row.fxf.amount_buy ?? 0,
            notional_thb,
            mtm_thb,
            status: 'Draft',
          }, { onConflict: 'fxf_id,valuation_date' });
        if (error) { skipped++; continue; }
        saved++;
      }
      if (saved > 0) { try { localStorage.removeItem(FX_PENDING_KEY); } catch { /* ignore */ } } // Replace ลง DB แล้ว → DB เป็นตัวจริง ล้าง pending
      toast.success(`✓ บันทึกอัตรา (Draft) ${saved} · ข้าม ${skipped} — ยังไม่ลงบัญชี`);
      await runPreview();   // refresh → ขึ้น badge "saved"
    } catch (e: any) {
      toast.error(e.message ?? 'save failed');
    } finally {
      setSaving(false);
    }
  }

  async function postAll() {
    if (!preview) return;
    // ปุ่มลงบัญชีทั้งพอร์ตเดิมไม่ตรวจสิทธิ์เลย ใครเปิดหน้าได้ก็ลงบัญชีทั้งพอร์ตได้
    if (!canPost) { toast.error('ไม่มีสิทธิ์ลงบัญชีตีราคา'); return; }
    setPosting(true);
    let postedCnt = 0;
    let skipped = 0;
    try {
      for (const row of preview) {
        if (row.alreadyPosted) { skipped++; continue; }
        const rate = effRateOf(row);
        if (rate <= 0) { skipped++; continue; }
        const { mtm_thb, notional_thb } = computeMTM(row.fxf, rate, valuationDate);
        // งวดนี้มีใบสำคัญอยู่แล้วหรือยัง — ตรวจอีกชั้นเผื่อมีคนลงจากหน้ารายละเอียดระหว่างกำลังดูตัวอย่าง
        try {
          await assertNoValuationJE(row.fxf.id, valuationPeriod(valuationDate));
        } catch { skipped++; continue; }
        // Upsert valuation row (Draft) — รองรับทั้งกรณีบันทึก Draft มาก่อน หรือลงตรงเลย
        const { data: val, error } = await supabase
          .from('fx_valuations')
          .upsert({
            fxf_id: row.fxf.id,
            valuation_date: valuationDate,
            month_end_rate: rate,
            contract_rate: row.fxf.forward_rate,
            notional_amount: row.fxf.notional_amount_foreign ?? row.fxf.amount_buy ?? 0,
            notional_thb,
            mtm_thb,
            status: 'Draft',
          }, { onConflict: 'fxf_id,valuation_date' })
          .select()
          .single();
        if (error) { skipped++; continue; }
        // ใช้ผังบัญชีที่ผูกไว้กับสัญญาแต่ละใบ — ถ้าไม่ได้ผูกจะตกไปใช้ค่าตั้งต้นเอง
        await postFXValuationJE(val as any, row.fxf.fxf_no, row.fxf.acct_cards as any);
        postedCnt++;
      }
      if (postedCnt > 0) { try { localStorage.removeItem(FX_PENDING_KEY); } catch { /* ignore */ } } // ลงบัญชีแล้ว → DB เป็นตัวจริง ล้าง pending
      toast.success(`✓ Posted ${postedCnt} · Skipped ${skipped}`);
      onPosted();
      onClose();
      setPreview(null);
    } catch (e: any) {
      toast.error(e.message ?? 'post failed');
    } finally {
      setPosting(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth keepMounted>
      <DialogTitle>FX Forward — Monthly Valuation (MTM)</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            ณ สิ้นเดือนต้อง revalue FX Forward ที่ Active ทั้งหมด → post Unrealized FX Gain/Loss
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 2 }}>
            <TextField
              type="date"
              label="Valuation Date (สิ้นเดือน)"
              value={valuationDate}
              onChange={(e) => setValuationDate(e.target.value)}
              InputLabelProps={{ shrink: true }}
            />
            <TextField inputProps={{ maxLength: 2000 }}
              label="Spot Rates per Currency (NetSuite)"
              multiline
              minRows={3}
              value={ratesText}
              onChange={(e) => setRatesText(e.target.value)}
              helperText={spotFetchedAt
                ? `ข้อมูล ณ วันที่ ${fmtDate(spotFetchedAt.asOf)}`
                : 'ยังไม่ได้ดึง — กด "ดึง Spot Rate จาก NetSuite"'}
            />
          </Box>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button variant="outlined" disabled={fetchingRates || previewing} onClick={fetchRatesFromNS}>
              {fetchingRates || previewing ? 'กำลังดึง/คำนวณ...' : '⬇ ดึง Spot Rate จาก NetSuite'}
            </Button>
            {preview && preview.length > 0 && (
              <Button variant="contained" color="primary" disabled={saving || posting} onClick={saveDraftRates}>
                {saving ? 'กำลังบันทึก...' : 'Replace Spot Rate'}
              </Button>
            )}
          </Box>

          {preview && (
            <TableContainer component={Card} variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow sx={{ '& th': { whiteSpace: 'nowrap', verticalAlign: 'bottom', fontWeight: 600, bgcolor: 'grey.50' } }}>
                    <TableCell>FXF</TableCell>
                    <TableCell>CCY</TableCell>
                    <TableCell align="right">Notional</TableCell>
                    <TableCell align="right">Forward Rate</TableCell>
                    <TableCell align="right">Spot Rate เดิม</TableCell>
                    <TableCell align="right">Spot Rate ใหม่&nbsp;(NetSuite)</TableCell>
                    <TableCell align="center">
                      <Checkbox
                        size="small"
                        sx={{ p: 0, mr: 0.5 }}
                        checked={allReplaceOn}
                        indeterminate={someReplaceOn && !allReplaceOn}
                        disabled={replaceable.length === 0}
                        onChange={() => setAllReplace(!allReplaceOn)}
                      />
                      Replace
                    </TableCell>
                    <TableCell align="right">MTM (THB)</TableCell>
                    <TableCell>Status</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {preview.length === 0 && (
                    <TableRow><TableCell colSpan={9} sx={{ textAlign: 'center', color: 'text.secondary', py: 3 }}>ไม่พบ FX Forward ที่ Active ณ วันที่นี้</TableCell></TableRow>
                  )}
                  {preview.map((r) => {
                    const used = effRateOf(r);
                    const { mtm_thb } = used > 0 ? computeMTM(r.fxf, used, valuationDate) : { mtm_thb: 0 };
                    const diff = r.nsRate != null && Math.abs(r.nsRate - r.currentRate) > 1e-9;
                    return (
                    <TableRow key={r.fxf.id}>
                      <TableCell>{r.fxf.fxf_no}</TableCell>
                      <TableCell>{r.fxf.currency}</TableCell>
                      <TableCell align="right">{fmtMoney(r.fxf.notional_amount_foreign ?? r.fxf.amount_buy)}</TableCell>
                      <TableCell align="right">{Number(r.fxf.forward_rate).toFixed(4)}</TableCell>
                      <TableCell align="right" sx={{ color: r.replace && diff ? 'text.disabled' : 'inherit', textDecoration: r.replace && diff ? 'line-through' : 'none' }}>
                        {r.currentRate > 0 ? r.currentRate.toFixed(4) : <Chip size="small" label="missing" color="warning" />}
                      </TableCell>
                      <TableCell align="right" sx={{ color: diff ? 'primary.main' : 'text.secondary', fontWeight: diff ? 600 : 400 }}>
                        {r.nsRate != null ? r.nsRate.toFixed(4) : '—'}
                      </TableCell>
                      <TableCell align="center">
                        <Checkbox
                          size="small"
                          checked={r.replace}
                          disabled={r.nsRate == null || r.alreadyPosted}
                          onChange={() => toggleReplace(r.fxf.id)}
                        />
                      </TableCell>
                      <TableCell align="right" sx={{ color: mtm_thb > 0 ? 'success.main' : mtm_thb < 0 ? 'error.main' : 'inherit', fontWeight: 600 }}>
                        {used > 0 ? fmtMoney(mtm_thb) : '—'}
                      </TableCell>
                      <TableCell>
                        {r.alreadyPosted ? <Chip size="small" label="posted" color="success" /> : used <= 0 ? <Chip size="small" label="no rate" color="warning" /> : r.savedDraft ? <Chip size="small" label="saved" color="info" /> : <Chip size="small" label="ready" />}
                      </TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={!preview || preview.length === 0 || posting || !canPost}
          title={!canPost ? 'ไม่มีสิทธิ์ลงบัญชีตีราคา' : ''}
          onClick={postAll}
        >
          {posting ? 'กำลังลงบัญชี...' : 'ลงบัญชีทั้งหมด'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
