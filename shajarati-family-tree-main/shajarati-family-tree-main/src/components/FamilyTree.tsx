import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as d3 from 'd3';
import type { FamilyMember } from '@/types/family';

import { Focus, ArrowUp, FoldVertical, Copy, GitBranchPlus } from 'lucide-react';

const GENERATION_COLORS = [
  '#8096a7', '#6b9e8a', '#c4a35a', '#b07842', '#8b6b4a',
  '#a7aeb1', '#7a9bb5', '#c9b896', '#9b7653', '#6e8b7a',
];

const AGE_CATEGORIES = [
  { label: 'شيوخ', min: 60, max: Infinity, color: '#8096a7' },
  { label: 'كبار', min: 40, max: 59, color: '#6b9e8a' },
  { label: 'شباب', min: 20, max: 39, color: '#c4a35a' },
  { label: 'فتيان', min: 13, max: 19, color: '#b07842' },
  { label: 'صغار', min: 0, max: 12, color: '#8b6b4a' },
  { label: 'غير محدد', min: -1, max: -1, color: '#a7aeb1' },
];

function getGenColor(gen: number) {
  return GENERATION_COLORS[gen % GENERATION_COLORS.length];
}

interface Props {
  root: FamilyMember;
  searchQuery: string;
  generationFilter: Set<number>;
  statusFilter: Set<string>;
  clanFilter: Set<string>;
  navigateToId?: string | null;
  onNavigated?: () => void;
  onFilterMatchCount?: (count: number) => void;
  onStats: (stats: {
    total: number; alive: number; deceased: number; unknown: number;
    byGen: number[]; aliveByGen: number[];
    ageCats: { label: string; count: number; color: string }[];
    averageAge: number;
    ageCatsByClan: Record<string, { label: string; count: number; color: string }[]>;
  }) => void;
}

const BOX_W = 130;
const BOX_H = 64;
const LEAF_V_GAP = 10;
const LEVEL_GAP = 80;
const SIBLING_GAP = 20;

interface LayoutNode {
  data: FamilyMember;
  x: number;
  y: number;
  children: LayoutNode[];
}

// isNodeDimmed removed — replaced by matchesFilter + pruneToFilter

function layoutTree(
  node: FamilyMember, x: number, y: number, collapsedIds: Set<string>
): { layout: LayoutNode; width: number } {
  const kids = collapsedIds.has(node.id) ? [] : (node.children || []);

  if (kids.length === 0) {
    return {
      layout: { data: node, x, y, children: [] },
      width: BOX_W,
    };
  }

  const leaves: FamilyMember[] = [];
  const branches: FamilyMember[] = [];
  kids.forEach(k => {
    const hasKids = (k.children && k.children.length > 0) && !collapsedIds.has(k.id);
    if (hasKids) branches.push(k);
    else leaves.push(k);
  });

  const childBaseY = y + BOX_H + LEVEL_GAP;
  const childLayouts: LayoutNode[] = [];
  const colWidths: number[] = [];

  const branchResults: { layout: LayoutNode; width: number }[] = [];
  branches.forEach(child => {
    const result = layoutTree(child, 0, childBaseY, collapsedIds);
    branchResults.push(result);
    colWidths.push(result.width);
  });

  if (leaves.length > 0) {
    colWidths.push(BOX_W);
  }

  const totalW = colWidths.reduce((s, w) => s + w, 0) + Math.max(0, colWidths.length - 1) * SIBLING_GAP;

  let curX = x - totalW / 2;

  branchResults.forEach(result => {
    const dx = curX + result.width / 2 - result.layout.x;
    shiftLayout(result.layout, dx);
    childLayouts.push(result.layout);
    curX += result.width + SIBLING_GAP;
  });

  if (leaves.length > 0) {
    const leafCenterX = curX + BOX_W / 2;
    leaves.forEach((leaf, i) => {
      childLayouts.push({
        data: leaf,
        x: leafCenterX,
        y: childBaseY + i * (BOX_H + LEAF_V_GAP),
        children: [],
      });
    });
  }

  return {
    layout: { data: node, x, y, children: childLayouts },
    width: Math.max(BOX_W, totalW),
  };
}

function shiftLayout(node: LayoutNode, dx: number) {
  node.x += dx;
  node.children.forEach(c => shiftLayout(c, dx));
}

function flattenLayout(node: LayoutNode): LayoutNode[] {
  return [node, ...node.children.flatMap(flattenLayout)];
}

function pruneToFocus(node: FamilyMember, targetId: string): FamilyMember | null {
  if (node.id === targetId) return { ...node };
  const kids = node.children || [];
  for (const child of kids) {
    const result = pruneToFocus(child, targetId);
    if (result) return { ...node, children: [result] };
  }
  return null;
}

/** Check if a node matches the active filters */
function matchesFilter(
  node: FamilyMember,
  genFilter: Set<number>,
  statusFilter: Set<string>,
  clanFilter: Set<string>,
): boolean {
  const genOk = genFilter.size === 0 || genFilter.has(node.generation);
  const statusOk = statusFilter.size === 0 || statusFilter.has(node.status);
  const clanOk = clanFilter.size === 0 || clanFilter.has(node.clan);
  return genOk && statusOk && clanOk;
}

/** Prune tree to only matching nodes + their ancestors to maintain hierarchy.
 *  Returns { tree, matchCount, ancestorIds } where ancestorIds are non-matching path nodes.
 *  expandedDescIds: nodes whose full subtree should be shown regardless of filter */
function pruneToFilter(
  node: FamilyMember,
  genFilter: Set<number>,
  statusFilter: Set<string>,
  clanFilter: Set<string>,
  expandedDescIds: Set<string> = new Set(),
): { tree: FamilyMember | null; matchCount: number; ancestorIds: Set<string> } {
  // If this node has been expanded to show descendants, include its full subtree
  if (expandedDescIds.has(node.id)) {
    const countAll = (n: FamilyMember): number => 1 + (n.children || []).reduce((s, c) => s + countAll(c), 0);
    return { tree: node, matchCount: countAll(node), ancestorIds: new Set<string>() };
  }

  const isMatch = matchesFilter(node, genFilter, statusFilter, clanFilter);
  const kids = node.children || [];
  const prunedKids: FamilyMember[] = [];
  let totalMatch = isMatch ? 1 : 0;
  const ancestorIds = new Set<string>();

  for (const child of kids) {
    const result = pruneToFilter(child, genFilter, statusFilter, clanFilter, expandedDescIds);
    if (result.tree) {
      prunedKids.push(result.tree);
      totalMatch += result.matchCount;
      result.ancestorIds.forEach(id => ancestorIds.add(id));
    }
  }

  if (isMatch || prunedKids.length > 0) {
    if (!isMatch) ancestorIds.add(node.id); // this node is just a path ancestor
    return {
      tree: { ...node, children: prunedKids.length > 0 ? prunedKids : undefined },
      matchCount: totalMatch,
      ancestorIds,
    };
  }

  return { tree: null, matchCount: 0, ancestorIds };
}

function findAncestorIds(node: FamilyMember, targetId: string, path: string[] = []): string[] | null {
  if (node.id === targetId) return path;
  const kids = node.children || [];
  for (const child of kids) {
    const result = findAncestorIds(child, targetId, [...path, node.id]);
    if (result) return result;
  }
  return null;
}

/** Build ancestor chain from root to target (inclusive) */
function buildAncestorChain(root: FamilyMember, targetId: string): FamilyMember[] {
  const chain: FamilyMember[] = [];
  const walk = (node: FamilyMember): boolean => {
    chain.push(node);
    if (node.id === targetId) return true;
    for (const child of (node.children || [])) {
      if (walk(child)) return true;
    }
    chain.pop();
    return false;
  };
  walk(root);
  return chain;
}

function countDescendants(node: FamilyMember): number {
  const kids = node.children || node._children || [];
  return kids.reduce((sum, c) => sum + 1 + countDescendants(c), 0);
}

const CURRENT_HIJRI_YEAR = 1447;

function computeAge(member: FamilyMember): number | null {
  if (member.status !== 'alive') return null;
  const by = parseInt(member.birthYear);
  if (isNaN(by) || by <= 0) return null;
  return CURRENT_HIJRI_YEAR - by;
}

const statusLabels: Record<string, string> = {
  alive: 'حي',
  deceased: 'متوفي',
  unknown: '؟',
};

export default function FamilyTree({ root, searchQuery, generationFilter, statusFilter, clanFilter, navigateToId, onNavigated, onFilterMatchCount, onStats }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);
   const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown>>();
   const prevFilterCountRef = useRef(0);
  const [contextMenu, setContextMenu] = useState<{ node: FamilyMember; x: number; y: number } | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [expandedDescIds, setExpandedDescIds] = useState<Set<string>>(new Set());
  const [transform, setTransform] = useState<d3.ZoomTransform>(d3.zoomIdentity);
  const [treeBounds, setTreeBounds] = useState({ width: 0, height: 0, minX: 0, minY: 0 });
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  
  
  const [keyboardNodeId, setKeyboardNodeId] = useState<string | null>(null);
  const allNodesRef = useRef<LayoutNode[]>([]);
  const filtersRef = useRef({ gen: new Set<number>(), status: new Set<string>(), clan: new Set<string>() });
  const tooltipRef = useRef<SVGGElement | null>(null);
  const tooltipTimerRef = useRef<ReturnType<typeof setTimeout>>();

  // Breadcrumb chain for focus mode
  const breadcrumb = focusedNodeId ? buildAncestorChain(root, focusedNodeId) : [];

  // Clear expanded descendants when filters change
  useEffect(() => {
    setExpandedDescIds(new Set());
  }, [generationFilter, statusFilter, clanFilter]);


  // Auto-expand and highlight when navigating to a node
  useEffect(() => {
    if (!navigateToId) return;
    setFocusedNodeId(null);
    const ancestors = findAncestorIds(root, navigateToId) || [];
    setCollapsedIds(prev => {
      const next = new Set(prev);
      ancestors.forEach(id => next.delete(id));
      next.delete(navigateToId);
      return next;
    });
    setHighlightId(navigateToId);
    const timer = setTimeout(() => setHighlightId(null), 3000);
    return () => clearTimeout(timer);
  }, [navigateToId, root]);

  // Compute stats (filtered by active filters)
  useEffect(() => {
    const ageCatsByClan: Record<string, number[]> = {};
    const stats = {
      total: 0, alive: 0, deceased: 0, unknown: 0,
      byGen: new Array(10).fill(0), aliveByGen: new Array(10).fill(0),
      ageCats: AGE_CATEGORIES.map(c => ({ label: c.label, count: 0, color: c.color })),
      averageAge: 0,
      ageCatsByClan: {} as Record<string, { label: string; count: number; color: string }[]>,
    };
    let ageSum = 0, ageCount = 0;
    const walk = (n: FamilyMember) => {
      const matches = matchesFilter(n, generationFilter, statusFilter, clanFilter);
      if (matches) {
        stats.total++;
        if (n.status === 'alive') {
          stats.alive++;
          if (n.generation >= 0 && n.generation < 10) stats.aliveByGen[n.generation]++;
          const ageNum = computeAge(n) ?? parseInt(n.age);
          if (!isNaN(ageNum) && ageNum >= 0) {
            ageSum += ageNum;
            ageCount++;
          }
          // Determine age category index
          let catIdx = 5; // default: غير محدد
          if (isNaN(ageNum) || ageNum < 0) {
            catIdx = 5;
          } else {
            for (let i = 0; i < 5; i++) {
              if (ageNum >= AGE_CATEGORIES[i].min && ageNum <= AGE_CATEGORIES[i].max) {
                catIdx = i;
                break;
              }
            }
          }
          stats.ageCats[catIdx].count++;
          // Track by clan
          const clan = n.clan || 'غير محدد';
          if (!ageCatsByClan[clan]) ageCatsByClan[clan] = new Array(6).fill(0);
          ageCatsByClan[clan][catIdx]++;
        } else if (n.status === 'deceased') {
          stats.deceased++;
        } else stats.unknown++;
        if (n.generation >= 0 && n.generation < 10) stats.byGen[n.generation]++;
      }
      (n.children || []).forEach(walk);
    };
    // If focused on a specific node, compute stats for that subtree only
    const statsRoot = focusedNodeId ? (pruneToFocus(root, focusedNodeId) || root) : root;
    walk(statsRoot);
    stats.averageAge = ageCount > 0 ? Math.round(ageSum / ageCount) : 0;
    // Convert ageCatsByClan to final format
    for (const clan of Object.keys(ageCatsByClan)) {
      stats.ageCatsByClan[clan] = AGE_CATEGORIES.map((c, i) => ({
        label: c.label, count: ageCatsByClan[clan][i], color: c.color,
      }));
    }
    onStats(stats);
  }, [root, onStats, generationFilter, statusFilter, clanFilter, focusedNodeId]);

  // Keyboard navigation
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Don't interfere with input fields
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const nodes = allNodesRef.current;
      if (nodes.length === 0) return;

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.key)) {
        e.preventDefault();
      } else {
        return;
      }

      const currentNode = keyboardNodeId
        ? nodes.find(n => n.data.id === keyboardNodeId)
        : null;

      if (!currentNode) {
        // Start from root
        setKeyboardNodeId(nodes[0]?.data.id || null);
        return;
      }

      if (e.key === 'Enter') {
        // Focus on branch
        handleFocus(currentNode.data.id);
        return;
      }

      // Find parent, children, siblings
      if (e.key === 'ArrowUp') {
        // Go to parent
        if (currentNode.data.parentId) {
          const parent = nodes.find(n => n.data.id === currentNode.data.parentId);
          if (parent) {
            setKeyboardNodeId(parent.data.id);
            panToNode(parent);
          }
        }
      } else if (e.key === 'ArrowDown') {
        // Go to first child
        if (currentNode.children.length > 0) {
          setKeyboardNodeId(currentNode.children[0].data.id);
          panToNode(currentNode.children[0]);
        }
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        // Go to sibling (RTL: right = previous, left = next)
        const parentNode = nodes.find(n =>
          n.children.some(c => c.data.id === currentNode.data.id)
        );
        if (parentNode) {
          const siblings = parentNode.children;
          const idx = siblings.findIndex(c => c.data.id === currentNode.data.id);
          const dir = e.key === 'ArrowRight' ? -1 : 1; // RTL
          const nextIdx = idx + dir;
          if (nextIdx >= 0 && nextIdx < siblings.length) {
            setKeyboardNodeId(siblings[nextIdx].data.id);
            panToNode(siblings[nextIdx]);
          }
        }
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [keyboardNodeId, transform]);

  const panToNode = useCallback((node: LayoutNode) => {
    if (!svgRef.current || !zoomRef.current) return;
    const w = svgRef.current.clientWidth;
    const h = svgRef.current.clientHeight;
    const k = transform.k;
    const t = d3.zoomIdentity.translate(w / 2 - node.x * k, h / 2 - node.y * k).scale(k);
    d3.select(svgRef.current).transition().duration(300).call(zoomRef.current.transform, t);
  }, [transform]);

  useEffect(() => {
    if (!svgRef.current || !gRef.current) return;

    const svg = d3.select(svgRef.current);
    const g = d3.select(gRef.current);

    const hasFilter = generationFilter.size > 0 || statusFilter.size > 0 || clanFilter.size > 0;

    // Determine tree root: focus > filter > full
    let treeRoot: FamilyMember;
    let filterAncestorIds = new Set<string>();
    if (focusedNodeId) {
      const focused = pruneToFocus(root, focusedNodeId) || root;
      if (hasFilter) {
        const pruned = pruneToFilter(focused, generationFilter, statusFilter, clanFilter, expandedDescIds);
        treeRoot = pruned.tree;
        filterAncestorIds = pruned.ancestorIds;
        onFilterMatchCount?.(pruned.matchCount);
      } else {
        treeRoot = focused;
        onFilterMatchCount?.(0);
      }
    } else if (hasFilter) {
      const pruned = pruneToFilter(root, generationFilter, statusFilter, clanFilter, expandedDescIds);
      treeRoot = pruned.tree;
      filterAncestorIds = pruned.ancestorIds;
      onFilterMatchCount?.(pruned.matchCount);
    } else {
      treeRoot = root;
      onFilterMatchCount?.(0);
    }

    // No results: clear SVG and show empty state
    if (!treeRoot) {
      g.selectAll('*').remove();
      const svgEl = svgRef.current;
      if (svgEl) {
        const svgSel = d3.select(svgEl);
        svgSel.selectAll('.no-results-msg').remove();
        const rect = svgEl.getBoundingClientRect();
        svgSel.append('text')
          .attr('class', 'no-results-msg')
          .attr('x', rect.width / 2)
          .attr('y', rect.height / 2)
          .attr('text-anchor', 'middle')
          .attr('fill', '#b8976a')
          .attr('font-size', '24px')
          .attr('font-family', 'Amiri, serif')
          .text('لا توجد نتائج مطابقة');
      }
      allNodesRef.current = [];
      setTreeBounds({ width: 0, height: 0, minX: 0, minY: 0 });
      return;
    }

    // Clear any lingering no-results message
    if (svgRef.current) {
      d3.select(svgRef.current).selectAll('.no-results-msg').remove();
    }

    const { layout } = layoutTree(treeRoot, 0, 0, collapsedIds);
    const allNodes = flattenLayout(layout);

    const xs = allNodes.map(n => n.x);
    const ys = allNodes.map(n => n.y);
    const minX = Math.min(...xs) - BOX_W;
    const maxX = Math.max(...xs) + BOX_W;
    const minY = Math.min(...ys) - BOX_H;
    const maxY = Math.max(...ys) + BOX_H;
    setTreeBounds({ width: maxX - minX, height: maxY - minY, minX, minY });

    allNodesRef.current = allNodes;
    filtersRef.current = { gen: generationFilter, status: statusFilter, clan: clanFilter };

    g.selectAll('*').remove();

    const defs = g.append('defs');
    const filter = defs.append('filter').attr('id', 'node-shadow').attr('x', '-20%').attr('y', '-20%').attr('width', '140%').attr('height', '140%');
    filter.append('feDropShadow').attr('dx', 0).attr('dy', 3).attr('stdDeviation', 4).attr('flood-color', 'rgba(0,0,0,0.4)');

    if (generationFilter.size > 0) {
      const bandsG = g.append('g').attr('class', 'gen-bands');
      const allXs = allNodes.map(n => n.x);
      const bandMinX = Math.min(...allXs) - 200;
      const bandMaxX = Math.max(...allXs) + 200;
      const bandWidth = bandMaxX - bandMinX;

      const genYMap = new Map<number, { minY: number; maxY: number }>();
      allNodes.forEach(n => {
        const gen = n.data.generation;
        if (!generationFilter.has(gen)) return;
        const curr = genYMap.get(gen);
        if (!curr) genYMap.set(gen, { minY: n.y, maxY: n.y });
        else { curr.minY = Math.min(curr.minY, n.y); curr.maxY = Math.max(curr.maxY, n.y); }
      });

      genYMap.forEach((range, gen) => {
        bandsG.append('rect')
          .attr('x', bandMinX)
          .attr('y', range.minY - BOX_H / 2 - 10)
          .attr('width', bandWidth)
          .attr('height', range.maxY - range.minY + BOX_H + 20)
          .attr('rx', 8)
          .attr('fill', getGenColor(gen))
          .attr('class', 'gen-highlight-band');
      });
    }

    // Draw connectors
    const linksG = g.append('g').attr('class', 'links');

    function drawConnectors(node: LayoutNode) {
      if (node.children.length === 0) return;

      const parentBottomY = node.y + BOX_H / 2;
      const minChildTopY = Math.min(...node.children.map(c => c.y - BOX_H / 2));
      const spineY = parentBottomY + (minChildTopY - parentBottomY) / 2;

      const isAncestor = hasFilter && filterAncestorIds.has(node.data.id);
      const linkOpacity = isAncestor ? 0.35 : 0.6;

      linksG.append('path')
        .attr('class', 'tree-link')
        .attr('d', `M${node.x},${parentBottomY} V${spineY}`)
        .attr('opacity', linkOpacity);
      linksG.append('circle').attr('class', 'junction-dot').attr('cx', node.x).attr('cy', spineY).attr('r', 3).attr('opacity', linkOpacity);

      const byX = new Map<number, LayoutNode[]>();
      node.children.forEach(c => {
        if (!byX.has(c.x)) byX.set(c.x, []);
        byX.get(c.x)!.push(c);
      });

      const xPositions = [...byX.keys()].sort((a, b) => a - b);

      if (xPositions.length > 1) {
        linksG.append('path')
          .attr('class', 'tree-link')
          .attr('d', `M${xPositions[0]},${spineY} H${xPositions[xPositions.length - 1]}`)
          .attr('opacity', linkOpacity);
      }

      byX.forEach((children, cx) => {
        children.sort((a, b) => a.y - b.y);
        const lastChildTopY = children[children.length - 1].y - BOX_H / 2;

        linksG.append('path')
          .attr('class', 'tree-link')
          .attr('d', `M${cx},${spineY} V${lastChildTopY}`)
          .attr('opacity', linkOpacity);

        linksG.append('circle').attr('class', 'junction-dot').attr('cx', cx).attr('cy', spineY).attr('r', 3).attr('opacity', linkOpacity);
        children.forEach(c => {
          linksG.append('circle').attr('class', 'junction-dot').attr('cx', cx).attr('cy', c.y - BOX_H / 2).attr('r', 3).attr('opacity', linkOpacity);
        });
      });

      node.children.forEach(drawConnectors);
    }
    drawConnectors(layout);

    // Draw nodes
    const nodesG = g.append('g').attr('class', 'nodes');
    const nodeGroup = nodesG.selectAll('g')
      .data(allNodes)
      .join('g')
      .attr('transform', d => `translate(${d.x},${d.y})`)
      .attr('opacity', d => {
        if (!hasFilter) return 1;
        return filterAncestorIds.has(d.data.id) ? 0.5 : 1;
      });

    nodeGroup.append('rect')
      .attr('x', -BOX_W / 2).attr('y', -BOX_H / 2)
      .attr('width', BOX_W).attr('height', BOX_H)
      .attr('rx', 10).attr('ry', 10)
      .attr('fill', d => getGenColor(d.data.generation))
      .attr('stroke', d => {
        if (d.data.id === keyboardNodeId) return '#d9cebc';
        return d.data.status === 'unknown' ? '#a7aeb1' : '#382e1e';
      })
      .attr('stroke-width', d => d.data.id === keyboardNodeId ? 3 : 2)
      .attr('stroke-dasharray', d => d.data.status === 'unknown' ? '5 3' : 'none')
      .attr('opacity', 1)
      .style('cursor', 'pointer')
      .style('filter', 'url(#node-shadow)')
      .each(function (d) {
        if (d.data.id === highlightId) {
          d3.select(this)
            .classed('node-glow-pulse', true)
            .attr('stroke', '#8096a7').attr('stroke-width', 3);
        } else if (searchQuery && d.data.name.includes(searchQuery)) {
          d3.select(this).style('filter', 'drop-shadow(0 0 12px #8096a7) url(#node-shadow)');
        }
      });

    nodeGroup.append('text')
      .attr('text-anchor', 'middle').attr('y', -12)
      .attr('font-size', '18px').attr('fill', '#382e1e')
      .attr('font-family', 'Cairo, sans-serif').attr('font-weight', '700')
      .text(d => d.data.name);

    nodeGroup.append('text')
      .attr('text-anchor', 'middle').attr('y', 5)
      .attr('font-size', '13px').attr('fill', '#4f432d')
      .attr('font-family', 'Cairo, sans-serif')
      .text(d => `جيل ${d.data.generation}`);

    nodeGroup.append('text')
      .attr('text-anchor', 'middle').attr('y', 20)
      .attr('font-size', '12px').attr('fill', '#61543a')
      .attr('font-family', 'Cairo, sans-serif')
      .text(d => {
        if (!d.data.showBirthYear) return '';
        const by = d.data.birthYear;
        if (!by) return '';
        const trimmed = by.trim();
        if (!trimmed || trimmed === '?' || trimmed === 'undefined') return '';
        const num = parseInt(trimmed);
        if (isNaN(num)) return '';
        const age = computeAge(d.data);
        return age != null ? `هـ ${num} (${age} سنة)` : `هـ ${num}`;
      });

    nodeGroup.append('circle')
      .attr('cx', BOX_W / 2 - 12).attr('cy', -BOX_H / 2 + 12).attr('r', 6)
      .attr('fill', d => d.data.status === 'alive' ? '#6b9e8a' : d.data.status === 'deceased' ? '#9b4d4d' : '#a7aeb1')
      .attr('stroke', '#382e1e').attr('stroke-width', 1.5);

    // Collapsed badge
    nodeGroup.each(function (d) {
      if (collapsedIds.has(d.data.id)) {
        const count = countDescendants(d.data);
        d3.select(this).append('circle')
          .attr('cx', -BOX_W / 2 + 2).attr('cy', BOX_H / 2 - 2).attr('r', 11)
          .attr('fill', '#b07842').attr('stroke', '#382e1e').attr('stroke-width', 1);
        d3.select(this).append('text')
          .attr('x', -BOX_W / 2 + 2).attr('y', BOX_H / 2 + 2).attr('text-anchor', 'middle')
          .attr('font-size', '9px').attr('fill', '#fff').attr('font-weight', '700')
          .text(`+${count}`);
      }
    });

    // Per-node collapse/expand toggle button
    nodeGroup.each(function (d) {
      const hasChildren = (d.data.children && d.data.children.length > 0) || (d.data._children && d.data._children.length > 0);
      if (!hasChildren) return;
      const isCollapsed = collapsedIds.has(d.data.id);
      const btnG = d3.select(this).append('g')
        .attr('transform', `translate(0, ${BOX_H / 2})`)
        .style('cursor', 'pointer');

      btnG.append('circle')
        .attr('r', 10)
        .attr('fill', 'rgba(56, 46, 30, 0.85)')
        .attr('stroke', '#8096a7')
        .attr('stroke-width', 1.5);

      btnG.append('text')
        .attr('text-anchor', 'middle')
        .attr('y', 4)
        .attr('font-size', '14px')
        .attr('fill', '#d9cebc')
        .attr('font-weight', '700')
        .text(isCollapsed ? '+' : '−');

      btnG.on('click', (event) => {
        event.stopPropagation();
        setCollapsedIds(prev => {
          const next = new Set(prev);
          if (next.has(d.data.id)) next.delete(d.data.id);
          else next.add(d.data.id);
          return next;
        });
      });
    });

    // Single-click → focus on branch
    nodeGroup.on('click', (event, d) => {
      event.stopPropagation();
      setContextMenu(null);
      setKeyboardNodeId(d.data.id);
      handleFocus(d.data.id);
    });

    // Right-click → context menu
    nodeGroup.on('contextmenu', (event, d) => {
      event.preventDefault();
      event.stopPropagation();
      setContextMenu({ node: d.data, x: event.clientX, y: event.clientY });
    });


    if (navigateToId) {
      const match = allNodes.find(n => n.data.id === navigateToId);
      if (match && zoomRef.current) {
        const svgEl = svgRef.current!;
        const w = svgEl.clientWidth;
        const h = svgEl.clientHeight;
        const t = d3.zoomIdentity.translate(w / 2 - match.x, h / 2 - match.y).scale(1);
        svg.transition().duration(750).call(zoomRef.current.transform, t);
      }
      onNavigated?.();
    } else if (searchQuery) {
      const match = allNodes.find(n => n.data.name.includes(searchQuery));
      if (match && zoomRef.current) {
        const svgEl = svgRef.current!;
        const w = svgEl.clientWidth;
        const h = svgEl.clientHeight;
        const t = d3.zoomIdentity.translate(w / 2 - match.x, h / 2 - match.y).scale(1);
        svg.transition().duration(750).call(zoomRef.current.transform, t);
      }
    }

    // Auto-center on filtered/pruned nodes (all displayed nodes are relevant now)
    const currentFilterCount = generationFilter.size + statusFilter.size + clanFilter.size;
    const filtersAdded = currentFilterCount > prevFilterCountRef.current;
    prevFilterCountRef.current = currentFilterCount;
    if (hasFilter && filtersAdded && zoomRef.current && svgRef.current) {
      const visibleNodes = allNodes.filter(n => !filterAncestorIds.has(n.data.id));
      if (visibleNodes.length > 0) {
        const vxs = visibleNodes.map(n => n.x);
        const vys = visibleNodes.map(n => n.y);
        const vMinX = Math.min(...vxs) - BOX_W;
        const vMaxX = Math.max(...vxs) + BOX_W;
        const vMinY = Math.min(...vys) - BOX_H;
        const vMaxY = Math.max(...vys) + BOX_H;
        const boxW = vMaxX - vMinX;
        const boxH = vMaxY - vMinY;
        const centerX = (vMinX + vMaxX) / 2;
        const centerY = (vMinY + vMaxY) / 2;
        const w = svgRef.current.clientWidth;
        const h = svgRef.current.clientHeight;
        const scale = Math.min(Math.max(Math.min(w / boxW, h / boxH) * 0.85, 0.05), 1.5);
        const t = d3.zoomIdentity.translate(w / 2 - centerX * scale, h / 2 - centerY * scale).scale(scale);
        svg.transition().duration(500).call(zoomRef.current.transform, t);
      }
    }
  }, [root, searchQuery, generationFilter, statusFilter, clanFilter, collapsedIds, focusedNodeId, navigateToId, highlightId, keyboardNodeId, expandedDescIds]);

  // Zoom setup
  useEffect(() => {
    if (!svgRef.current || !gRef.current) return;
    const svg = d3.select(svgRef.current);
    const g = d3.select(gRef.current);

    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.05, 3])
      .on('zoom', (event) => {
        g.attr('transform', event.transform.toString());
        setTransform(event.transform);
        setContextMenu(null);
      });

    svg.call(zoom);
    zoomRef.current = zoom;

    setTimeout(() => {
      const svgEl = svgRef.current!;
      const w = svgEl.clientWidth;
      const h = svgEl.clientHeight;
      const t = d3.zoomIdentity.translate(w / 2, 50).scale(0.3);
      svg.call(zoom.transform, t);
    }, 300);
  }, []);

  // Expose zoom controls
  useEffect(() => {
    (window as any).__treeZoom = {
      zoomIn: () => {
        if (svgRef.current && zoomRef.current)
          d3.select(svgRef.current).transition().duration(300).call(zoomRef.current.scaleBy, 1.3);
      },
      zoomOut: () => {
        if (svgRef.current && zoomRef.current)
          d3.select(svgRef.current).transition().duration(300).call(zoomRef.current.scaleBy, 0.7);
      },
      fit: () => {
        if (!svgRef.current || !zoomRef.current) return;
        const w = svgRef.current.clientWidth;
        const h = svgRef.current.clientHeight;
        const { gen, status, clan } = filtersRef.current;
        // With pruning, all displayed nodes are already filtered — just use them all
        let targetNodes = allNodesRef.current;
        if (targetNodes.length === 0) return;
        const xs = targetNodes.map(n => n.x);
        const ys = targetNodes.map(n => n.y);
        const minX = Math.min(...xs) - BOX_W;
        const maxX = Math.max(...xs) + BOX_W;
        const minY = Math.min(...ys) - BOX_H;
        const maxY = Math.max(...ys) + BOX_H;
        const boxW = maxX - minX;
        const boxH = maxY - minY;
        const centerX = (minX + maxX) / 2;
        const centerY = (minY + maxY) / 2;
        const scale = Math.min(Math.max(Math.min(w / boxW, h / boxH) * 0.85, 0.05), 1.5);
        const t = d3.zoomIdentity.translate(w / 2 - centerX * scale, h / 2 - centerY * scale).scale(scale);
        d3.select(svgRef.current).transition().duration(500).call(zoomRef.current.transform, t);
      },
      reset: () => {
        if (svgRef.current && zoomRef.current) {
          const w = svgRef.current.clientWidth;
          const h = svgRef.current.clientHeight;
          const t = d3.zoomIdentity.translate(w / 2, 50).scale(0.3);
          d3.select(svgRef.current).transition().duration(500).call(zoomRef.current.transform, t);
        }
      },
      expandAll: () => setCollapsedIds(new Set()),
      collapseAll: () => {
        const ids = new Set<string>();
        const walk = (n: FamilyMember) => {
          if (n.children && n.children.length > 0 && n.id !== '1') ids.add(n.id);
          (n.children || []).forEach(walk);
        };
        walk(root);
        setCollapsedIds(ids);
      },
    };
  }, [root]);

  const handleFocus = useCallback((id: string) => {
    setFocusedNodeId(id);
    setTimeout(() => {
      if (svgRef.current && zoomRef.current) {
        const w = svgRef.current.clientWidth;
        const h = svgRef.current.clientHeight;
        const t = d3.zoomIdentity.translate(w / 2, 50).scale(0.3);
        d3.select(svgRef.current).transition().duration(500).call(zoomRef.current.transform, t);
      }
    }, 100);
  }, []);

  const handleNavigateToParent = useCallback((parentId: string) => {
    // Expand and navigate to parent
    setCollapsedIds(prev => {
      const next = new Set(prev);
      next.delete(parentId);
      return next;
    });
    setHighlightId(parentId);
    setTimeout(() => setHighlightId(null), 3000);
    // Pan to parent
    const parentNode = allNodesRef.current.find(n => n.data.id === parentId);
    if (parentNode) panToNode(parentNode);
  }, [panToNode]);

  return (
    <div className="relative w-full h-full overflow-hidden">
      {/* Breadcrumb trail */}
      {focusedNodeId && breadcrumb.length > 1 && (
        <div
          className="absolute top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs"
          style={{
            background: 'rgba(56, 46, 30, 0.9)',
            backdropFilter: 'blur(8px)',
            border: '1px solid rgba(167, 174, 177, 0.2)',
          }}
          dir="rtl"
        >
          {breadcrumb.map((ancestor, i) => (
            <React.Fragment key={ancestor.id}>
              {i > 0 && <span style={{ color: '#8096a7' }}>‹</span>}
              <button
                onClick={() => handleFocus(ancestor.id)}
                className="px-1.5 py-0.5 rounded transition-colors hover:bg-white/10"
                style={{
                  color: i === breadcrumb.length - 1 ? '#d9cebc' : '#b9b8b4',
                  fontWeight: i === breadcrumb.length - 1 ? 700 : 400,
                }}
              >
                {ancestor.name}
              </button>
            </React.Fragment>
          ))}
        </div>
      )}

      {focusedNodeId && (
        <button
          onClick={() => setFocusedNodeId(null)}
          className="absolute top-4 right-4 z-30 px-4 py-2 rounded-lg text-sm font-bold shadow-lg"
          style={{
            background: 'rgba(105, 105, 93, 0.85)',
            backdropFilter: 'blur(8px)',
            color: '#d9cebc',
            border: '1px solid rgba(167, 174, 177, 0.3)',
          }}
          dir="rtl"
        >
          ← عرض الكل
        </button>
      )}
      <svg ref={svgRef} className="w-full h-full" style={{ background: 'transparent' }} onContextMenu={(e) => e.preventDefault()}>
        <g ref={gRef} />
      </svg>


      {/* Context menu */}
      {contextMenu && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setContextMenu(null)}
            onContextMenu={(e) => { e.preventDefault(); setContextMenu(null); }}
          />
          <div
            className="fixed z-50 min-w-[180px] rounded-lg py-1.5 shadow-xl"
            style={{
              top: contextMenu.y,
              left: contextMenu.x,
              background: 'rgba(105, 105, 93, 0.92)',
              backdropFilter: 'blur(12px)',
              border: '1px solid rgba(167, 174, 177, 0.2)',
              direction: 'rtl',
            }}
          >
            <button
              className="flex w-full items-center gap-2 px-4 py-2 text-sm transition-colors hover:bg-white/10"
              style={{ color: '#d9cebc' }}
              onClick={() => {
                handleFocus(contextMenu.node.id);
                setContextMenu(null);
              }}
            >
              <Focus size={16} />
              تركيز على الفرع
            </button>

            {contextMenu.node.parentId && (
              <button
                className="flex w-full items-center gap-2 px-4 py-2 text-sm transition-colors hover:bg-white/10"
                style={{ color: '#d9cebc' }}
                onClick={() => {
                  handleNavigateToParent(contextMenu.node.parentId!);
                  setContextMenu(null);
                }}
              >
                <ArrowUp size={16} />
                الذهاب للأب
              </button>
            )}

            {((contextMenu.node.children && contextMenu.node.children.length > 0) ||
              (contextMenu.node._children && contextMenu.node._children.length > 0)) && (
              <button
                className="flex w-full items-center gap-2 px-4 py-2 text-sm transition-colors hover:bg-white/10"
                style={{ color: '#d9cebc' }}
                onClick={() => {
                  const id = contextMenu.node.id;
                  setCollapsedIds(prev => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  });
                  setContextMenu(null);
                }}
              >
                <FoldVertical size={16} />
                {collapsedIds.has(contextMenu.node.id) ? 'فتح الأبناء' : 'طي الأبناء'}
              </button>
            )}

            {(generationFilter.size > 0 || statusFilter.size > 0 || clanFilter.size > 0) && (
              <button
                className="flex w-full items-center gap-2 px-4 py-2 text-sm transition-colors hover:bg-white/10"
                style={{ color: expandedDescIds.has(contextMenu.node.id) ? '#e8c06a' : '#d9cebc' }}
                onClick={() => {
                  const id = contextMenu.node.id;
                  setExpandedDescIds(prev => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  });
                  setContextMenu(null);
                }}
              >
                <GitBranchPlus size={16} />
                {expandedDescIds.has(contextMenu.node.id) ? 'إخفاء النسل' : 'عرض النسل'}
              </button>
            )}

            <button
              className="flex w-full items-center gap-2 px-4 py-2 text-sm transition-colors hover:bg-white/10"
              style={{ color: '#d9cebc' }}
              onClick={() => {
                navigator.clipboard.writeText(contextMenu.node.fullName || contextMenu.node.name);
                setContextMenu(null);
              }}
            >
              <Copy size={16} />
              نسخ الاسم
            </button>
          </div>
        </>
      )}


    </div>
  );
}
