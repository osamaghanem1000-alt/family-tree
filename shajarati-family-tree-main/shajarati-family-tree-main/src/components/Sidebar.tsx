import React, { useState, useRef } from 'react';
import ReactDOM from 'react-dom';
import { TreePine, Maximize, FilterX, ArrowRight, Upload, Shrink, Expand } from 'lucide-react';
import { PieChart, Pie, Cell, Tooltip } from 'recharts';

interface AgeCat {
  label: string;
  count: number;
  color: string;
}

interface Stats {
  total: number;
  alive: number;
  deceased: number;
  unknown: number;
  byGen: number[];
  aliveByGen: number[];
  ageCats: AgeCat[];
  averageAge: number;
  ageCatsByClan: Record<string, AgeCat[]>;
}

interface Props {
  stats: Stats;
  generationFilter: Set<number>;
  statusFilter: Set<string>;
  clanFilter: Set<string>;
  onGenerationFilterChange: (gen: Set<number>) => void;
  onStatusFilterChange: (status: Set<string>) => void;
  onClanFilterChange: (clan: Set<string>) => void;
  onClearAll?: () => void;
}

const GEN_COLORS = [
  '#8096a7', '#6b9e8a', '#c4a35a', '#b07842', '#8b6b4a',
  '#a7aeb1', '#7a9bb5', '#c9b896', '#9b7653', '#6e8b7a',
];

const CLANS = [
  { key: 'ال محيا', label: 'ال محيا', count: 93 },
  { key: 'ال عبد المحيي', label: 'ال عبد المحيي', count: 78 },
  { key: 'ال مشيلح', label: 'ال مشيلح', count: 74 },
  { key: 'ال معيصب', label: 'ال معيصب', count: 47 },
  { key: 'ال معود', label: 'ال معود', count: 41 },
  { key: 'ال مسلم', label: 'ال مسلم', count: 7 },
];

const SIDEBAR_WIDTH = 52;

function FlyoutSection({ title, icon, children, minWidth = 220 }: { title: string; icon: React.ReactNode; children: React.ReactNode; minWidth?: number }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLDivElement>(null);
  const [flyoutTop, setFlyoutTop] = useState(0);

  const handleEnter = () => {
    if (triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      setFlyoutTop(rect.top);
    }
    setOpen(true);
  };

  return (
    <div
      onMouseEnter={handleEnter}
      onMouseLeave={() => setOpen(false)}
      style={{ borderBottom: '1px solid rgba(167, 174, 177, 0.15)' }}
    >
      <div
        ref={triggerRef}
        className="flex flex-col items-center gap-0.5 px-1 py-2.5 cursor-default"
        style={{ color: '#d9cebc' }}
      >
        {icon}
        <span className="text-[9px] leading-tight text-center" style={{ color: '#b9b8b4' }}>{title}</span>
      </div>
      {open && ReactDOM.createPortal(
        <>
          {/* Invisible bridge to prevent mouseleave when crossing the gap */}
          <div
            onMouseEnter={handleEnter}
            onMouseLeave={() => setOpen(false)}
            style={{
              position: 'fixed',
              top: Math.min(flyoutTop, window.innerHeight - 300),
              left: SIDEBAR_WIDTH,
              width: 8,
              height: 200,
              zIndex: 9998,
            }}
          />
          <div
            dir="rtl"
            onMouseEnter={handleEnter}
            onMouseLeave={() => setOpen(false)}
            style={{
              position: 'fixed',
              top: Math.min(flyoutTop, window.innerHeight - 300),
              left: SIDEBAR_WIDTH + 4,
              zIndex: 9999,
              minWidth,
              background: 'rgba(79, 67, 45, 0.97)',
              backdropFilter: 'blur(12px)',
              borderRadius: 10,
              border: '1px solid rgba(167, 174, 177, 0.25)',
              boxShadow: '0 12px 40px rgba(0,0,0,0.45)',
              padding: '8px 0',
            }}
          >
            <div className="px-3 py-1.5 text-xs font-semibold" style={{ color: '#d9cebc', borderBottom: '1px solid rgba(167,174,177,0.15)' }}>
              {title}
            </div>
            <div className="px-3 py-2">{children}</div>
          </div>
        </>,
        document.body
      )}
    </div>
  );
}

const AGE_RANGES: Record<string, string> = {
  'شيوخ': '60+',
  'كبار': '40-59',
  'شباب': '20-39',
  'فتيان': '13-19',
  'صغار': '0-12',
  'غير محدد': '—',
  'غير معروف': '—',
};

export function AgeChartContent({ stats, clanFilter }: { stats: Stats; clanFilter?: Set<string> }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [selectedCat, setSelectedCat] = useState<string | null>(null);

  // Determine if a single clan is selected
  const activeClan = clanFilter && clanFilter.size === 1 ? Array.from(clanFilter)[0] : null;

  // Reset drill-down when clan filter changes
  const prevClanRef = React.useRef(activeClan);
  React.useEffect(() => {
    if (prevClanRef.current !== activeClan) {
      setSelectedCat(null);
      prevClanRef.current = activeClan;
    }
  }, [activeClan]);

  // Use clan-specific data if a single clan is selected
  const displayCats = activeClan && stats.ageCatsByClan?.[activeClan]
    ? stats.ageCatsByClan[activeClan]
    : stats.ageCats;

  const totalAlive = displayCats.reduce((s, c) => s + c.count, 0);
  const total = totalAlive;

  const pieData = [
    ...displayCats.map(c => ({ name: c.label, value: c.count, color: c.color })),
  ].filter(d => d.value > 0);

  const CLAN_COLORS = ['#8096a7', '#6b9e8a', '#c4a35a', '#b07842', '#8b6b4a', '#a7aeb1', '#7a9bb5', '#c9b896'];

  const CustomTooltip = ({ active, payload }: any) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    const pct = total > 0 ? Math.round((d.value / total) * 100) : 0;
    const range = AGE_RANGES[d.name] || '—';
    return (
      <div dir="rtl" style={{ background: 'rgba(56,46,30,0.95)', border: '1px solid rgba(167,174,177,0.3)', borderRadius: 8, padding: '8px 12px', minWidth: 120 }}>
        <div className="flex items-center gap-1.5 text-xs font-semibold mb-1">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: d.color }} />
          <span style={{ color: '#d9cebc' }}>{d.name}</span>
        </div>
        <div className="text-[11px] space-y-0.5" style={{ color: '#b9b8b4' }}>
          <div>العدد: <span className="font-bold" style={{ color: '#d9cebc' }}>{d.value}</span></div>
          <div>النسبة: <span className="font-bold" style={{ color: '#d9cebc' }}>{pct}%</span></div>
          {range !== '—' && <div>الفئة: <span className="font-bold" style={{ color: '#d9cebc' }}>{range} سنة</span></div>}
        </div>
      </div>
    );
  };

  const renderActiveLabel = ({ cx, cy, midAngle, innerRadius, outerRadius, index }: any) => {
    if (activeIndex !== index) return null;
    const RADIAN = Math.PI / 180;
    const radius = innerRadius + (outerRadius - innerRadius) * 0.5;
    const x = cx + radius * Math.cos(-midAngle * RADIAN);
    const y = cy + radius * Math.sin(-midAngle * RADIAN);
    return (
      <text x={x} y={y} fill="#fff" textAnchor="middle" dominantBaseline="central" fontSize={11} fontWeight={700}>
        {pieData[index]?.value}
      </text>
    );
  };

  // Drill-down view: show clan breakdown for selected category
  if (selectedCat) {
    // Always use global clan data for drill-down comparison
    const globalCatsByClan = stats.ageCatsByClan || {};
    const clanData: { name: string; value: number; color: string }[] = [];
    Object.keys(globalCatsByClan).forEach((clan, i) => {
      const catEntry = globalCatsByClan[clan].find(c => c.label === selectedCat);
      if (catEntry && catEntry.count > 0) {
        clanData.push({ name: clan, value: catEntry.count, color: CLAN_COLORS[i % CLAN_COLORS.length] });
      }
    });
    clanData.sort((a, b) => b.value - a.value);
    const catTotal = clanData.reduce((s, c) => s + c.value, 0);
    const maxVal = clanData.length > 0 ? clanData[0].value : 1;

    return (
      <div dir="rtl">
        <button
          onClick={() => setSelectedCat(null)}
          className="flex items-center gap-1.5 mb-2 text-xs transition-opacity hover:opacity-70"
          style={{ color: '#8096a7' }}
        >
          <ArrowRight className="w-3.5 h-3.5" />
          <span>رجوع</span>
        </button>
        <div className="flex items-center gap-1.5 mb-2">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: pieData.find(d => d.name === selectedCat)?.color || '#8096a7' }} />
          <span className="text-xs font-bold" style={{ color: '#d9cebc' }}>{selectedCat}</span>
          <span className="text-[10px]" style={{ color: '#b9b8b4' }}>({catTotal})</span>
        </div>
        <div className="space-y-1.5">
          {clanData.map(c => {
            const pct = catTotal > 0 ? Math.round((c.value / catTotal) * 100) : 0;
            const barW = maxVal > 0 ? (c.value / maxVal) * 100 : 0;
            const isActive = activeClan === c.name;
            return (
              <div key={c.name} style={{
                borderRadius: 6,
                padding: '2px 4px',
                background: isActive ? 'rgba(107,158,138,0.15)' : 'transparent',
                border: isActive ? '1px solid rgba(107,158,138,0.4)' : '1px solid transparent',
              }}>
                <div className="flex items-center justify-between text-[10px] mb-0.5">
                  <span style={{ color: isActive ? '#d9cebc' : '#b9b8b4', fontWeight: isActive ? 700 : 400 }}>{c.name}</span>
                  <div className="flex items-center gap-1">
                    <span className="font-semibold" style={{ color: '#d9cebc' }}>{c.value}</span>
                    <span style={{ color: '#8a8880' }}>{pct}%</span>
                  </div>
                </div>
                <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(167,174,177,0.15)' }}>
                  <div className="h-full rounded-full transition-all" style={{ width: `${barW}%`, background: c.color }} />
                </div>
              </div>
            );
          })}
        </div>
        {clanData.length === 0 && (
          <div className="text-[10px] text-center py-2" style={{ color: '#b9b8b4' }}>لا توجد بيانات</div>
        )}
      </div>
    );
  }

  return (
    <div dir="rtl">
      {activeClan && (
        <div className="text-[10px] font-bold mb-1.5 text-center" style={{ color: '#8096a7' }}>
          {activeClan}
        </div>
      )}
      <div className="flex items-start gap-2">
      {/* Legend - Right side */}
      <div className="flex-1 space-y-1 text-[10px] pt-1 min-w-0">
        {pieData.map(d => {
          const pct = total > 0 ? Math.round((d.value / total) * 100) : 0;
          return (
            <div
              key={d.name}
              className="flex items-center justify-between cursor-pointer rounded px-1 -mx-1 transition-colors"
              style={{ padding: '2px 4px' }}
              onClick={() => setSelectedCat(d.name)}
              onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(128,150,167,0.15)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            >
              <div className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: d.color }} />
                <span style={{ color: '#b9b8b4' }} className="truncate">{d.name} <span style={{ color: '#8a8880', fontSize: '0.85em' }}>{AGE_RANGES[d.name] !== '—' ? AGE_RANGES[d.name] : ''}</span></span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span className="font-semibold" style={{ color: '#d9cebc' }}>{d.value}</span>
                <span style={{ color: '#b9b8b4' }}>{pct}%</span>
              </div>
            </div>
          );
        })}
        <div className="mt-1 pt-1" style={{ borderTop: '1px solid rgba(167,174,177,0.2)' }}>
          <div className="flex items-center justify-between">
            <span className="font-semibold" style={{ color: '#d9cebc', fontSize: '10px' }}>مجموع الأحياء</span>
            <span className="font-bold" style={{ color: '#d9cebc' }}>{totalAlive}</span>
          </div>
        </div>
      </div>

      {/* Pie Chart - Left side */}
      <div className="relative shrink-0" style={{ width: 130, height: 130 }}>
        <PieChart width={130} height={130}>
          <Pie
            data={pieData}
            cx={65}
            cy={65}
            innerRadius={32}
            outerRadius={58}
            dataKey="value"
            stroke="none"
            label={renderActiveLabel}
            labelLine={false}
            onMouseEnter={(_, i) => setActiveIndex(i)}
            onMouseLeave={() => setActiveIndex(null)}
            onClick={(_, i) => setSelectedCat(pieData[i]?.name || null)}
            style={{ cursor: 'pointer' }}
          >
            {pieData.map((d, i) => (
              <Cell
                key={i}
                fill={d.color}
                opacity={activeIndex === null || activeIndex === i ? 1 : 0.4}
                style={{ cursor: 'pointer', transition: 'opacity 0.2s' }}
              />
            ))}
          </Pie>
          <Tooltip content={<CustomTooltip />} wrapperStyle={{ zIndex: 10 }} />
        </PieChart>
        {/* Center average age */}
        <div className="absolute flex flex-col items-center justify-center pointer-events-none" style={{ top: 65, left: 70, transform: 'translate(-50%, -50%)', zIndex: 0 }}>
          <span className="text-[8px]" style={{ color: '#b9b8b4' }}>متوسط العمر</span>
          <span className="text-lg font-bold leading-none" style={{ color: '#d9cebc' }}>{stats.averageAge > 0 ? stats.averageAge : '—'}</span>
        </div>
      </div>
      </div>
    </div>
  );
}

export default function SidebarPanel({ stats, generationFilter, statusFilter, clanFilter, onGenerationFilterChange, onStatusFilterChange, onClanFilterChange, onClearAll, ageChartVisible, onToggleAgeChart, onUpload, isFullscreen, onToggleFullscreen }: Props & { ageChartVisible: boolean; onToggleAgeChart: () => void; onUpload?: (file: File) => void; isFullscreen?: boolean; onToggleFullscreen?: () => void }) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const hasActiveFilters = generationFilter.size > 0 || clanFilter.size > 0 || statusFilter.size > 0;
  const toggleGen = (g: number) => {
    const next = new Set(generationFilter);
    if (next.has(g)) next.delete(g); else next.add(g);
    onGenerationFilterChange(next);
  };

  const toggleClan = (c: string) => {
    const next = new Set(clanFilter);
    if (next.has(c)) next.delete(c); else next.add(c);
    onClanFilterChange(next);
  };

  return (
    <>
      <div
        className="h-full overflow-y-auto flex flex-col shrink-0"
        dir="rtl"
        style={{
          width: SIDEBAR_WIDTH,
          background: 'rgba(79, 67, 45, 0.9)',
          backdropFilter: 'blur(8px)',
          borderLeft: '1px solid rgba(167, 174, 177, 0.15)',
        }}
      >
        {/* Icon header */}
        <div className="flex flex-col items-center gap-0.5 py-3" style={{ borderBottom: '1px solid rgba(167, 174, 177, 0.15)' }}>
          <TreePine className="w-5 h-5" style={{ color: '#8096a7' }} />
          <span className="text-[10px] font-bold" style={{ color: '#d9cebc' }}>{stats.total}</span>
        </div>

        <FlyoutSection
          title="الخوامس"
          icon={<span className="text-sm">👥</span>}
        >
          <div className="space-y-1.5">
            {CLANS.map(({ key, label, count }) => (
              <button
                key={key}
                onClick={() => toggleClan(key)}
                className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-sm transition-colors"
                style={{
                  background: clanFilter.has(key) ? 'rgba(107, 158, 138, 0.15)' : 'transparent',
                  color: '#b9b8b4',
                  border: clanFilter.has(key) ? '1.5px solid #6b9e8a' : '1.5px solid transparent',
                }}
              >
                <span>{label}</span>
                <span className="text-xs px-1.5 py-0.5 rounded-full" style={{ background: 'rgba(105, 105, 93, 0.3)' }}>{count}</span>
              </button>
            ))}
          </div>
        </FlyoutSection>

        <FlyoutSection
          title="أجيال"
          icon={<span className="text-sm">🔢</span>}
        >
          <div className="flex flex-wrap gap-1.5">
            {Array.from({ length: 9 }, (_, i) => i + 1).map(i => (
              <button
                key={i}
                onClick={() => toggleGen(i)}
                className="w-8 h-8 rounded-lg text-xs font-bold transition-all"
                style={{
                  background: generationFilter.has(i) ? GEN_COLORS[i] : 'rgba(105, 105, 93, 0.3)',
                  color: generationFilter.has(i) ? '#382e1e' : '#b9b8b4',
                  opacity: generationFilter.size === 0 || generationFilter.has(i) ? 1 : 0.4,
                }}
              >
                {i}
              </button>
            ))}
          </div>
        </FlyoutSection>

        {/* Age chart toggle button */}
        <div style={{ borderBottom: '1px solid rgba(167, 174, 177, 0.15)' }}>
          <button
            onClick={onToggleAgeChart}
            className="w-full flex flex-col items-center gap-0.5 px-1 py-2.5 hover:bg-white/10 transition-colors"
            style={{ color: ageChartVisible ? '#6b9e8a' : '#d9cebc' }}
            title="أعمار"
          >
            <span className="text-sm">📊</span>
            <span className="text-[9px] leading-tight text-center" style={{ color: ageChartVisible ? '#6b9e8a' : '#b9b8b4' }}>أعمار</span>
          </button>
        </div>

        {/* Clear all filters */}
        {hasActiveFilters && (
          <div style={{ borderBottom: '1px solid rgba(167, 174, 177, 0.15)' }}>
            <button
              onClick={() => { onClearAll?.(); setTimeout(() => (window as any).__treeZoom?.fit(), 200); }}
              className="w-full flex flex-col items-center gap-0.5 px-1 py-2.5 hover:bg-white/10 transition-colors"
              style={{ color: '#d9cebc' }}
              title="مسح جميع الفلاتر"
            >
              <FilterX className="w-4 h-4" />
              <span className="text-[9px] leading-tight text-center" style={{ color: '#b9b8b4' }}>مسح</span>
            </button>
          </div>
        )}

        <div style={{ borderBottom: '1px solid rgba(167,174,177,0.15)' }}>
          <button
            onClick={() => (window as any).__treeZoom?.fit()}
            className="w-full flex flex-col items-center gap-0.5 px-1 py-2.5 hover:bg-white/10 transition-colors"
            style={{ color: '#d9cebc' }}
            title="ملاءمة العرض"
          >
            <Maximize className="w-4 h-4" />
            <span className="text-[9px] leading-tight text-center" style={{ color: '#b9b8b4' }}>ملاءمة</span>
          </button>
        </div>

        {/* Fullscreen toggle */}
        <div style={{ borderBottom: '1px solid rgba(167, 174, 177, 0.15)' }}>
          <button
            onClick={onToggleFullscreen}
            className="w-full flex flex-col items-center gap-0.5 px-1 py-2.5 hover:bg-white/10 transition-colors"
            style={{ color: isFullscreen ? '#6b9e8a' : '#d9cebc' }}
            title={isFullscreen ? 'خروج من الشاشة الكاملة' : 'شاشة كاملة'}
          >
            {isFullscreen ? <Shrink className="w-4 h-4" /> : <Expand className="w-4 h-4" />}
            <span className="text-[9px] leading-tight text-center" style={{ color: isFullscreen ? '#6b9e8a' : '#b9b8b4' }}>كاملة</span>
          </button>
        </div>

        {/* Upload Excel */}
        <div style={{ borderBottom: '1px solid rgba(167, 174, 177, 0.15)' }}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUpload?.(file);
              e.target.value = '';
            }}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex flex-col items-center gap-0.5 px-1 py-2.5 hover:bg-white/10 transition-colors"
            style={{ color: '#d9cebc' }}
            title="رفع ملف Excel محدث"
          >
            <Upload className="w-4 h-4" />
            <span className="text-[9px] leading-tight text-center" style={{ color: '#b9b8b4' }}>رفع</span>
          </button>
        </div>
      </div>
    </>
  );
}
