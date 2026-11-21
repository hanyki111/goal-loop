import { useMemo, useState } from 'react';
import type { GraphView, Positions } from './graph-layouts';

export type Viewport = { x: number; y: number; zoom: number };
type Preferences = { view: GraphView; saved: Positions; draft: Positions; viewports: Partial<Record<GraphView, Viewport>>; dirty: boolean };
export const graphPreferenceKey = (project: string) => `goal-loop.graph.views.v1.${project}`;
export function validPositions(value: unknown): Positions {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([, p]) => p && typeof p === 'object' && Number.isFinite(p.x) && Number.isFinite(p.y)));
}
export function readGraphPreferences(project: string): Preferences {
  const empty: Preferences = { view: 'columns', saved: {}, draft: {}, viewports: {}, dirty: false };
  try {
    const raw = localStorage.getItem(graphPreferenceKey(project));
    if (raw) {
      const data = JSON.parse(raw);
      const saved = validPositions(data.saved);
      const viewports = Object.fromEntries(Object.entries(data.viewports ?? {}).filter(([, v]) => {
        const p = v as Viewport; return p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.zoom) && p.zoom > 0;
      }));
      return { ...empty, view: ['list', 'columns', 'current', 'manual'].includes(data.view) ? data.view : 'columns', saved, draft: saved, viewports };
    }
    // Retain the old automatic drag layouts as a starting point for manual mode.
    const legacyView = localStorage.getItem('goal-loop.graph.layout') === 'list' ? 'list' : 'columns';
    const suffixes = legacyView === 'list' ? ['.list', ''] : ['', '.list'];
    let saved: Positions = {};
    for (const legacyProject of project === 'preview' ? [project, ''] : [project]) {
      for (const suffix of suffixes) {
        try { saved = validPositions(JSON.parse(localStorage.getItem(`goal-loop.graph.positions.v5.${legacyProject}${suffix}`) ?? '{}')); } catch { /* try the other legacy layout */ }
        if (Object.keys(saved).length) break;
      }
      if (Object.keys(saved).length) break;
    }
    return { ...empty, view: Object.keys(saved).length ? 'manual' : legacyView, saved, draft: saved };
  } catch { return empty; }
}

export function useGraphPreferences(project: string, onError: (message: string) => void) {
  const [cache, setCache] = useState<Record<string, Preferences>>({});
  const value = useMemo(() => cache[project] ?? readGraphPreferences(project), [cache, project]);
  const update = (next: Preferences, persist: boolean) => {
    if (persist) {
      try { localStorage.setItem(graphPreferenceKey(project), JSON.stringify({ view: next.view, saved: next.saved, viewports: next.viewports })); }
      catch { onError('배치를 저장하지 못했습니다. 브라우저 저장소 설정을 확인하고 다시 저장해 주세요.'); return false; }
    }
    setCache(previous => ({ ...previous, [project]: next })); return true;
  };
  return {
    ...value,
    switchView: (view: GraphView, viewport?: Viewport) => {
      const next = { ...value, view, viewports: viewport ? { ...value.viewports, [value.view]: viewport } : value.viewports };
      // A display choice remains usable even when storage is blocked.
      if (!update(next, true)) update(next, false);
    },
    rememberViewport: (viewport: Viewport) => update({ ...value, viewports: { ...value.viewports, [value.view]: viewport } }, true),
    edit: (positions: Positions) => update({ ...value, draft: { ...value.draft, ...positions }, dirty: true }, false),
    save: (positions: Positions) => update({ ...value, saved: { ...value.saved, ...positions }, draft: { ...value.saved, ...positions }, dirty: false }, true),
    cancel: () => update({ ...value, draft: value.saved, dirty: false }, false),
    copy: (positions: Positions, viewport?: Viewport) => {
      const next = { ...value, view: 'manual' as const, draft: { ...value.draft, ...positions }, dirty: true, viewports: viewport ? { ...value.viewports, [value.view]: viewport, manual: viewport } : value.viewports };
      if (!update(next, true)) update(next, false);
    },
  };
}
