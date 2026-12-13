import { Focus, ArrowUp } from 'lucide-react';
import type { FamilyMember } from '@/types/family';

interface Props {
  node: FamilyMember;
  position: { x: number; y: number };
  onClose: () => void;
  onFocus?: (id: string) => void;
  onNavigateToParent?: (id: string) => void;
}

const statusLabels: Record<string, string> = {
  alive: 'حي يرزق',
  deceased: 'متوفي',
  unknown: 'غير معروف',
};

const statusColors: Record<string, string> = {
  alive: '#6b9e8a',
  deceased: '#9b4d4d',
  unknown: '#a7aeb1',
};

function collectDescendants(node: FamilyMember): FamilyMember[] {
  const result: FamilyMember[] = [];
  const walk = (n: FamilyMember) => {
    (n.children || n._children || []).forEach(child => {
      result.push(child);
      walk(child);
    });
  };
  walk(node);
  return result;
}

export default function NodeDetail({ node, position, onClose, onFocus, onNavigateToParent }: Props) {
  const top = Math.min(position.y, window.innerHeight - 400);
  const left = Math.min(position.x, window.innerWidth - 320);
  const descendants = collectDescendants(node);

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div
        className="fixed z-50 w-72 rounded-xl p-4 shadow-2xl"
        style={{
          top,
          left,
          background: 'rgba(105, 105, 93, 0.75)',
          backdropFilter: 'blur(10px)',
          border: '1px solid rgba(167, 174, 177, 0.2)',
          maxHeight: '80vh',
          overflowY: 'auto',
        }}
        dir="rtl"
      >
        <button
          onClick={onClose}
          className="absolute top-2 left-2 text-lg leading-none"
          style={{ color: '#b9b8b4' }}
        >
          ✕
        </button>
        <h3 className="text-lg font-bold mb-3" style={{ color: '#d9cebc' }}>{node.fullName || node.name}</h3>
        <div className="space-y-2 text-sm">
          <Row label="الجيل" value={String(node.generation)} />
          <Row label="الحالة" value={statusLabels[node.status] || node.status} />
          {node.showBirthYear && node.birthYear && node.birthYear !== 'undefined' && <Row label="سنة الميلاد" value={node.birthYear} />}
          {node.deathYear && node.deathYear !== 'undefined' && <Row label="سنة الوفاة" value={node.deathYear} />}
          {node.age && node.age !== 'undefined' && node.age !== 'NaN' && <Row label="العمر" value={node.age} />}
          <Row label="الرقم" value={node.id} />
        </div>

        {/* Action buttons */}
        <div className="mt-3 flex gap-2">
          {onFocus && (
            <button
              onClick={() => { onFocus(node.id); onClose(); }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors"
              style={{
                background: 'rgba(128, 150, 167, 0.3)',
                color: '#d9cebc',
                border: '1px solid rgba(128, 150, 167, 0.3)',
              }}
            >
              <Focus className="w-3.5 h-3.5" />
              تركيز على الفرع
            </button>
          )}
          {onNavigateToParent && node.parentId && (
            <button
              onClick={() => { onNavigateToParent(node.parentId!); onClose(); }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors"
              style={{
                background: 'rgba(107, 158, 138, 0.3)',
                color: '#d9cebc',
                border: '1px solid rgba(107, 158, 138, 0.3)',
              }}
            >
              <ArrowUp className="w-3.5 h-3.5" />
              الأب
            </button>
          )}
        </div>

        {/* Descendants */}
        {descendants.length > 0 && (
          <div className="mt-4">
            <div className="text-sm font-bold mb-2" style={{ color: '#d9cebc', borderBottom: '1px solid rgba(167, 174, 177, 0.2)', paddingBottom: 4 }}>
              الأبناء والأحفاد ({descendants.length})
            </div>
            <div className="space-y-1 max-h-48 overflow-y-auto">
              {descendants.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between py-1 text-xs"
                  style={{ borderBottom: '1px solid rgba(167, 174, 177, 0.1)' }}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ background: statusColors[d.status] || '#a7aeb1' }}
                    />
                    <span style={{ color: '#d9cebc' }}>{d.name}</span>
                  </div>
                  <span style={{ color: '#b9b8b4' }}>جيل {d.generation}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between items-center py-1" style={{ borderBottom: '1px solid rgba(167, 174, 177, 0.15)' }}>
      <span style={{ color: '#b9b8b4' }}>{label}</span>
      <span className="font-medium" style={{ color: '#d9cebc' }}>{value}</span>
    </div>
  );
}
