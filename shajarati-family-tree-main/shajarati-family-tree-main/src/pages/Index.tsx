import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { parseExcelFile, parseExcelFromBuffer, buildTree } from '@/utils/parseExcel';
import { toast } from '@/hooks/use-toast';
import type { FamilyMember } from '@/types/family';
import FamilyTree from '@/components/FamilyTree';
import SidebarPanel from '@/components/Sidebar';
import { AgeChartContent } from '@/components/Sidebar';
import { Search, TreePine, PanelRightClose, PanelRightOpen, X, Clock, GripHorizontal, RotateCcw, Upload } from 'lucide-react';

interface SearchHistoryItem {
  id: string;
  name: string;
  clan: string;
  generation: number;
}

const HISTORY_KEY = 'family-tree-search-history';
const MAX_HISTORY = 8;

function loadHistory(): SearchHistoryItem[] {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
  } catch { return []; }
}

function saveHistory(items: SearchHistoryItem[]) {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(items));
}

// Fuzzy scoring: returns a relevance score (0 = no match)
function fuzzyScore(query: string, text: string): number {
  if (!query || !text) return 0;
  const q = query.trim();
  const t = text.trim();
  if (t.includes(q)) return 100;
  if (t.startsWith(q)) return 90;
  let qi = 0;
  let matched = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) { matched++; qi++; }
  }
  if (matched / q.length < 0.6) return 0;
  return matched * 10;
}

interface SearchResult {
  id: string;
  name: string;
  generation: number;
  clan: string;
  birthYear: string;
  parentId: string | null;
  score: number;
  matchField: 'اسم' | 'فخذ' | 'سنة' | 'جيل';
  fatherName: string;
  grandfatherName: string;
}

export default function Index() {
  const [root, setRoot] = useState<FamilyMember | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [generationFilter, setGenerationFilter] = useState<Set<number>>(new Set());
  const [statusFilter, setStatusFilter] = useState<Set<string>>(new Set());
  const [clanFilter, setClanFilter] = useState<Set<string>>(new Set());
  const [stats, setStats] = useState({
    total: 0, alive: 0, deceased: 0, unknown: 0,
    byGen: new Array(10).fill(0), aliveByGen: new Array(10).fill(0),
    ageCats: [] as { label: string; count: number; color: string }[],
    averageAge: 0,
    ageCatsByClan: {} as Record<string, { label: string; count: number; color: string }[]>,
  });
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [navigateToId, setNavigateToId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [history, setHistory] = useState<SearchHistoryItem[]>(loadHistory);
  const [ageChartVisible, setAgeChartVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const handler = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      document.documentElement.requestFullscreen();
    }
  }, []);
  const [isDragOver, setIsDragOver] = useState(false);
  const [filterMatchCount, setFilterMatchCount] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [dragPos, setDragPos] = useState({ x: 16, y: window.innerHeight - 260 });
  const dragOffset = useRef({ x: 0, y: 0 });
  const widgetRef = useRef<HTMLDivElement>(null);

  const addToHistory = useCallback((item: SearchHistoryItem) => {
    setHistory(prev => {
      const next = [item, ...prev.filter(h => h.id !== item.id)].slice(0, MAX_HISTORY);
      saveHistory(next);
      return next;
    });
  }, []);

  const removeFromHistory = useCallback((id: string) => {
    setHistory(prev => {
      const next = prev.filter(h => h.id !== id);
      saveHistory(next);
      return next;
    });
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    localStorage.removeItem(HISTORY_KEY);
  }, []);

  // Build a lookup map for lineage
  const memberMap = useMemo(() => {
    if (!root) return new Map<string, { id: string; name: string; parentId: string | null }>();
    const map = new Map<string, { id: string; name: string; parentId: string | null }>();
    const walk = (n: FamilyMember) => {
      map.set(n.id, { id: n.id, name: n.name, parentId: n.parentId });
      (n.children || []).forEach(walk);
    };
    walk(root);
    return map;
  }, [root]);

  // Flatten tree for search
  const flatMembers = useMemo(() => {
    if (!root) return [];
    const list: { id: string; name: string; generation: number; clan: string; birthYear: string; parentId: string | null }[] = [];
    const walk = (n: FamilyMember) => {
      list.push({ id: n.id, name: n.name, generation: n.generation, clan: n.clan, birthYear: n.birthYear, parentId: n.parentId });
      (n.children || []).forEach(walk);
    };
    walk(root);
    return list;
  }, [root]);

  // Multi-field fuzzy search with lineage
  const searchResults = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return [] as SearchResult[];
    const results: SearchResult[] = [];
    for (const m of flatMembers) {
      let bestScore = 0;
      let matchField: SearchResult['matchField'] = 'اسم';
      const nameScore = fuzzyScore(q, m.name);
      if (nameScore > bestScore) { bestScore = nameScore; matchField = 'اسم'; }
      const clanScore = fuzzyScore(q, m.clan);
      if (clanScore > bestScore) { bestScore = clanScore; matchField = 'فخذ'; }
      const yearScore = fuzzyScore(q, m.birthYear);
      if (yearScore > bestScore) { bestScore = yearScore; matchField = 'سنة'; }
      const genScore = fuzzyScore(q, String(m.generation));
      if (genScore > bestScore) { bestScore = genScore; matchField = 'جيل'; }
      if (bestScore > 0) {
        const father = m.parentId ? memberMap.get(m.parentId) : null;
        const grandfather = father?.parentId ? memberMap.get(father.parentId) : null;
        results.push({
          ...m,
          score: bestScore,
          matchField,
          fatherName: father?.name || '',
          grandfatherName: grandfather?.name || '',
        });
      }
    }
    results.sort((a, b) => b.score - a.score);
    return results.slice(0, 30);
  }, [searchQuery, flatMembers, memberMap]);

  // Group results by clan
  const groupedResults = useMemo(() => {
    const groups: { clan: string; items: SearchResult[] }[] = [];
    const map = new Map<string, SearchResult[]>();
    for (const r of searchResults) {
      const key = r.clan || 'غير محدد';
      if (!map.has(key)) { map.set(key, []); groups.push({ clan: key, items: map.get(key)! }); }
      map.get(key)!.push(r);
    }
    return groups;
  }, [searchResults]);

  const flatResults = useMemo(() => searchResults, [searchResults]);

  useEffect(() => { setSelectedIndex(0); }, [searchQuery]);

  // Ctrl+K global shortcut
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setSearchQuery('');
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  // Focus input when search opens
  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [searchOpen]);

  // Scroll selected item into view
  useEffect(() => {
    if (!listRef.current) return;
    const el = listRef.current.querySelector(`[data-result-index="${selectedIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleStats = useCallback((s: typeof stats) => setStats(s), []);

  // Drag logic for age chart widget
  const handleWidgetMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const rect = widgetRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragOffset.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    setIsDragging(true);
  }, []);

  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e: MouseEvent) => {
      setDragPos({ x: e.clientX - dragOffset.current.x, y: e.clientY - dragOffset.current.y });
    };
    const onUp = () => setIsDragging(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
  }, [isDragging]);

  const resetWidgetPos = useCallback(() => {
    setDragPos({ x: 16, y: window.innerHeight - 260 });
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file && /\.(xlsx|xls)$/i.test(file.name)) {
      handleFileUpload(file);
    } else if (file) {
      toast({ title: 'يرجى رفع ملف Excel فقط (.xlsx أو .xls)', variant: 'destructive' });
    }
  }, []);

  const handleFileUpload = useCallback(async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const members = parseExcelFromBuffer(buffer);
      const tree = buildTree(members);
      if (tree) {
        setRoot(tree);
        toast({ title: '✅ تم تحديث شجرة العائلة بنجاح' });
      } else {
        toast({ title: 'خطأ: لم يتم العثور على جذر الشجرة في الملف', variant: 'destructive' });
      }
    } catch (e) {
      toast({ title: 'خطأ في قراءة الملف', description: String(e), variant: 'destructive' });
    }
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <div className="text-center space-y-3">
          <TreePine className="w-12 h-12 text-primary mx-auto animate-pulse" />
          <p className="text-muted-foreground text-lg">جاري تحميل شجرة العائلة...</p>
        </div>
      </div>
    );
  }

  if (!root) {
    return (
      <div
        className="flex items-center justify-center h-screen"
        dir="rtl"
        style={{
          backgroundImage: 'url(/images/desert-bg.jpg)',
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
        onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragOver(false); }}
        onDrop={handleDrop}
      >
        <div className="absolute inset-0" style={{ background: 'rgba(56, 46, 30, 0.8)' }} />
        {isDragOver && (
          <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none" style={{ background: 'rgba(56, 46, 30, 0.9)' }}>
            <div className="rounded-2xl border-2 border-dashed p-12 text-center" style={{ borderColor: 'hsl(var(--primary))', color: 'hsl(var(--primary))' }}>
              <Upload className="w-16 h-16 mx-auto mb-4" />
              <p className="text-xl font-bold">أفلت الملف هنا</p>
            </div>
          </div>
        )}
        <div className="relative z-10 text-center space-y-6 max-w-md px-6">
          <TreePine className="w-16 h-16 mx-auto" style={{ color: 'hsl(var(--primary))' }} />
          <h1 className="text-3xl font-bold" style={{ color: '#d9cebc' }}>شجرة آل بركي</h1>
          <p className="text-base" style={{ color: '#b9b8b4' }}>
            قم برفع ملف Excel يحتوي على بيانات شجرة العائلة للبدء
          </p>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFileUpload(file);
            }}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-base font-semibold transition-all hover:scale-105"
            style={{
              background: 'hsl(var(--primary))',
              color: 'hsl(var(--primary-foreground))',
            }}
          >
            <Upload className="w-5 h-5" />
            رفع ملف Excel
          </button>
          <p className="text-xs" style={{ color: '#8096a7' }}>
            أو اسحب الملف وأفلته هنا
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col overflow-hidden" dir="rtl"
      style={{
        backgroundImage: 'url(/images/desert-bg.jpg)',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundAttachment: 'fixed',
      }}
    >
      <div className="absolute inset-0 z-0" style={{ background: 'rgba(56, 46, 30, 0.75)' }} />

      <header className="relative z-10 h-12 flex items-center justify-between px-4 border-b shrink-0"
        style={{ background: 'rgba(97, 84, 58, 0.95)', borderColor: 'rgba(167, 174, 177, 0.2)' }}
      >
        <div className="flex items-center gap-3">
          <TreePine className="w-5 h-5" style={{ color: '#8096a7' }} />
          <h1 className="text-sm font-bold" style={{ color: '#d9cebc' }}>شجرة آل بركي</h1>
          
        </div>

        <div className="flex-1 flex justify-center">
          <button
            onClick={() => setSearchOpen(true)}
            className="flex items-center gap-2 h-8 px-4 rounded-lg text-sm transition-colors"
            style={{
              background: 'rgba(79, 67, 45, 0.8)',
              border: '1px solid rgba(167, 174, 177, 0.2)',
              color: '#b9b8b4',
            }}
          >
            <Search className="w-4 h-4" />
            <span>بحث...</span>
            <kbd className="text-xs px-1.5 py-0.5 rounded opacity-60" style={{ background: 'rgba(128, 150, 167, 0.2)' }}>Ctrl+K</kbd>
          </button>
        </div>

        <div className="flex items-center">
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-1.5 rounded-lg transition-colors"
            style={{ color: '#b9b8b4' }}
          >
            {sidebarOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Centered Search Overlay */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] animate-fade-in"
          style={{ animationDuration: '0.2s' }}
        >
          <div className="absolute inset-0 cursor-pointer" style={{ background: 'rgba(20, 16, 10, 0.7)', backdropFilter: 'blur(4px)' }} onClick={() => { setSearchOpen(false); setSearchQuery(''); }} />
          <div
            className="relative w-[540px] max-w-[90vw] rounded-xl shadow-2xl overflow-hidden animate-scale-in"
            style={{
              animationDuration: '0.2s',
              background: 'rgba(66, 55, 38, 0.98)',
              border: '1px solid rgba(167, 174, 177, 0.2)',
            }}
            dir="rtl"
          >
            {/* Search Input */}
            <div className="flex items-center gap-3 px-4 h-14 border-b" style={{ borderColor: 'rgba(167, 174, 177, 0.15)' }}>
              <Search className="w-5 h-5 shrink-0" style={{ color: '#8096a7' }} />
              <input
                ref={inputRef}
                type="text"
                placeholder="بحث بالاسم، الفخذ، سنة الميلاد..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') { setSearchOpen(false); setSearchQuery(''); return; }
                  if (e.key === 'ArrowDown') { e.preventDefault(); setSelectedIndex(i => Math.min(i + 1, flatResults.length - 1)); return; }
                  if (e.key === 'ArrowUp') { e.preventDefault(); setSelectedIndex(i => Math.max(i - 1, 0)); return; }
                  if (e.key === 'Enter' && flatResults[selectedIndex]) {
                    e.preventDefault();
                    const r = flatResults[selectedIndex];
                    addToHistory({ id: r.id, name: r.name, clan: r.clan, generation: r.generation });
                    setNavigateToId(r.id);
                    setSearchQuery('');
                    setSearchOpen(false);
                  }
                }}
                className="flex-1 bg-transparent text-base outline-none"
                style={{ color: '#d9cebc' }}
              />
              <button onClick={() => { setSearchOpen(false); setSearchQuery(''); }} className="p-1 rounded hover:opacity-70 transition-opacity">
                <X className="w-4 h-4" style={{ color: '#b9b8b4' }} />
              </button>
            </div>

            {/* Results */}
            {searchResults.length > 0 && (
              <div ref={listRef} className="max-h-[50vh] overflow-y-auto" style={{ scrollbarWidth: 'thin' }}>
                {(() => {
                  let globalIdx = -1;
                  const matchFieldColors: Record<string, string> = {
                    'اسم': 'rgba(128, 150, 167, 0.4)',
                    'فخذ': 'rgba(167, 140, 100, 0.4)',
                    'سنة': 'rgba(100, 167, 120, 0.4)',
                    'جيل': 'rgba(167, 100, 140, 0.4)',
                  };
                  return groupedResults.map((group) => (
                    <div key={group.clan}>
                      <div className="px-4 py-2 text-xs font-bold sticky top-0" style={{ color: '#8096a7', background: 'rgba(56, 46, 30, 0.95)' }}>
                        {group.clan}
                      </div>
                      {group.items.map((m) => {
                        globalIdx++;
                        const idx = globalIdx;
                        const isActive = idx === selectedIndex;
                        const lineage = m.fatherName
                          ? `ابن ${m.fatherName}${m.grandfatherName ? ` بن ${m.grandfatherName}` : ''}`
                          : '';
                        return (
                          <button
                            key={m.id + '-' + idx}
                            data-result-index={idx}
                            className="w-full text-right px-4 py-2.5 transition-colors cursor-pointer"
                            style={{
                              color: '#d9cebc',
                              background: isActive ? 'rgba(128, 150, 167, 0.2)' : 'transparent',
                            }}
                            onMouseEnter={() => setSelectedIndex(idx)}
                            onClick={() => {
                              addToHistory({ id: m.id, name: m.name, clan: m.clan, generation: m.generation });
                              setNavigateToId(m.id);
                              setSearchQuery('');
                              setSearchOpen(false);
                            }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-sm truncate">{m.name}</span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-[11px] px-1.5 py-0.5 rounded" style={{ background: matchFieldColors[m.matchField], color: '#d9cebc' }}>
                                  {m.matchField}
                                </span>
                                <span className="text-[11px] opacity-50">جيل {m.generation}</span>
                              </div>
                            </div>
                            {lineage && (
                              <p className="text-xs mt-0.5 opacity-50">{lineage}</p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ));
                })()}
              </div>
            )}

            {searchQuery.trim() && searchResults.length === 0 && (
              <div className="px-4 py-8 text-center text-sm" style={{ color: '#b9b8b4' }}>
                لا توجد نتائج
              </div>
            )}

            {!searchQuery.trim() && (
              <div className="px-2 py-2">
                {history.length > 0 ? (
                  <>
                    <div className="flex items-center justify-between px-2 py-1.5">
                      <span className="text-xs font-bold" style={{ color: '#8096a7' }}>عمليات البحث الأخيرة</span>
                      <button onClick={clearHistory} className="text-[11px] px-1.5 py-0.5 rounded hover:opacity-70 transition-opacity" style={{ color: '#b9b8b4' }}>مسح الكل</button>
                    </div>
                    {history.map((h) => (
                      <div
                        key={h.id}
                        className="flex items-center gap-2 px-2 py-2 rounded-lg cursor-pointer transition-colors group"
                        style={{ color: '#d9cebc' }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(128, 150, 167, 0.15)')}
                        onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                        onClick={() => {
                          addToHistory(h);
                          setNavigateToId(h.id);
                          setSearchQuery('');
                          setSearchOpen(false);
                        }}
                      >
                        <Clock className="w-3.5 h-3.5 shrink-0 opacity-40" />
                        <span className="text-sm truncate flex-1">{h.name}</span>
                        {h.clan && <span className="text-[11px] opacity-40 shrink-0">{h.clan}</span>}
                        <span className="text-[11px] opacity-40 shrink-0">جيل {h.generation}</span>
                        <button
                          onClick={(e) => { e.stopPropagation(); removeFromHistory(h.id); }}
                          className="p-0.5 rounded opacity-0 group-hover:opacity-60 hover:!opacity-100 transition-opacity"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </>
                ) : (
                  <div className="px-2 py-4 text-center text-sm" style={{ color: '#b9b8b4' }}>
                    اكتب للبحث بالاسم أو الفخذ أو سنة الميلاد
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <div
        className="flex-1 flex overflow-hidden relative z-10"
        onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
        onDragLeave={(e) => { if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) setIsDragOver(false); }}
        onDrop={handleDrop}
      >
        {isDragOver && (
          <div className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none"
            style={{ background: 'rgba(56, 46, 30, 0.85)', border: '3px dashed rgba(128, 150, 167, 0.6)', borderRadius: 12 }}>
            <div className="text-center space-y-2">
              <Upload className="w-12 h-12 mx-auto" style={{ color: '#8096a7' }} />
              <p className="text-lg font-bold" style={{ color: '#d9cebc' }}>أفلت ملف Excel هنا لتحديث الشجرة</p>
            </div>
          </div>
        )}
        <div className="flex-1 relative">
          {/* Active filter bar */}
          {(generationFilter.size > 0 || statusFilter.size > 0 || clanFilter.size > 0) && (
            <div
              className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-4 py-2 rounded-lg text-xs"
              dir="rtl"
              style={{
                background: 'rgba(56, 46, 30, 0.92)',
                backdropFilter: 'blur(8px)',
                border: '1px solid rgba(167, 174, 177, 0.25)',
              }}
            >
              <span style={{ color: '#8096a7' }}>🔍</span>
              <span style={{ color: '#d9cebc' }}>
                {generationFilter.size > 0 && `جيل ${[...generationFilter].sort().join('، ')}`}
                {clanFilter.size > 0 && `${generationFilter.size > 0 ? ' · ' : ''}${[...clanFilter].join('، ')}`}
                {statusFilter.size > 0 && `${(generationFilter.size > 0 || clanFilter.size > 0) ? ' · ' : ''}${[...statusFilter].map(s => s === 'alive' ? 'أحياء' : s === 'deceased' ? 'متوفين' : 'غير معروف').join('، ')}`}
              </span>
               <span className="font-bold px-1.5 py-0.5 rounded" style={{ 
                 background: filterMatchCount === 0 ? 'rgba(220, 80, 80, 0.2)' : 'rgba(107, 158, 138, 0.25)', 
                 color: filterMatchCount === 0 ? '#dc5050' : '#6b9e8a' 
               }}>
                 {filterMatchCount} نتيجة
               </span>
              <button
                onClick={() => { setGenerationFilter(new Set()); setStatusFilter(new Set()); setClanFilter(new Set()); }}
                className="px-2 py-0.5 rounded hover:bg-white/10 transition-colors"
                style={{ color: '#b9b8b4' }}
              >
                مسح
              </button>
            </div>
          )}
          <FamilyTree
            root={root}
            searchQuery={searchQuery}
            generationFilter={generationFilter}
            statusFilter={statusFilter}
            clanFilter={clanFilter}
            navigateToId={navigateToId}
            onNavigated={() => setNavigateToId(null)}
            onStats={handleStats}
            onFilterMatchCount={setFilterMatchCount}
          />
        </div>

        {sidebarOpen && (
          <SidebarPanel
            stats={stats}
            generationFilter={generationFilter}
            statusFilter={statusFilter}
            clanFilter={clanFilter}
            onGenerationFilterChange={setGenerationFilter}
            onStatusFilterChange={setStatusFilter}
            onClanFilterChange={setClanFilter}
            onClearAll={() => {
              setGenerationFilter(new Set());
              setStatusFilter(new Set());
              setClanFilter(new Set());
            }}
            ageChartVisible={ageChartVisible}
            onToggleAgeChart={() => setAgeChartVisible(v => !v)}
            onUpload={handleFileUpload}
            isFullscreen={isFullscreen}
            onToggleFullscreen={toggleFullscreen}
          />
        )}
      </div>

      {/* Draggable Age Chart Widget */}
      {ageChartVisible && (
        <div
          ref={widgetRef}
          dir="rtl"
          className="fixed z-30 select-none"
          style={{
            left: dragPos.x,
            top: dragPos.y,
            minWidth: 320,
            background: 'rgba(79, 67, 45, 0.8)',
            backdropFilter: 'blur(12px)',
            borderRadius: 12,
            border: '1px solid rgba(167, 174, 177, 0.25)',
            boxShadow: '0 8px 32px rgba(0,0,0,0.4)',
            padding: '6px 0',
            cursor: isDragging ? 'grabbing' : 'default',
          }}
        >
          {/* Drag handle */}
          <div
            className="flex items-center justify-center py-1 cursor-grab active:cursor-grabbing"
            onMouseDown={handleWidgetMouseDown}
            style={{ borderBottom: '1px solid rgba(167,174,177,0.15)' }}
          >
            <GripHorizontal className="w-4 h-4" style={{ color: '#8a8880' }} />
          </div>
          {/* Reset position button */}
          <button
            onClick={resetWidgetPos}
            className="absolute top-1 left-2 p-1 rounded hover:bg-white/10 transition-colors"
            title="إعادة الموضع"
            style={{ color: '#b9b8b4' }}
          >
            <RotateCcw className="w-3 h-3" />
          </button>
          <div className="px-3 py-2">
            <AgeChartContent stats={stats} clanFilter={clanFilter} />
          </div>
        </div>
      )}
    </div>
  );
}
