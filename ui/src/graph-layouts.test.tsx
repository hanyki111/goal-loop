import { act, cleanup, render, renderHook, screen, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { layoutGraph, placeNewNodes, relationPositions } from './graph-layouts';
import { graphPreferenceKey, readGraphPreferences, useGraphPreferences } from './graph-preferences';
import { graphVisibility, NO_GRAPH_FILTER, routeStructureEdges, Workspace } from './Workspace';

const aims = [{ id: 'aim-1', phase: 'open', description: '연구 DB', currently_achieved: false, paused: false }];
const goals = ['goal-1', 'goal-2', 'goal-3'].map((id, i) => ({ id, aim_id: 'aim-1', phase: i === 2 ? 'active' : 'verified', target: id, contract: {}, current_contract_version: 1, held: false, responsibility: 'produce', verifying_attempt_id: null }));
const proposals = [{ id: 'proposal-1', aim_id: 'aim-1', status: 'open', direction: '다음 접근', accepted_goal_id: null }];
const edges = [{ id: 'f', source: 'goal-1', target: 'goal-3', kind: 'follows' }];
const data = { aims, goals, proposals, edges, nodes: [...aims.map(a => ({ id: a.id, aim_id: a.id, kind: 'aim', label: a.description, phase: a.phase })), ...goals.map(g => ({ id: g.id, aim_id: g.aim_id, kind: 'goal', label: g.target, phase: g.phase }))], attempts: [], verdicts: [], evidence: [], aim_evaluations: [], schema_version: 19 } as never;

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('four graph views', () => {
  it('places Aim, Proposal and Goal left to right and joins their sides without changing relation edges', () => {
    const accepted = [{ ...proposals[0], accepted_goal_id: 'goal-1' }];
    const positions = layoutGraph('list', aims, goals, accepted, edges);
    expect(positions['aim-1'].x).toBeLessThan(positions['proposal-1'].x);
    expect(positions['proposal-1'].x).toBeLessThan(positions['goal-1'].x);
    expect(positions['proposal-1'].y).toBe(positions['goal-1'].y);
    const nodes = Object.entries(positions).map(([id, position]) => ({ id, position, data: {} }));
    const routed = routeStructureEdges([
      { id: 'p', source: 'aim-1', target: 'proposal-1', className: 'edge-proposal' },
      { id: 'g', source: 'proposal-1', target: 'goal-1', className: 'edge-accepted' },
      { id: 'f', source: 'goal-1', target: 'goal-2', className: 'edge-follows', sourceHandle: 'follow-out', targetHandle: 'follow-in' },
    ], nodes);
    expect(routed.slice(0, 2).every(e => e.sourceHandle === 'structure-out-right' && e.targetHandle === 'structure-in-left')).toBe(true);
    expect(routed[2]).toMatchObject({ sourceHandle: 'follow-out', targetHandle: 'follow-in' });
  });

  it('routes vertical and reversed manual structures from their actual positions', () => {
    const node = (id: string, x: number, y: number) => ({ id, position: { x, y }, data: {} });
    const edge = { id: 'e', source: 'p', target: 'g', className: 'edge-accepted' };
    expect(routeStructureEdges([edge], [node('p', 0, 0), node('g', 0, 180)])[0]).toMatchObject({ sourceHandle: 'out', targetHandle: 'in' });
    expect(routeStructureEdges([edge], [node('p', 0, 180), node('g', 0, 0)])[0]).toMatchObject({ sourceHandle: 'structure-out-top', targetHandle: 'structure-in-bottom' });
    expect(routeStructureEdges([edge], [node('p', 640, 0), node('g', 320, 0)])[0]).toMatchObject({ sourceHandle: 'structure-out-left', targetHandle: 'structure-in-right' });
    expect(routeStructureEdges([edge], [node('p', 0, 0), node('other', 320, 0), node('g', 640, 0)])[0]).toMatchObject({ sourceHandle: 'structure-out-top', targetHandle: 'in' });
  });
  it('uses actual relationships despite unrelated insertion order, and terminates with cycles', () => {
    const links = [...edges, { source: 'goal-3', target: 'goal-2', kind: 'dependency' }];
    const positions = relationPositions(goals.map(g => g.id), links);
    expect(positions['goal-1'].x).toBeLessThan(positions['goal-3'].x);
    expect(positions['goal-3'].x).toBeLessThan(positions['goal-2'].x);
    const cycle = relationPositions(goals.map(g => g.id), [...links, { source: 'goal-2', target: 'goal-1', kind: 'follows' }]);
    expect(new Set(Object.values(cycle).map(p => `${p.x},${p.y}`)).size).toBe(3);
  });

  it('summarizes completed Goals while showing running work and open Proposals, with an explicit expansion', () => {
    const folded = graphVisibility(data, new Set(), NO_GRAPH_FILTER, true, 'current');
    expect(folded.goals.map(g => g.id)).toEqual(['goal-3']);
    expect(folded.proposals.map(p => p.id)).toEqual(['proposal-1']);
    expect(folded.completed.get('aim-1')).toBe(2);
    expect(graphVisibility(data, new Set(), NO_GRAPH_FILTER, false, 'current').proposals).toEqual([]);
    expect(graphVisibility(data, new Set(), NO_GRAPH_FILTER, false, 'current', new Set(['aim-1'])).goals).toHaveLength(3);
  });

  it('keeps saved cards fixed and inserts additional cards near their Aim without collisions', () => {
    const base = layoutGraph('columns', aims, goals, [], edges);
    const saved = { 'aim-1': { x: 50, y: 60 }, 'goal-1': { x: 330, y: 60 } };
    const inserted = placeNewNodes(base, saved, Object.fromEntries(goals.map(g => [g.id, g.aim_id])));
    expect(inserted.positions['goal-1']).toEqual(saved['goal-1']);
    expect(inserted.positions['goal-2'].x).toBe(330);
    expect(inserted.positions['goal-2'].y).toBeGreaterThan(60);
    expect(inserted.added).toEqual(new Set(['goal-2', 'goal-3']));
    expect(saved).not.toHaveProperty('goal-2');
  });

  it('offers four choices and completes copy, save, cancel, reopen and completed-history expansion in the UI', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => data })));
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const view = render(<Workspace />);
    const selector = await screen.findByRole('combobox', { name: '보기 방식' });
    expect(Array.from(selector.querySelectorAll('option')).map(o => o.textContent)).toEqual(['목표별 목록', '관계 중심', '현재 작업 중심', '사용자 배치']);
    fireEvent.change(selector, { target: { value: 'current' } });
    const proposalToggle = screen.getByRole('checkbox', { name: '접근안 표시' }) as HTMLInputElement;
    expect(proposalToggle.disabled).toBe(false);
    expect(proposalToggle.checked).toBe(false);
    fireEvent.click(proposalToggle);
    await waitFor(() => expect(document.querySelector('[data-id="proposal-1"]')).toBeTruthy());
    fireEvent.click(proposalToggle);
    await waitFor(() => expect(document.querySelector('[data-id="proposal-1"]')).toBeNull());
    await waitFor(() => expect(document.querySelector('[data-id="goal-1"]')).toBeNull());
    await waitFor(() => expect((selector as HTMLSelectElement).value).toBe('current'));
    await waitFor(() => expect(document.querySelector('[data-id="aim-1"]')).toBeTruthy());
    fireEvent.click(await screen.findByText('완료 과제 2개 펼치기'));
    await waitFor(() => expect(document.querySelector('[data-id="goal-1"]')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: '현재 배치를 사용자 배치로 복사' }));
    expect(screen.getByText('저장 전 변경 있음')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '위치 저장' }));
    expect(screen.getByText('저장된 배치')).toBeTruthy();
    const saved = JSON.parse(localStorage.getItem(graphPreferenceKey('preview'))!);
    expect(saved.saved).toHaveProperty('goal-3');
    fireEvent.change(selector, { target: { value: 'list' } });
    fireEvent.click(screen.getByRole('button', { name: '현재 배치를 사용자 배치로 복사' }));
    fireEvent.click(screen.getByRole('button', { name: '변경 취소' }));
    expect(screen.getByText('저장된 배치')).toBeTruthy();
    view.unmount(); render(<Workspace />);
    expect((await screen.findByRole('combobox', { name: '보기 방식' }) as HTMLSelectElement).value).toBe('manual');
  });
});

describe('project-specific manual placement', () => {
  it('retains drafts between views, isolates projects, restores viewport and cancels to the last save', () => {
    const error = vi.fn();
    const { result, rerender } = renderHook(({ project }) => useGraphPreferences(project, error), { initialProps: { project: 'TEMP' } });
    act(() => result.current.copy({ a: { x: 1, y: 2 } }));
    act(() => result.current.save(result.current.draft));
    act(() => result.current.edit({ a: { x: 9, y: 8 } }));
    act(() => result.current.switchView('list', { x: 3, y: 4, zoom: 0.75 }));
    act(() => result.current.switchView('manual'));
    expect(result.current.draft.a.x).toBe(9);
    expect(result.current.viewports.manual).toEqual({ x: 3, y: 4, zoom: 0.75 });
    rerender({ project: 'OTHER' });
    expect(result.current.saved).toEqual({});
    act(() => result.current.switchView('current'));
    rerender({ project: 'TEMP' });
    expect(result.current.view).toBe('manual');
    act(() => result.current.cancel());
    expect(result.current.draft.a.x).toBe(1);
    expect(readGraphPreferences('TEMP').saved.a.x).toBe(1);
    expect(readGraphPreferences('OTHER').view).toBe('current');
  });

  it('keeps the draft on save failure and does not claim it was saved', () => {
    const error = vi.fn();
    const { result } = renderHook(() => useGraphPreferences('TEMP', error));
    act(() => result.current.edit({ a: { x: 7, y: 8 } }));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    act(() => { expect(result.current.save(result.current.draft)).toBe(false); });
    expect(result.current.dirty).toBe(true);
    expect(result.current.saved).toEqual({});
    expect(error).toHaveBeenCalled();
  });

  it('imports legacy manual positions without deleting either old layout', () => {
    const key = 'goal-loop.graph.positions.v5.TEMP';
    localStorage.setItem(key, JSON.stringify({ a: { x: 123, y: 456 } }));
    expect(readGraphPreferences('TEMP')).toMatchObject({ view: 'manual', saved: { a: { x: 123, y: 456 } } });
    expect(localStorage.getItem(key)).not.toBeNull();
    localStorage.setItem('goal-loop.graph.layout', 'list');
    expect(readGraphPreferences('TEMP').saved.a.x).toBe(123); // empty old list falls back to the column placement
    localStorage.setItem('goal-loop.graph.positions.v5.', JSON.stringify({ a: { x: 4, y: 5 } }));
    expect(readGraphPreferences('preview').saved.a.x).toBe(4); // the old browser preview had an empty workspace ID
  });
});
