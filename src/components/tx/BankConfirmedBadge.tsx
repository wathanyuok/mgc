// ป้าย "🏦 Bank Confirmed" กลาง — ใช้ในคอลัมน์ "Bank" ของตารางผ่อนทุกโมดูล (PN/TR/FP/Loan/Lease)
// รับ bank line ที่ match งวดนั้นจาก Bank Statement · คลิกเปิดใบ Bank Statement ได้ · ไม่มี = "—"
import { fmtDate, fmtMoney } from '@/lib/format';
import type { BankConfirmedLine } from '@/lib/bank-statement-match';

export function BankConfirmedBadge({ line }: { line?: BankConfirmedLine | null }) {
  if (!line) return <span className="text-[10px] text-muted">—</span>;
  return (
    <a
      href={`/master/bank-statement/${line.bank_statement_id}`}
      className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-100 text-sky-700 hover:bg-sky-200 hover:underline"
      title={`Bank Statement: ${fmtDate(line.txn_date)} · ${fmtMoney(line.amount)} · ${line.description ?? ''}`}
    >
      🏦 Bank Confirmed
    </a>
  );
}
