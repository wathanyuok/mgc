// ─────────────────────────────────────────────────────────────────────────────
// Roll Over guard — กติกากลางสำหรับ P/N, T/R, Floor Plan
//
// นิยาม "ROLL OVER CONDITION MAXIMUM TERM (DAYS)" (CA.rollover_max_days):
//   แบบ A — Per-note tenor (มาตรฐานธนาคาร)
//   = อายุของตั๋ว "แต่ละใบ" (รวมใบที่ roll แล้ว) ห้ามเกิน max_days
//   วัดจาก (maturity ของใบนั้น − วันเกิดของใบนั้น) ไม่ใช่อายุรวมทั้งโซ่
//
// ส่วนจำนวนครั้งคุมด้วย CA.rollover_max_times แยกต่างหาก
// exposure รวม ≈ max_days × (max_times+1) โดยนัย
//
// เดิมโค้ด 3 หน้าใช้แบบ B (cumulative: earliestStart → maturity ล่าสุด)
// ซึ่งทำให้ max_days ขัดกับ term ของตั๋วได้ง่าย — ย้ายมาแบบ A ที่นี่
// ─────────────────────────────────────────────────────────────────────────────

import { addDaysISO, diffDaysISO } from './format';

export interface RolloverLimits {
  /** CA.rollover_max_times — จำนวนครั้งสูงสุด (null = ไม่จำกัด) */
  max_times: number | null;
  /** CA.rollover_max_days — อายุต่อใบสูงสุด (null = ไม่จำกัด) */
  max_days: number | null;
}

export interface RolloverCheck {
  canRollover: boolean;
  errors: string[];
  warnings: string[];
  /** จำนวนครั้งหลัง roll ครั้งนี้ (= chainCount + 1) */
  newCount: number;
}

/**
 * ตรวจ Roll Over แบบ A (per-note tenor).
 * @param chainCount  จำนวนครั้งที่ roll มาแล้ว (ก่อนครั้งนี้)
 * @param newTermDays อายุตั๋วใบใหม่ = (maturity ใหม่ − วันเกิดตั๋วใหม่) · null ถ้ายังไม่กรอก
 * @param limits      เพดานจาก CA
 */
export function checkRollover(opts: {
  chainCount: number;
  newTermDays: number | null;
  limits: RolloverLimits;
}): RolloverCheck {
  const { chainCount, newTermDays, limits } = opts;
  const errors: string[] = [];
  const warnings: string[] = [];
  const newCount = chainCount + 1;

  if (limits.max_times != null && newCount > limits.max_times) {
    errors.push(
      limits.max_times === 0
        ? 'CA กำหนด Roll Over สูงสุด 0 ครั้ง — Roll Over ไม่ได้'
        : `เกิน Maximum Roll Over (${limits.max_times} ครั้ง จาก CA)`,
    );
  }

  if (limits.max_days != null && newTermDays != null) {
    if (newTermDays <= 0) {
      errors.push('อายุตั๋วใหม่ต้องมากกว่า 0 วัน');
    } else if (newTermDays > limits.max_days) {
      errors.push(`อายุตั๋วใหม่ ${newTermDays} วัน เกินเพดานต่อใบ ${limits.max_days} วัน (จาก CA)`);
    } else if (newTermDays > limits.max_days * 0.9) {
      warnings.push(`อายุตั๋วใหม่ ${newTermDays} วัน ใกล้เพดานต่อใบ ${limits.max_days} วัน`);
    }
  }

  return { canRollover: errors.length === 0, errors, warnings, newCount };
}

/**
 * ปุ่ม Roll Over ควรปิดไหม — เพราะครบจำนวนครั้งสูงสุด (รวมกรณี max = 0)
 */
export function isRolloverMaxedByTimes(chainCount: number, max_times: number | null): boolean {
  return max_times != null && chainCount + 1 > max_times;
}

/**
 * ข้อความ tooltip ตอนปุ่มถูกปิดเพราะครบจำนวนครั้ง
 */
export function rolloverMaxedReason(max_times: number | null): string {
  return max_times === 0
    ? 'CA กำหนด Roll Over สูงสุด 0 ครั้ง — Roll Over ไม่ได้'
    : `ครบจำนวน Roll Over สูงสุด (${max_times} ครั้ง) ที่ CA กำหนดแล้ว`;
}

/**
 * Maturity ใหม่สูงสุดที่เลือกได้ (แบบ A) = วันเกิดตั๋วใหม่ + max_days
 * ใช้เซ็ต attribute `max` ของ <input type="date">
 * @returns ISO date หรือ null (ถ้าไม่มีเพดาน/ไม่มีวันเริ่ม)
 */
export function maxRolloverMaturityISO(
  newNoteStartISO: string | null | undefined,
  max_days: number | null,
): string | null {
  if (!newNoteStartISO || max_days == null) return null;
  return addDaysISO(newNoteStartISO, max_days);
}

/**
 * ตรวจอายุ (tenor) ของตั๋ว 1 ใบ ตอน "สร้าง/บันทึก" ว่าไม่เกินเพดานต่อใบ
 * ใช้กับตั๋วต้นฉบับด้วย ไม่ใช่เช็คแค่ตอน roll
 * @returns ข้อความ error หรือ null ถ้าผ่าน
 */
export function checkNoteTerm(
  startISO: string | null | undefined,
  maturityISO: string | null | undefined,
  max_days: number | null,
): string | null {
  if (max_days == null || !startISO || !maturityISO) return null;
  const term = diffDaysISO(startISO, maturityISO);
  if (term > max_days) {
    return `อายุตั๋ว ${term} วัน เกินเพดานต่อใบ ${max_days} วัน ที่ CA กำหนด`;
  }
  return null;
}
