import { caDateCoverageWarning, caMaturityWarning, type CaDateItem } from '@/lib/ca-inherit';

/**
 * ข้อความเตือนใต้ช่องเลือกวงเงิน (CA) — โชว์เมื่อ CA ที่เลือกไว้ครอบคลุมวันทำรายการไม่ถึง
 * (เช่น เลือก CA ไว้ก่อน แล้วมาแก้วันที่ทีหลังให้หลุดช่วง · dropdown กรองไม่ทันเพราะเลือกไปแล้ว)
 * ใช้ร่วมทุกโมดูลธุรกรรม:  <CaDateCoverageNote ca={selectedCa} txDate={form.transaction_date} />
 */
export function CaDateCoverageNote({
  ca,
  txDate,
  maturity,
}: {
  ca: CaDateItem | null | undefined;
  txDate: string | null | undefined;
  /** วันครบกำหนด — เตือน soft เมื่อเกินวันสิ้นสุด CA (ไม่บล็อก) */
  maturity?: string | null;
}) {
  const msg = caDateCoverageWarning(ca, txDate);
  const matMsg = maturity !== undefined ? caMaturityWarning(ca, maturity) : null;
  if (!msg && !matMsg) return null;
  return (
    <>
      {msg && <p className="text-[10px] text-red-600 italic mt-0.5">⚠ {msg}</p>}
      {matMsg && <p className="text-[10px] text-amber-700 italic mt-0.5">⚠ {matMsg}</p>}
    </>
  );
}
