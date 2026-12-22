import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const base = { proposals: [], goals: [], attempts: [], evidence: [], verdicts: [], aim_evaluations: [], schema_version: 19, nodes: [], edges: [], project_root: 'C:/p' };
const goal = (id: string, target: string, phase = 'active', aim_id = 'aim-1') => ({ id, aim_id, phase, target, responsibility: 'produce', current_contract_version: 1, verifying_attempt_id: null, held: false, contract: { success_criterion: target + '의 기준' } });
const action = (kind: string, subject: string, ...argv: string[]) => ({ kind, summary: '', subject: { id: subject, kind: subject.split('-')[0] }, command_argv: ['goal-loop', '--database', 'j', kind, ...argv] });
const projection = () => ({
  ...base,
  aims: [{ id: 'aim-1', description: '블로그 열기', phase: 'open', paused: false, currently_achieved: false }],
  proposals: [{ id: 'proposal-1', aim_id: 'aim-1', direction: '주소에서 글이 보인다', status: 'closed', closure_kind: 'criteria', accepted_goal_id: null }],
  goals: [goal('goal-1', '초안 쓰기', 'verifying'), goal('goal-2', '사진 고르기', 'committed'), goal('goal-3', '주제 정하기', 'verified'), goal('goal-4', '이름 정하기')],
  attempts: [
    { id: 'attempt-1', goal_id: 'goal-1', outcome: 'succeeded', operation: '초안', executor: '지민', contract_version: 1 },
    { id: 'attempt-4', goal_id: 'goal-4', outcome: 'running', operation: '이름', executor: '지민', contract_version: 1 },
  ],
  evidence: [{ id: 'evidence-1', goal_id: 'goal-1', attempt_id: 'attempt-1', observation: '끝까지 읽었다', actor: '지민' }],
});
const nextActions = () => [action('submit_verdict', 'goal-1', 'goal-1', 'attempt-1', 'evidence-1'), action('start_attempt', 'goal-2', 'goal-2', '1'), action('complete_attempt', 'attempt-4', 'attempt-4')];

let data: Record<string, unknown>; let actions: unknown[]; let calls: Array<{ commandName: string; args: string[] }>; let refuse: string | null;
const ids: Record<string, string> = { 'aim-create': 'aim-9', 'proposal-create': 'proposal-9', 'goal-accept': 'goal-9' };
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (command: string, args: { commandName: string; args: string[] }) => {
    if (command === 'goal_loop_command') {
      if (args.commandName === refuse) throw new Error('GoalLoopError: refused here');
      calls.push({ commandName: args.commandName, args: args.args });
      return { id: ids[args.commandName] };
    }
    return ({ workspaces: { workspaces: [{ id: 'w', name: '새 프로젝트', database: 'j' }] }, ui_projection: data, next_actions: { actions }, reviews: { under_review_verdicts: [], under_review_aim_evaluations: [], impact_reviews: [] }, admission: {}, runtime_requests: { requests: [] }, activity: [], ao_status: { ao_requests: [] } } as Record<string, unknown>)[command];
  },
}));
const { Workspace } = await import('./Workspace');
const { readStartView, START_VIEW_KEY, todayItems } = await import('./SimpleView');
const open = async () => { render(<Workspace startView={readStartView()} />); return screen.findByRole('navigation', { name: '목표' }); };
const type = (label: RegExp | string, value: string) => fireEvent.input(screen.getByLabelText(label, { selector: 'input,textarea' }), { target: { value } });

describe('the "지금 할 일" screen (goal-181)', () => {
  beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); data = projection(); actions = nextActions(); calls = []; refuse = null; localStorage.setItem('goal-loop.actor.executor', '지민'); });
  afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

  it('shows one thing to do first and keeps my own unjudged work under waiting', async () => {
    await open();
    expect(within(screen.getByRole('region', { name: '먼저 할 일' })).getByRole('heading', { name: '이름 정하기' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: '기다리는 일' })).getByText('초안 쓰기')).toBeTruthy();
    expect(screen.queryByRole('region', { name: '내 확인이 필요한 일' })).toBeNull();
  });

  it('asks me to judge work someone else did, and waits for a run someone else is doing', () => {
    const items = todayItems(data as never, actions as never, '수현');
    expect(items.map(item => [item.title, item.group])).toEqual([['초안 쓰기', 'need'], ['사진 고르기', 'go'], ['이름 정하기', 'wait']]);
  });

  it('puts work under way before judging an Aim that still has approaches left', () => {
    (data.proposals as unknown[]).push({ id: 'proposal-2', aim_id: 'aim-1', direction: '다음 글', status: 'open', accepted_goal_id: null });
    expect(todayItems(data as never, [action('evaluate_aim', 'aim-1', 'aim-1', 'verdict-1'), ...nextActions()] as never, '지민').map(item => item.action.kind)).toEqual(['complete_attempt', 'start_attempt', 'evaluate_aim', 'submit_verdict']);
  });

  it('shows the Aim with its criteria, states, and finished tasks folded', async () => {
    const nav = await open();
    fireEvent.click(within(nav).getByRole('button', { name: /블로그 열기/ }));
    expect(screen.getByText('주소에서 글이 보인다')).toBeTruthy();
    const tasks = screen.getByRole('region', { name: '과제' });
    expect(within(tasks).getByRole('button', { name: /초안 쓰기/ }).textContent).toContain('확인 기다리는 중');
    const folded = within(tasks).getByText('끝난 과제 1개').closest('details')!;
    expect(folded.open).toBe(false);
    expect(within(folded).getByText('주제 정하기')).toBeTruthy();
  });

  it('records result, observation and the start of verification from one form, in order', async () => {
    await open(); fireEvent.click(screen.getByRole('button', { name: '다 했어요' }));
    type(/무엇을 확인했나요/, '세 사람이 읽었다'); fireEvent.click(screen.getByRole('button', { name: '다 했어요' }));
    await waitFor(() => expect(calls).toEqual([
      { commandName: 'attempt-complete', args: ['attempt-4', 'succeeded'] },
      { commandName: 'evidence-record', args: ['attempt-4', '지민', '세 사람이 읽었다'] },
      { commandName: 'verification-begin', args: ['goal-4', 'attempt-4'] },
    ]));
  });

  it('keeps what was recorded and shows the refusal when a later step fails', async () => {
    refuse = 'evidence-record';
    await open(); fireEvent.click(screen.getByRole('button', { name: '다 했어요' }));
    type(/무엇을 확인했나요/, '세 사람이 읽었다');
    // Core accepted the first record, so the reload already offers only the rest.
    actions = [action('record_evidence', 'attempt-4', 'attempt-4')]; (data.attempts as Array<{ outcome: string }>)[1].outcome = 'succeeded';
    fireEvent.click(screen.getByRole('button', { name: '다 했어요' }));
    expect((await screen.findByRole('alert')).textContent).toContain('refused here');
    expect(calls.map(call => call.commandName)).toEqual(['attempt-complete']);
    expect((screen.getByLabelText(/무엇을 확인했나요/) as HTMLTextAreaElement).value).toBe('세 사람이 읽었다');
    calls = []; refuse = null;
    fireEvent.click(screen.getByRole('button', { name: '다 했어요' }));
    await waitFor(() => expect(calls.map(call => call.commandName)).toEqual(['evidence-record', 'verification-begin']));
  });

  it('makes an Aim with its criteria from the first screen of an empty project', async () => {
    data = { ...base, aims: [] }; actions = [action('create_aim', 'workspace')];
    await open(); type('목표', '정원 가꾸기'); type(/무엇을 보면 이루었다고/, '꽃이 핀다'); fireEvent.click(screen.getByRole('button', { name: '목표 만들기' }));
    await waitFor(() => expect(calls).toEqual([
      { commandName: 'aim-create', args: ['정원 가꾸기'] },
      { commandName: 'proposal-create', args: ['aim-9', '꽃이 핀다'] },
      { commandName: 'proposal-close', args: ['proposal-9', '--kind', 'criteria', '--actor', '지민', '--reason', '목표를 만들면서 정한 달성 기준'] },
    ]));
  });

  it('opens the work inbox and the review inbox directly', async () => {
    const nav = await open();
    fireEvent.click(within(nav).getByRole('button', { name: '전체 작업함 (3)' }));
    expect(screen.getByRole('heading', { name: '전체 작업함' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '지금 할 일' }));
    fireEvent.click(within(screen.getByRole('navigation', { name: '목표' })).getByRole('button', { name: '검토함' }));
    expect(screen.getByRole('heading', { name: '검토함' })).toBeTruthy();
    // Looking at a list is not a choice of first screen.
    expect(readStartView()).toBe('today');
  });

  it('shows an action it has no words for instead of dropping it', () => {
    const items = todayItems(data as never, [action('inspect_verdict_dependency', 'goal-2', 'goal-2'), action('something_new', 'goal-4', 'goal-4')] as never, '지민');
    expect(items.map(item => [item.title, item.group])).toEqual([['이름 정하기', 'need'], ['사진 고르기', 'wait']]);
  });

  it('keeps the dashboard one click away, carries the selection over, and reopens the screen used last', async () => {
    const nav = await open();
    fireEvent.click(within(nav).getByRole('button', { name: /블로그 열기/ }));
    fireEvent.click(screen.getByRole('button', { name: '대시보드에서 전체 기록과 구조 보기' }));
    expect(document.querySelector('.inspector .aim-inspector h2')?.textContent).toBe('블로그 열기');
    expect(screen.getByRole('button', { name: /전체 작업함/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /검토함/ })).toBeTruthy();
    expect(localStorage.getItem(START_VIEW_KEY)).toBe('workspace'); expect(readStartView()).toBe('workspace');
    fireEvent.click(screen.getByRole('button', { name: '지금 할 일' }));
    expect(readStartView()).toBe('today');
  });
});
