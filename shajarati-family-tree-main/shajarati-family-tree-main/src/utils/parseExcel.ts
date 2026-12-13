import * as XLSX from 'xlsx';
import type { FamilyMember } from '@/types/family';

export function parseExcelFromBuffer(arrayBuffer: ArrayBuffer): FamilyMember[] {
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
  return mapRows(rows);
}

export async function parseExcelFile(url: string): Promise<FamilyMember[]> {
  const response = await fetch(url);
  const arrayBuffer = await response.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
  return mapRows(rows);
}

function mapRows(rows: Record<string, unknown>[]): FamilyMember[] {
  console.log('Excel columns:', Object.keys(rows[0] || {}));
  return rows.map((row) => {
    const id = String(row['الرقم'] ?? '').trim();
    const parentRaw = row['الاب'];
    const parentId = parentRaw != null && parentRaw !== '' ? String(parentRaw).trim() : null;
    const statusRaw = String(row['الحالة'] ?? '').trim();
    const nameRaw = String(row['الاسم'] ?? '').trim();
    if (nameRaw.includes('يزن')) console.log('DEBUG يزن:', JSON.stringify(row));

    let status: FamilyMember['status'] = 'unknown';
    if (statusRaw.includes('حي')) status = 'alive';
    else if (statusRaw.includes('متوفي') || statusRaw.includes('متوف')) status = 'deceased';

    return {
      id,
      name: String(row['الاسم'] ?? '').trim(),
      parentId,
      fullName: String(row['الاسم الكامل'] ?? '').trim(),
      birthYear: String(row['سنة الميلاد'] ?? '').trim(),
      deathYear: String(row['سنة الوفاه'] ?? row['سنة الوفاة'] ?? '').trim(),
      age: String(row['العمر'] ?? '').trim(),
      status,
      generation: Number(row['الجيل'] ?? 0),
      clan: String(row['الخامس'] ?? '').trim(),
      showBirthYear: (() => {
        const raw = row['رغبة الظهور'];
        if (raw == null || raw === '') return true;
        const val = String(raw).trim().toLowerCase();
        return val === 'نعم' || val === 'yes' || val === '1';
      })(),
    };
  });
}

export function buildTree(members: FamilyMember[]): FamilyMember | null {
  const map = new Map<string, FamilyMember>();
  members.forEach((m) => {
    map.set(m.id, { ...m, children: [] });
  });

  let root: FamilyMember | null = null;

  map.forEach((member) => {
    if (member.parentId && map.has(member.parentId)) {
      const parent = map.get(member.parentId)!;
      parent.children = parent.children || [];
      parent.children.push(member);
    } else if (!member.parentId || member.id === '1') {
      root = member;
    }
  });

  return root;
}
