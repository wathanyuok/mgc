// ============================================================================
// Reverse-date confirm dialog (ใช้ร่วมกัน JEDetail + JEList)
//   - synced JE  → ออกใบกลับรายการจริง → ให้เลือกวันกลับรายการ + preview งวดบัญชี
//   - unsynced   → ยกเลิก (void) ไม่มีใบใหม่ → ยืนยันเฉยๆ
//
// ช่วงวันที่อนุญาต = [min(วันนี้, วันใบเดิม), max(วันนี้, วันใบเดิม)]
//   รองรับใบที่ลง je_date = Due Date อนาคต (ดอกเบี้ยรายงวด) และ back-date ลงงวดเดิม
// ============================================================================

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 'YYYY-MM-DD' → 'DD/MM/YYYY' (ไม่แตะ timezone) */
function fmtTH(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** 'YYYY-MM-DD' → 'Mmm YYYY' (งวดบัญชี · ตรงกับ posting_period) */
function fmtPeriod(iso: string): string {
  const [y, m] = iso.split('-');
  const mi = Number(m) - 1;
  return mi >= 0 && mi < 12 ? `${MONTHS[mi]} ${y}` : iso;
}

export interface ReverseDialogResult {
  confirmed: boolean;
  reverseDate?: string; // ส่งคืนเฉพาะ synced + confirmed
}

export async function confirmReverseDate(opts: {
  jeNumber: string;
  jeDate: string | null | undefined;
  synced: boolean;
}): Promise<ReverseDialogResult> {
  const Swal = (await import('sweetalert2')).default;
  const today = todayISO();
  const origDate = String(opts.jeDate ?? '').slice(0, 10);
  const lo = origDate && origDate < today ? origDate : today;
  const hi = origDate && origDate > today ? origDate : today;
  const singleDay = lo === hi;

  // ── เคสยังไม่ส่ง NetSuite → ยกเลิก (void) ────────────────────────────────
  if (!opts.synced) {
    const res = await Swal.fire({
      icon: 'warning',
      title: `ยกเลิกใบสำคัญ ${opts.jeNumber}?`,
      html: `<div style="font-size:14px;color:#4b5563;line-height:1.6">ใบนี้ยังไม่ได้ส่งเข้า NetSuite<br>ระบบจะเปลี่ยนสถานะเป็น <b>ยกเลิก</b> โดยไม่ออกใบสำคัญใหม่</div>`,
      showCancelButton: true,
      confirmButtonText: 'ยกเลิกใบสำคัญ',
      cancelButtonText: 'ปิด',
      confirmButtonColor: '#dc2626',
      cancelButtonColor: '#6b7280',
    });
    return { confirmed: res.isConfirmed };
  }

  // ── เคส synced → ออกใบกลับรายการจริง + เลือกวัน ───────────────────────────
  const html = `
    <div style="text-align:left">
      <div style="font-size:13.5px;color:#4b5563;line-height:1.6;margin-bottom:16px">
        ระบบจะออกใบสำคัญใหม่ที่กลับด้านเดบิต-เครดิตมาหักล้างใบนี้ · <b>ใบเดิมยังคงอยู่</b>
      </div>
      <div style="display:flex;gap:10px;margin-bottom:16px">
        <div style="flex:1;background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:10px 12px">
          <div style="font-size:11px;color:#9ca3af;margin-bottom:2px">วันใบเดิม (JE Date)</div>
          <div style="font-size:14px;font-weight:600;color:#111827">${origDate ? fmtTH(origDate) : '—'}</div>
        </div>
        <div style="flex:1;background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:10px 12px">
          <div style="font-size:11px;color:#9ca3af;margin-bottom:2px">เลือกได้ในช่วง</div>
          <div style="font-size:13px;font-weight:600;color:#111827">${singleDay ? fmtTH(lo) : `${fmtTH(lo)} – ${fmtTH(hi)}`}</div>
        </div>
      </div>
      <label for="rev-date-input" style="font-size:12.5px;font-weight:600;color:#374151;display:block;margin-bottom:6px">
        วันที่กลับรายการ (Reverse Date)
      </label>
      <input id="rev-date-input" type="date" value="${today}" min="${lo}" max="${hi}"
        style="width:100%;padding:11px 13px;border:1px solid #d1d5db;border-radius:10px;font-size:15px;box-sizing:border-box;color:#111827;outline:none" />
      <div style="margin-top:12px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:10px 13px;font-size:13.5px;color:#1e40af;display:flex;align-items:center;gap:8px">
        <span>จะลงในงวดบัญชี</span>
        <b id="rev-period-preview" style="font-size:14px">${fmtPeriod(today)}</b>
      </div>
    </div>`;

  const res = await Swal.fire({
    title: `กลับรายการใบสำคัญ ${opts.jeNumber}`,
    html,
    width: 480,
    showCancelButton: true,
    confirmButtonText: 'กลับรายการ',
    cancelButtonText: 'ปิด',
    confirmButtonColor: '#dc2626',
    cancelButtonColor: '#6b7280',
    focusConfirm: false,
    didOpen: () => {
      const input = document.getElementById('rev-date-input') as HTMLInputElement | null;
      const preview = document.getElementById('rev-period-preview');
      const onInput = () => {
        if (input && preview) preview.textContent = input.value ? fmtPeriod(input.value) : '—';
        if (input) input.style.borderColor = '#d1d5db';
      };
      input?.addEventListener('input', onInput);
    },
    preConfirm: () => {
      const input = document.getElementById('rev-date-input') as HTMLInputElement | null;
      const val = input?.value || '';
      if (!val || val < lo || val > hi) {
        if (input) input.style.borderColor = '#dc2626';
        Swal.showValidationMessage(`กรุณาเลือกวันในช่วง ${fmtTH(lo)} – ${fmtTH(hi)}`);
        return false;
      }
      return val;
    },
  });

  if (res.isConfirmed) return { confirmed: true, reverseDate: String(res.value) };
  return { confirmed: false };
}
