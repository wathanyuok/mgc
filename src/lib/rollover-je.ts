// Roll Over — reclass JE กลาง (ใช้ร่วม PN / TR / FP)
//
// Roll Over = ต่ออายุตั๋ว ไม่มีเงินสด → ต้อง reclass ล้างหนี้ตั๋วเดิม + ทบดอกค้างเข้าเงินต้น
// แล้วตั้งหนี้ตั๋วใหม่ (กันนับเงินสด + หนี้สินซ้ำใน GL) · ตาม Accounting Mapping (แถว Roll Over)
//
//   Dr หนี้ตั๋วเดิม (note)           = เงินต้นเดิม
//   Dr ดอกเบี้ยค้าง (accrued)        = ดอกที่ทบเข้าต้น (ถ้ามี)
//     Cr หนี้ตั๋วใหม่ (note)          = เงินต้นใหม่ (= เดิม + ดอกทบ)
//   (ไม่มีบรรทัดเงินสด)
import { createJE, postJE } from './je';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface RolloverReclassInput {
  /** source_type ของใบ JE — เช่น 'PN_ROLLOVER' | 'TR_ROLLOVER' | 'FP_ROLLOVER' */
  sourceType: string;
  /** id ของตั๋วใหม่ (rollover-child) */
  sourceId: string;
  jeDate: string;
  /** ชื่อสัญญา/ตั๋วใหม่ — ใช้ในคำอธิบาย JE */
  label: string;
  /** บัญชีหนี้สิน (Note Payable / Liability) — ใช้ทั้งฝั่งล้างเดิม + ตั้งใหม่ */
  note: { code: string; name: string };
  /** บัญชีดอกเบี้ยค้างจ่าย — ใช้ตอนทบดอกเข้าต้น (ถ้าไม่มีดอกทบ ไม่ต้องส่ง) */
  accrued?: { code: string; name: string };
  /** เงินต้นตั๋วใหม่ (= เงินต้นเดิม + ดอกทบ) */
  newPrincipal: number;
  /** ดอกเบี้ยค้างที่ทบเข้าเงินต้น (0 = ไม่ทบ) */
  accruedAmount?: number;
  /** เลข/ชื่อตั๋วเดิมที่ roll over มา — ใส่ใน description + memo เพื่อ traceback (ไม่มี = ไม่ใส่) */
  oldRef?: string | null;
  postedBy?: string;
}

/** สร้าง + โพสต์ JE reclass ของ Roll Over (ไม่มีเงินสด) · คืนใบ JE */
export async function postRolloverReclassJE(input: RolloverReclassInput) {
  const newPrincipal = round2(input.newPrincipal);
  const accrued = round2(input.accruedAmount ?? 0);
  const oldPrincipal = round2(newPrincipal - accrued);

  const fromTxt = input.oldRef ? ` ${input.oldRef}` : ''; // เลขตั๋วเดิม (ถ้ามี) สำหรับ traceback
  const lines: any[] = [
    { account_code: input.note.code, account_name: input.note.name, dr: oldPrincipal, description: `ล้างหนี้ตั๋วเดิม${fromTxt} (Roll Over)` },
    ...(accrued > 0.005 && input.accrued
      ? [{ account_code: input.accrued.code, account_name: input.accrued.name, dr: accrued, description: 'ทบดอกเบี้ยค้างเข้าเงินต้นตั๋วใหม่' }]
      : []),
    { account_code: input.note.code, account_name: input.note.name, cr: newPrincipal, description: 'ตั้งหนี้ตั๋วใหม่ (เงินต้น + ดอกทบ)' },
  ];

  const je = await createJE({
    source_type: input.sourceType,
    source_id: input.sourceId,
    je_date: input.jeDate,
    description: input.oldRef
      ? `${input.label} — Roll Over จาก ${input.oldRef} (reclass · ไม่มีเงินสด)`
      : `${input.label} — Roll Over (reclass ตั๋วเดิม → ตั๋วใหม่ · ไม่มีเงินสด)`,
    remark: input.oldRef ? `Roll Over from ${input.oldRef} → ${input.label}` : undefined,
    lines,
  });
  await postJE(je.id, input.postedBy ?? 'user');
  return je;
}
