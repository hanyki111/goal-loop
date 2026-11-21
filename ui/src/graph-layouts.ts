export type GraphView = 'list' | 'columns' | 'current' | 'manual';
export type Point = { x: number; y: number };
export type Positions = Record<string, Point>;
type Aim = { id: string; parent_aim_id?: string | null };
type Goal = { id: string; aim_id: string; phase: string };
type Proposal = { id: string; aim_id: string; accepted_goal_id: string | null };
type Link = { source: string; target: string; kind: string };
export const VIEW_NAMES: Record<GraphView, string> = { list: '목표별 목록', columns: '관계 중심', current: '현재 작업 중심', manual: '사용자 배치' };
export const settled = (phase: string) => ['verified', 'stopped'].includes(phase);

// Connected work occupies one row, left to right. SCCs share a column so a
// legitimate cyclic relationship never causes an endless ranking pass.
export function relationPositions(ids: string[], links: Link[]): Positions {
  const allowed = new Set(ids);
  const edges = links.filter(e => ['follows', 'dependency', 'parent'].includes(e.kind) && allowed.has(e.source) && allowed.has(e.target));
  const next = (id: string) => edges.filter(e => e.source === id).map(e => e.target);
  let index = 0;
  const indices = new Map<string, number>(), low = new Map<string, number>();
  const stack: string[] = [], onStack = new Set<string>(), groups: string[][] = [];
  const visit = (id: string) => {
    indices.set(id, index); low.set(id, index++); stack.push(id); onStack.add(id);
    for (const target of next(id)) {
      if (!indices.has(target)) { visit(target); low.set(id, Math.min(low.get(id)!, low.get(target)!)); }
      else if (onStack.has(target)) low.set(id, Math.min(low.get(id)!, indices.get(target)!));
    }
    if (low.get(id) === indices.get(id)) {
      const group: string[] = []; let item: string;
      do { item = stack.pop()!; onStack.delete(item); group.push(item); } while (item !== id);
      groups.push(group.sort((a, b) => ids.indexOf(a) - ids.indexOf(b)));
    }
  };
  ids.forEach(id => { if (!indices.has(id)) visit(id); });
  const groupOf = new Map(groups.flatMap((g, i) => g.map(id => [id, i] as const)));
  const ranks = new Map<number, number>();
  const rank = (g: number): number => {
    if (ranks.has(g)) return ranks.get(g)!;
    const before = edges.filter(e => groupOf.get(e.target) === g && groupOf.get(e.source) !== g).map(e => groupOf.get(e.source)!);
    const value = before.length ? Math.max(...before.map(p => rank(p) + 1)) : 0;
    ranks.set(g, value); return value;
  };
  const result: Positions = {}, seen = new Set<string>(); let row = 0, singles = 0;
  for (const id of ids) {
    if (seen.has(id)) continue;
    const component = new Set([id]); const queue = [id];
    for (const cursor of queue) for (const e of edges) {
      const other = e.source === cursor ? e.target : e.target === cursor ? e.source : null;
      if (other && !component.has(other)) { component.add(other); queue.push(other); }
    }
    if (component.size === 1) {
      result[id] = { x: (singles % 4) * 280, y: row * 180 };
      singles++; seen.add(id);
      if (singles % 4 === 0) row++;
      continue;
    }
    if (singles % 4) row++;
    singles = 0;
    const occupied = new Map<number, number>();
    for (const item of ids.filter(item => component.has(item))) {
      const column = rank(groupOf.get(item)!); const offset = occupied.get(column) ?? 0;
      result[item] = { x: column * 280, y: (row + offset) * 180 };
      occupied.set(column, offset + 1); seen.add(item);
    }
    row += Math.max(...occupied.values(), 1);
  }
  return result;
}

export function layoutGraph(view: GraphView, aims: Aim[], goals: Goal[], proposals: Proposal[], links: Link[]): Positions {
  const result: Positions = {}; let y = 40;
  const ordered: Aim[] = [], visited = new Set<string>();
  const add = (aim: Aim) => { if (visited.has(aim.id)) return; visited.add(aim.id); ordered.push(aim); aims.filter(a => a.parent_aim_id === aim.id).forEach(add); };
  aims.filter(a => !a.parent_aim_id || !aims.some(p => p.id === a.parent_aim_id)).forEach(add); aims.forEach(add);
  if (view === 'columns' || view === 'manual') {
    // Keep the Aim hierarchy together above the work. Relationships can span Aims.
    ordered.forEach((aim, i) => { result[aim.id] = { x: (i % 4) * 280, y: 40 + Math.floor(i / 4) * 180 }; });
    const workTop = Math.max(1, Math.ceil(ordered.length / 4)) * 180 + 60;
    const positions = relationPositions(goals.map(g => g.id), links);
    const proposalHeight = proposals.some(p => p.accepted_goal_id) ? 140 : 0;
    for (const goal of goals) result[goal.id] = { x: positions[goal.id].x + 280, y: positions[goal.id].y * (proposalHeight ? 340 / 180 : 1) + workTop + proposalHeight };
    const bottom = Math.max(workTop, ...Object.values(result).map(p => p.y + 180)); let loose = 0;
    for (const p of proposals) {
      if (p.accepted_goal_id && result[p.accepted_goal_id]) result[p.id] = { x: result[p.accepted_goal_id].x, y: result[p.accepted_goal_id].y - 140 };
      else { result[p.id] = { x: 280 + (loose % 4) * 280, y: bottom + Math.floor(loose / 4) * 150 }; loose++; }
    }
    return result;
  }
  for (const aim of ordered) {
    let depth = 0; let parent = aim.parent_aim_id; const ancestors = new Set([aim.id]);
    while (parent && !ancestors.has(parent)) { ancestors.add(parent); depth++; parent = aims.find(a => a.id === parent)?.parent_aim_id; }
    result[aim.id] = { x: depth * 40, y };
    const own = goals.filter(g => g.aim_id === aim.id);
    if (view === 'current') own.sort((a, b) => Number(settled(a.phase)) - Number(settled(b.phase)));
    const ownProposals = proposals.filter(p => p.aim_id === aim.id);
    // In the horizontal list, the recorded flow is Aim → Proposal → Goal.
    const goalColumn = view === 'list' && ownProposals.length ? 640 : 320;
    let itemY = y;
    for (const goal of own) { result[goal.id] = { x: goalColumn + depth * 40, y: itemY }; itemY += 180; }
    let proposalIndex = 0;
    for (const p of ownProposals) {
      if (view === 'current') {
        result[p.id] = { x: 320 + depth * 40 + (proposalIndex % 3) * 260, y: itemY + Math.floor(proposalIndex / 3) * 160 };
        proposalIndex++; continue;
      }
      result[p.id] = { x: 320 + depth * 40, y: p.accepted_goal_id && result[p.accepted_goal_id] ? result[p.accepted_goal_id].y : itemY };
      if (!p.accepted_goal_id || !result[p.accepted_goal_id]) itemY += 150;
    }
    y = Math.max(y + 210, itemY + Math.ceil(proposalIndex / 3) * 160 + 60);
  }
  return result;
}

export function placeNewNodes(base: Positions, saved: Positions, owners: Record<string, string>): { positions: Positions; added: Set<string> } {
  const positions = { ...saved }, added = new Set<string>();
  for (const [id, fallback] of Object.entries(base)) {
    if (positions[id]) continue;
    const owner = positions[owners[id]] ?? base[owners[id]];
    const candidate = owner ? { x: owner.x + 280, y: owner.y } : { ...fallback };
    while (Object.values(positions).some(p => Math.abs(p.x - candidate.x) < 240 && Math.abs(p.y - candidate.y) < 170)) candidate.y += 180;
    positions[id] = candidate; added.add(id);
  }
  return { positions, added };
}
