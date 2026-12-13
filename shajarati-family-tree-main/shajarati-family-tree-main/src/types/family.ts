export interface FamilyMember {
  id: string;
  name: string;
  parentId: string | null;
  fullName: string;
  birthYear: string;
  deathYear: string;
  age: string;
  status: 'alive' | 'deceased' | 'unknown';
  generation: number;
  clan: string;
  showBirthYear: boolean;
  children?: FamilyMember[];
  _children?: FamilyMember[]; // collapsed children
}

export interface TreeState {
  zoomLevel: number;
  searchQuery: string;
  selectedNode: FamilyMember | null;
  generationFilter: Set<number>;
  statusFilter: Set<string>;
  ageRange: { min: number; max: number };
}
