// className กลางสำหรับช่อง "แก้ตารางเอง" ในตารางผ่อน (NumInput ในเซลล์ตาราง)
// ช่องที่แก้ได้มี "กรอบฟ้า + พื้นฟ้าอ่อน" ตลอด → เห็นชัดทันทีว่าแก้ได้ (ไม่ต้อง hover)
// ตัวเลขชิดขวา · focus เป็นพื้นขาว+กรอบเข้ม · ใช้ร่วมทุกโมดูล (PN/TR/FP/Loan/OD/LG) ให้ align เหมือนกันหมด
export const SCHED_EDIT_CLS =
  "!w-full [&_.MuiInputBase-input]:!text-right [&_.MuiInputBase-input]:!px-1.5 [&_.MuiInputBase-input]:!py-0.5 " +
  "[&_.MuiInputBase-input]:!border [&_.MuiInputBase-input]:!border-blue-300 [&_.MuiInputBase-input]:!bg-blue-50 " +
  "[&_.MuiInputBase-input]:!rounded [&_.MuiInputBase-input]:!tabular-nums " +
  "[&_.MuiInputBase-input]:hover:!bg-blue-100 [&_.MuiInputBase-input]:hover:!border-blue-400 " +
  "[&_.MuiInputBase-input]:focus:!bg-white [&_.MuiInputBase-input]:focus:!border-blue-500 [&_.MuiInputBase-input]:focus:!ring-2 [&_.MuiInputBase-input]:focus:!ring-blue-200";
