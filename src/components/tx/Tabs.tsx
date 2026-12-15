import { type ReactNode, useState } from 'react';
import { Card, CardContent, Tabs as MuiTabs, Tab, Box } from '@mui/material';

export interface TabDef {
  key: string;
  label: string;
  render: () => ReactNode;
  unmountOnHide?: boolean;
  /** แท็บที่เพิ่มใหม่ (รอ Reconfirm) — แสดง label สีแดง */
  isNew?: boolean;
}

// ซ่อนแท็บ "Accounting" ทุกหน้า — เปลี่ยนเป็น true เพื่อซ่อนอีกครั้ง
const HIDE_ACCOUNTING_TAB = false;

export function Tabs({ tabs: allTabs, defaultTab }: { tabs: TabDef[]; defaultTab?: string }) {
  const tabs = HIDE_ACCOUNTING_TAB ? allTabs.filter((t) => t.label !== 'Accounting') : allTabs;
  const [active, setActive] = useState(defaultTab ?? tabs[0]?.key);
  return (
    <Box>
      <MuiTabs
        value={active}
        onChange={(_, v) => setActive(v)}
        variant="scrollable"
        scrollButtons="auto"
        sx={{ borderBottom: 1, borderColor: 'divider' }}
      >
        {tabs.map((t) => (
          // data-tab-btn — ให้ตัวตรวจช่องบังคับสลับมาแท็บนี้ได้เอง เมื่อพบช่องที่ยังไม่กรอกซ่อนอยู่ข้างใน
          <Tab key={t.key} value={t.key} label={t.label} data-tab-btn={t.key}
            sx={t.isNew ? { color: '#dc2626', '&.Mui-selected': { color: '#dc2626' } } : undefined} />
        ))}
      </MuiTabs>
      <Card sx={{ borderTopLeftRadius: 0, borderTopRightRadius: 0, borderTop: 0 }}>
        <CardContent>
          {tabs.map((t) => {
            const isActive = t.key === active;
            if (t.unmountOnHide && !isActive) return null;
            return (
              <div key={t.key} data-tab-panel={t.key} style={{ display: isActive ? 'block' : 'none' }}>
                {t.render()}
              </div>
            );
          })}
        </CardContent>
      </Card>
    </Box>
  );
}
