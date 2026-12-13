import React, { useRef, useState, useCallback } from 'react';
import type { ZoomTransform } from 'd3';

interface MinimapNode {
  x: number;
  y: number;
  color: string;
}

interface Props {
  transform: ZoomTransform;
  treeBounds: { width: number; height: number; minX: number; minY: number };
  viewportWidth: number;
  viewportHeight: number;
  nodes?: MinimapNode[];
  onNavigate?: (treeX: number, treeY: number) => void;
}

export default function Minimap({ transform, treeBounds, viewportWidth, viewportHeight, nodes = [], onNavigate }: Props) {
  const mmW = 180;
  const mmH = 120;
  const [isDragging, setIsDragging] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);

  const empty = treeBounds.width === 0 || treeBounds.height === 0;

  const scale = empty ? 1 : Math.min(mmW / treeBounds.width, mmH / treeBounds.height) * 0.8;
  const offsetX = (mmW - treeBounds.width * scale) / 2;
  const offsetY = (mmH - treeBounds.height * scale) / 2;

  const vx = (-transform.x) / transform.k;
  const vy = (-transform.y) / transform.k;
  const vw = viewportWidth / transform.k;
  const vh = viewportHeight / transform.k;

  const rx = (vx - treeBounds.minX) * scale + offsetX;
  const ry = (vy - treeBounds.minY) * scale + offsetY;
  const rw = vw * scale;
  const rh = vh * scale;

  const pixelToTree = useCallback((px: number, py: number) => {
    const treeX = (px - offsetX) / scale + treeBounds.minX;
    const treeY = (py - offsetY) / scale + treeBounds.minY;
    return { treeX, treeY };
  }, [offsetX, offsetY, scale, treeBounds.minX, treeBounds.minY]);

  const handleInteraction = useCallback((e: React.MouseEvent<SVGSVGElement>) => {
    if (!onNavigate || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const { treeX, treeY } = pixelToTree(px, py);
    onNavigate(treeX, treeY);
  }, [onNavigate, pixelToTree]);

  const handleMouseDown = useCallback((e: React.MouseEvent<SVGSVGElement>) => {
    e.preventDefault();
    setIsDragging(true);
    handleInteraction(e);
  }, [handleInteraction]);

  const handleMouseMove = useCallback((e: React.MouseEvent<SVGSVGElement>) => {
    if (!isDragging) return;
    handleInteraction(e);
  }, [isDragging, handleInteraction]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  if (empty) return null;

  return (
    <div
      className="absolute bottom-4 left-4 rounded-lg overflow-hidden"
      style={{
        width: mmW,
        height: mmH,
        background: 'rgba(79, 67, 45, 0.8)',
        backdropFilter: 'blur(4px)',
        border: '1px solid rgba(167, 174, 177, 0.2)',
      }}
    >
      <svg
        ref={svgRef}
        width={mmW}
        height={mmH}
        style={{ cursor: isDragging ? 'grabbing' : 'grab' }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        {nodes.map((n, i) => (
          <circle
            key={i}
            cx={(n.x - treeBounds.minX) * scale + offsetX}
            cy={(n.y - treeBounds.minY) * scale + offsetY}
            r={1.5}
            fill={n.color}
            opacity={0.8}
          />
        ))}
        <rect
          x={Math.max(0, rx)}
          y={Math.max(0, ry)}
          width={Math.min(rw, mmW)}
          height={Math.min(rh, mmH)}
          fill="rgba(128, 150, 167, 0.15)"
          stroke="#8096a7"
          strokeWidth={1.5}
          rx={2}
          pointerEvents="none"
        />
      </svg>
    </div>
  );
}
