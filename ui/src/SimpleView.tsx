import React, { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import './simple.css';
import { actionExplanation, actionTitle, ActionForm, actionScope, AttachmentList, AttachmentPicker, FailureChoices, Field, input, isCriteria, isReplacedCriteria, proposalTitle, stateName, verdictResult, verificationVoided, type Action, type Aim, type Goal, type Projection, type RetryHandler, type Selection } from './Workspace';

// The "지금 할 일" screen and the wide Aim page (goal-181): the same records and rules as the dashboard, asked for in the order a
// person works. Nothing here decides what may be recorded; every item comes from the next-action list of Core.
export type Step = { command: string; args: string[] | ((ids: string[]) => string[]) };
// Runs separate durable commands from one form. ids holds what was recorded, also when a later step was refused.
export type RunSteps = (steps: Step[], notice: string) => Promise<{ ok: boolean; ids: string[] }>;
type Submit = (command: string, args: (form: HTMLFormElement) => string[]) => (event: FormEvent<HTMLFormElement>) => Promise<void>;
type Run = (command: string, args: string[], notice?: string) => Promise<void>;

export const START_VIEW_KEY = 'goal-loop.start-view.v1';
export const readStartView = (): 'today' | 'workspace' => { try { return localStorage.getItem(START_VIEW_KEY) === 'workspace' ? 'workspace' : 'today'; } catch { return 'today'; } };
const NAME_KEY = 'goal-loop.actor.executor';
export const myName = () => { try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; } };
const rememberName = (name: string) => { try { localStorage.setItem(NAME_KEY, name); } catch { /* optional convenience */ } };

type Group = 'need' | 'go' | 'wait' | 'idea';
export type TodayItem = { action: Action; group: Group; rank: number; aimId?: string; goalId?: string; proposalId?: string; title: string; context: string; state: string; why: string; button: string };
const KINDS: Record<string, { group: Group; rank: number; state: string; why: string; button: string }> = {
  resolve_verdict_review: { group: 'need', rank: 0, state: '다시 확인 필요', why: '확인할 때 쓴 사실이 고쳐졌습니다. 그때의 판단이 아직 맞는지 정해 주세요.', button: '다시 확인하기' },
  resolve_aim_evaluation_review: { group: 'need', rank: 1, state: '다시 확인 필요', why: '목표를 이루었다고 본 근거가 바뀌었습니다. 그 판단이 아직 맞는지 정해 주세요.', button: '다시 확인하기' },
  start_repair_attempt: { group: 'need', rank: 2, state: '기준에 못 미침', why: '확인한 사람이 부족한 점을 남겼습니다. 보완해서 다시 해 주세요.', button: '부족한 점 보기' },
  decide_retry: { group: 'need', rank: 3, state: '실행 실패', why: '지난 실행이 실패했습니다. 다시 할지, 다른 방법을 쓸지 정해 주세요.', button: '다음 방법 고르기' },
  decide_reverification: { group: 'need', rank: 4, state: '판단하기 어려움', why: '남긴 내용만으로는 기준에 맞는지 알 수 없었습니다.', button: '이어서 확인하기' },
  start_retry_attempt: { group: 'need', rank: 5, state: '다시 할 일', why: '다시 하기로 정한 과제입니다.', button: '다시 시작하기' },
  start_reverification_attempt: { group: 'need', rank: 6, state: '다시 할 일', why: '다시 확인하기로 정한 과제입니다.', button: '다시 시작하기' },
  record_evidence: { group: 'need', rank: 7, state: '확인한 내용 필요', why: '실행이 끝났습니다. 무엇을 확인했는지 남겨 주세요.', button: '확인한 내용 적기' },
  begin_verification: { group: 'need', rank: 8, state: '실행 끝남 · 확인 전', why: '확인한 내용을 남겼습니다. 다른 사람이나 AI에게 확인을 받을 차례입니다.', button: '확인 단계로 넘기기' },
  submit_superseding_verdict: { group: 'need', rank: 9, state: '판단하기 어려움', why: '새로 확인한 내용이 있습니다. 다시 판단해 주세요.', button: '다시 판단하기' },
  record_additional_evidence: { group: 'need', rank: 9.5, state: '판단하기 어려움', why: '남긴 내용만으로는 기준에 맞는지 알 수 없었습니다. 확인한 내용을 보태 주세요.', button: '확인한 내용 보태기' },
  submit_verdict: { group: 'need', rank: 10, state: '확인 필요', why: '실행이 끝났습니다. 기준에 맞는지 확인해 주세요.', button: '결과 확인하기' },
  evaluate_aim: { group: 'need', rank: 11, state: '목표 확인 필요', why: '과제가 끝났습니다. 과제가 끝났다고 목표가 저절로 달성되지는 않습니다.', button: '목표 확인하기' },
  import_linked_evaluation: { group: 'need', rank: 12, state: '가져올 결과 있음', why: '연결된 프로젝트에서 이 목표를 이루었습니다.', button: '결과 가져오기' },
  complete_attempt: { group: 'go', rank: 20, state: '하는 중', why: '다 했으면 확인한 내용을 한 줄 남겨 주세요.', button: '다 했어요' },
  start_attempt: { group: 'go', rank: 21, state: '할 일', why: '다음 과제입니다.', button: '시작하기' },
  create_proposal: { group: 'go', rank: 22, state: '첫 할 일 필요', why: '목표에 다가가려면 무엇부터 해야 할까요?', button: '할 일 정하기' },
  accept_proposal: { group: 'idea', rank: 30, state: '아직 정하지 않음', why: '끝난 기준을 정하면 과제가 됩니다.', button: '과제로 만들기' },
  inspect_goal_dependency: { group: 'wait', rank: 40, state: '앞선 과제 기다림', why: '앞선 과제가 먼저 끝나야 합니다.', button: '무엇을 기다리는지 보기' },
  inspect_verdict_dependency: { group: 'wait', rank: 40, state: '앞선 확인 기다림', why: '앞선 과제의 확인 결과가 먼저 필요합니다.', button: '무엇을 기다리는지 보기' },
  clear_goal_hold: { group: 'wait', rank: 41, state: '잠시 멈춤', why: '잠시 멈춘 과제입니다.', button: '다시 진행하기' },
  resume_aim: { group: 'wait', rank: 42, state: '잠시 멈춤', why: '잠시 멈춘 목표입니다.', button: '다시 진행하기' },
};

// One item per task (the most urgent action), sorted by what needs a person first.
// A kind this screen does not know yet is still shown, with the dashboard's own words.
const kindOf = (kind: string) => kind === 'create_aim' ? undefined : KINDS[kind] ?? { group: 'need' as const, rank: 13, state: actionTitle(kind), why: actionExplanation(kind), button: '살펴보기' };
export function todayItems(data: Projection, actions: Action[], me = myName()): TodayItem[] {
  const best = new Map<string, TodayItem>();
  for (const action of actions) {
    const kind = kindOf(action.kind); if (!kind) continue;
    const scope = actionScope(data, action);
    const aim = data.aims.find(item => item.id === scope.aimId); if (!aim) continue;
    const goal = data.goals.find(item => item.id === scope.goalId);
    const proposal = data.proposals.find(item => item.id === scope.proposalId);
    const item: TodayItem = { action, ...kind, aimId: aim.id, goalId: goal?.id, proposalId: proposal?.id, title: goal?.target ?? (proposal ? proposalTitle(proposal.direction) : aim.description), context: goal || proposal ? aim.description : '' };
    const executor = data.attempts.filter(attempt => attempt.goal_id === goal?.id).at(-1)?.executor;
    if (['submit_verdict', 'submit_superseding_verdict'].includes(action.kind) && me && executor === me) Object.assign(item, { group: 'wait', rank: 43, state: '확인 기다리는 중', why: '직접 한 일이라서 다른 사람이나 AI가 확인해야 합니다.', button: '내용 보기' });
    if (action.kind === 'complete_attempt' && me && executor !== me) Object.assign(item, { group: 'wait', rank: 44, state: executor + ' · 하는 중', why: executor + '의 실행이 끝나기를 기다리고 있습니다.', button: '내용 보기' });
    if (action.kind === 'accept_proposal' && !data.goals.some(other => other.aim_id === aim.id && other.phase !== 'stopped')) Object.assign(item, { group: 'go', rank: 23, state: '첫 할 일' });
    // An Aim with approaches left may be judged now, but it need not be: work already under way comes first.
    if (action.kind === 'evaluate_aim' && data.proposals.some(other => other.aim_id === aim.id && (other.status === 'open' || other.status === 'proposed'))) Object.assign(item, { group: 'go', rank: 24, state: '목표 확인 가능', why: '과제가 끝났습니다. 목표를 이루었는지 확인하거나, 적어 둔 생각을 이어서 진행할 수 있습니다.' });
    const key = goal?.id ?? proposal?.id ?? aim.id;
    const known = best.get(key);
    if (!known || item.rank < known.rank) best.set(key, item);
  }
  return [...best.values()].sort((a, b) => a.rank - b.rank);
}

// Short state of a task for lists. The item says what to do; a task without one is finished, stopped, or waiting.
export function taskState(goal: Goal, data: Projection, item?: TodayItem): { label: string; tone: string } {
  if (goal.phase === 'stopped') return { label: '그만둠', tone: 'todo' };
  if (goal.phase === 'verified' && !item) return verificationVoided(goal, data) ? { label: '확인이 무효가 됨', tone: 'bad' } : { label: '검증됨', tone: 'ok' };
  if (item) return { label: item.state, tone: ['start_repair_attempt', 'decide_retry'].includes(item.action.kind) ? 'bad' : item.group === 'need' ? 'warn' : item.action.kind === 'complete_attempt' ? 'act' : 'todo' };
  if (data.aims.find(aim => aim.id === goal.aim_id)?.paused) return { label: '목표 멈춤', tone: 'todo' };
  return { label: goal.phase === 'committed' ? '할 일' : stateName(goal.phase), tone: 'todo' };
}
// Agents write long criteria; the first line stands for them until opened.
function LongText({ text }: { text: string }) {
  const value = text.trim(); const title = proposalTitle(value);
  return value === title || value.length <= 240 ? <p>{value}</p> : <details><summary>{title}</summary><p>{value}</p></details>;
}
const done = (goal: Goal) => goal.phase === 'verified' || goal.phase === 'stopped';

// Typed text survives leaving a form and coming back (this session only), so looking something up costs nothing.
const drafts = new Map<string, Record<string, string>>();
function Draft({ id, children }: { id: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const saved = drafts.get(id);
    if (saved) box.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input[name]:not([type=checkbox]),textarea[name]').forEach(field => { if (saved[field.name] !== undefined) field.value = saved[field.name]; });
  }, [id]);
  return <div ref={box} onInput={event => { const field = event.target as HTMLInputElement; if (field.name && field.type !== 'checkbox') drafts.set(id, { ...drafts.get(id), [field.name]: field.value }); }}>{children}</div>;
}
const NameField = () => <Field name="actor" label="내 이름" remember="executor" />;

type Shared = { data: Projection; busy: boolean; runSteps: RunSteps; draft: (id: string) => string };

function NewAim({ busy, runSteps, draft, onDone, onCancel }: Shared & { onDone: (aimId: string) => void; onCancel?: () => void }) {
  const id = draft('new-aim');
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = event.currentTarget;
    const name = input(form, 'actor'); const first = input(form, 'first');
    const steps: Step[] = [
      { command: 'aim-create', args: [input(form, 'title')] },
      { command: 'proposal-create', args: ids => [ids[0], input(form, 'criteria')] },
      { command: 'proposal-close', args: ids => [ids[1], '--kind', 'criteria', '--actor', name, '--reason', '목표를 만들면서 정한 달성 기준'] },
      ...(first ? [{ command: 'proposal-create', args: (ids: string[]) => [ids[0], first] }] : []),
    ];
    const result = await runSteps(steps, '목표를 만들었습니다.');
    if (!result.ids[0]) return;
    rememberName(name); drafts.delete(id); onDone(result.ids[0]);
  };
  return <section><h1>무엇을 이루고 싶으세요?</h1><Draft id={id}><form className="simple-form" onSubmit={save}>
    <Field name="title" label="목표" autoFocus />
    <Field name="criteria" label="무엇을 보면 이루었다고 알 수 있나요?" hint="눈으로 확인할 수 있는 결과를 적어 주세요. 나중에 바꿀 수 있습니다." />
    <Field name="first" label="처음 할 일" optional />
    <NameField />
    <div className="simple-acts"><button className="go" disabled={busy}>목표 만들기</button>{onCancel && <button type="button" className="alt" onClick={onCancel}>취소</button>}</div>
  </form></Draft></section>;
}

// A task needs a Contract. The two answers a person can give at once are asked for; the rest may be left blank.
function TaskForm({ aimId, proposal, busy, runSteps, draft, onSelect, onCancel }: Shared & { aimId: string; proposal?: Projection['proposals'][number]; onSelect: (value: Selection) => void; onCancel?: () => void }) {
  const id = draft('task:' + (proposal?.id ?? aimId));
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = event.currentTarget;
    const title = input(form, 'title');
    const accept = (proposalId: string) => [proposalId, '--target', title, '--responsibility', 'produce', '--scope', input(form, 'scope') || title, '--criterion', input(form, 'criterion'), '--verification', input(form, 'verification') || '끝난 기준에 적은 결과를 직접 보고 확인한다.', '--key', 'ui-' + proposalId + '-' + Date.now()];
    const steps: Step[] = proposal ? [{ command: 'goal-accept', args: accept(proposal.id) }] : [{ command: 'proposal-create', args: [aimId, title] }, { command: 'goal-accept', args: ids => accept(ids[0]) }];
    const result = await runSteps(steps, '과제를 만들었습니다.');
    if (result.ok) { drafts.delete(id); onSelect({ kind: 'goal', id: result.ids.at(-1)! }); }
    else if (!proposal && result.ids[0]) { drafts.set(draft('task:' + result.ids[0]), drafts.get(id) ?? {}); drafts.delete(id); onSelect({ kind: 'proposal', id: result.ids[0] }); }
  };
  return <Draft id={id}><form className="simple-form" onSubmit={save}>
    <Field name="title" label="할 일" defaultValue={proposal ? proposalTitle(proposal.direction) : ''} autoFocus={!proposal} />
    <Field name="criterion" label="무엇을 보면 끝난 것을 알 수 있나요?" multiline />
    <details className="simple-more"><summary>범위와 확인 방법 적기 (선택)</summary>
      <Field name="scope" label="어디까지 하나요?" optional multiline hint="비워 두면 할 일에 적은 내용이 범위가 됩니다." />
      <Field name="verification" label="어떻게 확인하나요?" optional multiline hint="비워 두면 '끝난 기준에 적은 결과를 직접 보고 확인한다.'로 기록됩니다." />
    </details>
    <div className="simple-acts"><button className="go" disabled={busy}>과제 만들기</button>{onCancel && <button type="button" className="alt" onClick={onCancel}>취소</button>}</div>
  </form></Draft>;
}

function StartForm({ goal, busy, runSteps, draft }: Shared & { goal: Goal }) {
  const id = draft('start:' + goal.id);
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = event.currentTarget; const name = input(form, 'actor');
    const result = await runSteps([{ command: 'attempt-start', args: [goal.id, String(goal.current_contract_version), name, input(form, 'operation')] }], '과제를 시작했습니다.');
    if (result.ok) { rememberName(name); drafts.delete(id); }
  };
  return <Draft id={id}><form className="simple-form" onSubmit={save}><Field name="operation" label="이번에 할 일" defaultValue={goal.target} /><NameField /><div className="simple-acts"><button className="go" disabled={busy}>시작하기</button></div></form></Draft>;
}

// Finishing leaves up to three records (result, observation, start of verification). When the run is already recorded,
// only the remaining ones are made.
function FinishForm({ goal, attemptId, running, data, busy, runSteps, draft }: Shared & { goal: Goal; attemptId: string; running: boolean }) {
  const [files, setFiles] = useState<string[]>([]);
  const id = draft('finish:' + attemptId);
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = event.currentTarget;
    const failed = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'failed';
    const name = input(form, 'actor'); const saw = input(form, 'observation');
    const attached = files.flatMap(file => ['--attach', file]);
    const steps: Step[] = failed
      ? [{ command: 'attempt-complete', args: [attemptId, 'failed'] }, { command: 'evidence-record', args: [attemptId, name, '실패 원인: ' + saw, ...attached] }]
      : [...(running ? [{ command: 'attempt-complete', args: [attemptId, 'succeeded'] }] : []), { command: 'evidence-record', args: [attemptId, name, saw, ...attached] }, { command: 'verification-begin', args: [goal.id, attemptId] }];
    const result = await runSteps(steps, failed ? '실패한 이유를 기록했습니다.' : '확인한 내용을 기록했습니다. 이제 다른 사람이나 AI의 확인이 필요합니다.');
    if (result.ok) { rememberName(name); drafts.delete(id); }
  };
  return <Draft id={id}><form className="simple-form" onSubmit={save}>
    <Field name="observation" label="무엇을 확인했나요?" multiline hint="직접 본 결과를 적어 주세요. 잘 안 됐다면 무엇이 문제였는지 적습니다." />
    <NameField />
    <details className="simple-more"><summary>파일 붙이기 (선택)</summary><AttachmentPicker files={files} onChange={setFiles} projectRoot={data.project_root ?? null} /></details>
    <div className="simple-acts"><button className="go" disabled={busy}>다 했어요</button>{running && <button className="alt" value="failed" disabled={busy}>잘 안 됐어요</button>}</div>
    <p className="simple-sub">‘다 했어요’를 누르면 확인 단계로 넘어가고, 그 뒤에는 끝난 기준을 바꿀 수 없습니다.</p>
  </form></Draft>;
}

function StopForms({ kind, id, paused, busy, runSteps, draft, onDone }: Shared & { onDone?: () => void; kind: 'aim' | 'goal'; id: string; paused: boolean }) {
  const name = kind === 'aim' ? '목표' : '과제';
  const form = (what: 'hold' | 'quit') => {
    const key = draft(what + ':' + id);
    const save = async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault(); const target = event.currentTarget; const actor = input(target, 'actor'); const reason = input(target, 'reason');
      const command = kind === 'aim' ? (what === 'hold' ? 'aim-pause' : 'aim-abandon') : what === 'hold' ? 'goal-hold-add' : 'goal-stop';
      const result = await runSteps([{ command, args: command === 'aim-pause' ? [id, actor, reason] : [id, '--actor', actor, '--reason', reason] }], what === 'hold' ? name + '를 잠시 멈췄습니다.' : name + '를 그만두었습니다. 기록은 남아 있습니다.');
      if (result.ok) { rememberName(actor); drafts.delete(key); onDone?.(); }
    };
    return <details className="simple-more"><summary>{what === 'hold' ? '잠시 멈추기' : '그만두기'}</summary><p className="simple-sub">{what === 'hold' ? '언제든 다시 진행할 수 있습니다. 이미 진행 중인 실행은 멈추지 않습니다.' : '되돌릴 수 없습니다. 지금까지의 기록은 그대로 남습니다.'}</p><Draft id={key}><form className="simple-form" onSubmit={save}><Field name="reason" label="이유" /><NameField /><div className="simple-acts"><button className="alt" disabled={busy}>{name} {what === 'hold' ? '잠시 멈추기' : '그만두기'}</button></div></form></Draft></details>;
  };
  return <>{!paused && form('hold')}{form('quit')}</>;
}

function TaskRecords({ goal, data }: { goal: Goal; data: Projection }) {
  const attempts = data.attempts.filter(item => item.goal_id === goal.id);
  if (!attempts.length) return null;
  return <details className="simple-more"><summary>지난 기록 {attempts.length}번</summary><ol className="simple-history">{attempts.map(attempt => <li key={attempt.id}>
    <b>{attempt.operation}</b><span className="simple-sub">{attempt.executor} · {stateName(attempt.outcome)}</span>
    {data.evidence.filter(item => item.attempt_id === attempt.id).map(item => { const fixed = data.evidence_corrections?.find(record => record.corrected_evidence_id === item.id); return <div key={item.id}><small>확인한 내용 · {item.actor}</small><p className={fixed ? 'was' : ''}>{item.observation}</p>{fixed && <p>고친 내용: {fixed.observation}</p>}{item.attachments?.length ? <AttachmentList items={item.attachments} /> : null}</div>; })}
    {data.verdicts.filter(item => item.attempt_id === attempt.id).map(item => <div key={item.id}><small>판단 · {item.verifier_actor_id}{item.validity === 'invalidated' ? ' · 무효' : item.validity === 'under_review' ? ' · 다시 확인 중' : ''}</small><p><b>{verdictResult(item.result)}</b>{item.reason ? '\n' + item.reason : ''}</p></div>)}
  </li>)}</ol></details>;
}

type ViewProps = Omit<Shared, 'draft'> & { actions: Action[]; selection: Selection; composing: boolean; submit: Submit; run: Run; onRetry: RetryHandler; onSelect: (value: Selection) => void; onCompose: (open: boolean) => void; onOpenRecords: (value: Selection) => void; onOpenView: (view: 'inbox' | 'reviews') => void };

function Panel({ item, goal, next, shared, props }: { item?: TodayItem; goal?: Goal; next?: TodayItem; shared: Shared; props: ViewProps }) {
  const { data, busy } = shared; const { onSelect, onOpenRecords } = props;
  const action = item?.action; const proposal = data.proposals.find(entry => entry.id === item?.proposalId);
  const attempt = data.attempts.filter(entry => entry.goal_id === goal?.id).at(-1);
  const state = goal ? taskState(goal, data, item) : { label: item?.state ?? '', tone: item?.group === 'need' ? 'warn' : 'todo' };
  const others = item?.action.kind === 'complete_attempt' && item.group === 'wait';
  const finish = goal && attempt && <FinishForm key={attempt.id + attempt.outcome} goal={goal} attemptId={attempt.id} running={attempt.outcome === 'running'} {...shared} />;
  const form = !item || !action ? null
    : action.kind === 'start_attempt' && goal ? <StartForm key={goal.id} goal={goal} {...shared} />
    : action.kind === 'complete_attempt' ? (others ? <details className="simple-more"><summary>결과를 대신 기록하기</summary>{finish}</details> : finish)
    : action.kind === 'record_evidence' && finish ? finish
    : action.kind === 'accept_proposal' && proposal ? <TaskForm key={proposal.id} aimId={item.aimId!} proposal={proposal} {...shared} onSelect={onSelect} />
    : action.kind === 'create_proposal' ? <TaskForm key={item.aimId} aimId={item.aimId!} {...shared} onSelect={onSelect} />
    : action.kind === 'decide_retry' && goal ? <FailureChoices goal={goal} action={action} busy={busy} onSelect={onOpenRecords} onRetry={props.onRetry} />
    : action.kind === 'clear_goal_hold' || action.kind === 'begin_verification' ? <div className="simple-acts"><button type="button" className="go" disabled={busy} onClick={() => void props.run(action.kind === 'clear_goal_hold' ? 'goal-hold-clear' : 'verification-begin', action.kind === 'clear_goal_hold' ? [action.subject.id] : [goal!.id, attempt!.id])}>{item.button}</button></div>
    : <Draft key={action.kind + action.command_argv.join(' ')} id={shared.draft(action.kind + ':' + action.command_argv.slice(3).join(' '))}><div className="simple-form"><ActionForm action={action} data={data} busy={busy} submit={props.submit} run={props.run} /></div></Draft>;
  const judging = action && ['submit_verdict', 'submit_superseding_verdict'].includes(action.kind);
  return <section className="simple-now" aria-label="지금 할 일">
    <p className={'simple-state ' + state.tone}>{state.label}</p>
    <h2>{goal?.target ?? (action?.kind === 'create_proposal' ? '처음 할 일 정하기' : action?.kind === 'evaluate_aim' ? '목표를 이루었나요?' : item?.title)}</h2>
    {item && <p>{item.why}</p>}
    {goal && <div className="simple-criterion"><small>끝난 기준</small><LongText text={String(goal.contract.success_criterion ?? '')} /></div>}
    {goal?.phase === 'stopped' && <p>그만둔 이유: {goal.stop_reason ?? '기록 없음'}</p>}
    {goal?.held && goal.hold_reason && <p>멈춘 이유: {goal.hold_reason}</p>}
    {goal && !item && verificationVoided(goal, data) && <p>이 과제를 확인한 판단이 무효가 되었습니다. 빠진 부분은 새 과제로 추가해 이어 가세요.</p>}
    {judging && goal && <>{data.evidence.filter(entry => entry.attempt_id === attempt?.id).slice(-1).map(entry => <div className="simple-criterion" key={entry.id}><small>확인한 내용 · {entry.actor}</small><LongText text={entry.observation} /></div>)}<p className="simple-sub">AI에게 맡기려면 이 프로젝트에서 일하는 AI에게 “{goal.id} 과제를 확인해 줘”라고 요청하세요. 이 일을 한 AI가 아닌 다른 AI가 확인해야 합니다.</p></>}
    {judging && item?.group === 'wait' ? <details className="simple-more"><summary>다른 사람의 판단 기록하기</summary>{form}</details> : form}
    {goal && !item && next && <div className="simple-acts"><button type="button" className="go" onClick={() => onSelect(itemSelection(next))}>다음: {next.goalId || next.proposalId ? next.title : next.button}</button></div>}
    {goal && <TaskRecords goal={goal} data={data} />}
    {goal && !done(goal) && <details className="simple-more"><summary>과제 멈추기와 그만두기</summary><StopForms key={goal.id} kind="goal" id={goal.id} paused={goal.held} {...shared} /></details>}
    {goal && <button type="button" className="lnk" onClick={() => onOpenRecords({ kind: 'goal', id: goal.id })}>기준 바꾸기, 사실 고치기, 연결은 대시보드에서 하기</button>}
    {action && !goal && !proposal && action.kind !== 'create_proposal' && <p className="simple-sub">{actionExplanation(action.kind)}</p>}
  </section>;
}

function Row({ title, sub, state, tone, current, onClick }: { title: string; sub?: string; state?: string; tone?: string; current?: boolean; onClick: () => void }) {
  return <button type="button" className="simple-row" aria-current={current ? 'true' : undefined} onClick={onClick}><span><strong>{title}</strong>{sub && <small>{sub}</small>}</span>{state && <em className={'simple-state ' + (tone ?? 'todo')}>{state}</em>}</button>;
}
const itemTone = (item: TodayItem) => ['start_repair_attempt', 'decide_retry'].includes(item.action.kind) ? 'bad' : item.group === 'need' ? 'warn' : item.group === 'go' && item.action.kind === 'complete_attempt' ? 'act' : 'todo';
const itemSelection = (item: TodayItem): Selection => item.goalId ? { kind: 'goal', id: item.goalId } : item.proposalId ? { kind: 'proposal', id: item.proposalId } : { kind: 'aim', id: item.aimId! };

function ItemList({ title, items, limit = 3, onSelect }: { title: string; items: TodayItem[]; limit?: number; onSelect: (value: Selection) => void }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, limit);
  return <section className="simple-sec" aria-label={title}><h2>{title}{items.length > limit ? ' ' + items.length + '개' : ''}</h2>{shown.map(item => <Row key={item.goalId ?? item.proposalId ?? item.aimId} title={item.title} sub={item.context} state={item.state} tone={itemTone(item)} onClick={() => onSelect(itemSelection(item))} />)}{items.length > shown.length && <button type="button" className="lnk" onClick={() => setAll(true)}>{items.length - shown.length}개 더 보기</button>}</section>;
}

function Today({ items, onSelect, onCompose }: { items: TodayItem[]; onSelect: (value: Selection) => void; onCompose: (open: boolean) => void }) {
  const hero = items.find(item => item.group === 'need' || item.group === 'go');
  const rest = items.filter(item => item !== hero);
  // One next task per Aim is enough to pick from; the Aim page lists the others.
  const seen = new Set(hero?.group === 'go' ? [hero.aimId] : []);
  const go = rest.filter(item => item.group === 'go' && !seen.has(item.aimId) && seen.add(item.aimId));
  return <><h1>{hero ? '지금 할 일' : '지금 바로 할 일이 없습니다'}</h1>
    {hero ? <section className={'simple-hero ' + itemTone(hero)} aria-label="먼저 할 일"><p>{hero.context || '목표'}</p><h2>{hero.title}</h2><p><b>{hero.state}.</b> {hero.why}</p><button type="button" onClick={() => onSelect(itemSelection(hero))}>{hero.button}</button></section>
      : <><p className="simple-sub">목표를 새로 만들거나, 왼쪽에서 목표를 골라 과제를 추가해 주세요.</p><div className="simple-acts"><button type="button" className="go" onClick={() => onCompose(true)}>새 목표 만들기</button></div></>}
    <ItemList title="내 확인이 필요한 일" items={rest.filter(item => item.group === 'need')} onSelect={onSelect} />
    <ItemList title="이어서 할 일" items={go} onSelect={onSelect} />
    <ItemList title="기다리는 일" items={rest.filter(item => item.group === 'wait')} onSelect={onSelect} />
    <ItemList title="아직 정하지 않은 생각" items={rest.filter(item => item.group === 'idea')} limit={2} onSelect={onSelect} /></>;
}

function AimPage({ aim, items, shared, props }: { aim: Aim; items: TodayItem[]; shared: Shared; props: ViewProps }) {
  const { data, busy } = shared; const { selection, onSelect, onOpenRecords } = props;
  const [adding, setAdding] = useState(false);
  useEffect(() => { setAdding(false); }, [aim.id, selection?.id]);
  const goals = data.goals.filter(goal => goal.aim_id === aim.id);
  const mine = items.filter(item => item.aimId === aim.id);
  const chosenGoal = selection?.kind === 'goal' ? selection.id : selection?.kind === 'attempt' ? data.attempts.find(item => item.id === selection.id)?.goal_id : undefined;
  const chosen = chosenGoal ? mine.find(item => item.goalId === chosenGoal) : selection?.kind === 'proposal' ? mine.find(item => item.proposalId === selection.id) : mine.find(item => item.group !== 'idea') ?? (goals.some(goal => !done(goal)) ? undefined : mine[0]);
  const goal = goals.find(item => item.id === (chosenGoal ?? chosen?.goalId));
  const criteria = data.proposals.filter(item => item.aim_id === aim.id && isCriteria(item) && !isReplacedCriteria(item));
  const ideas = data.proposals.filter(item => item.aim_id === aim.id && (item.status === 'open' || item.status === 'proposed'));
  const parent = data.aims.find(item => item.id === aim.parent_aim_id); const children = data.aims.filter(item => item.parent_aim_id === aim.id);
  const evaluations = data.aim_evaluations.filter(item => item.aim_id === aim.id);
  const open = goals.filter(item => !done(item)); const finished = goals.filter(done);
  const live = aim.phase === 'open';
  const taskRow = (entry: Goal) => { const state = taskState(entry, data, mine.find(item => item.goalId === entry.id)); return <Row key={entry.id} title={entry.target} state={state.label} tone={state.tone} current={entry.id === goal?.id} onClick={() => onSelect({ kind: 'goal', id: entry.id })} />; };
  const readProposal = selection?.kind === 'proposal' && !chosen ? data.proposals.find(item => item.id === selection.id) : undefined;
  return <>
    {parent && <button type="button" className="lnk" onClick={() => onSelect({ kind: 'aim', id: parent.id })}>상위 목표: {parent.description}</button>}
    <h1>{aim.description}</h1>
    <p className="simple-sub">{live ? (aim.paused ? '잠시 멈춤 · ' : '') + (goals.length ? '과제 ' + goals.length + '개 가운데 ' + finished.filter(item => item.phase === 'verified').length + '개 검증됨' : '아직 과제가 없습니다') : aim.phase === 'achieved' ? '이룬 목표입니다.' : '그만둔 목표입니다. 이유: ' + (aim.abandon_reason ?? '기록 없음')}</p>
    {criteria.length > 0 && <div className="simple-criterion"><small>이루었다고 볼 기준</small>{criteria.map(item => <LongText key={item.id} text={item.direction} />)}</div>}
    {evaluations.length > 0 && <div className="simple-criterion"><small>목표에 대한 판단</small>{evaluations.map(item => <p key={item.id}>{item.conclusion} <span className="simple-sub">{item.evaluator_actor_id}{item.validity === 'invalidated' ? ' · 무효' : item.validity === 'under_review' ? ' · 다시 확인 중' : ''}</span></p>)}</div>}
    {readProposal && <section className="simple-now"><p className="simple-state todo">{readProposal.accepted_goal_id ? '과제로 만든 생각' : isCriteria(readProposal) ? '달성 기준' : '닫은 생각'}</p><p className="simple-text">{readProposal.direction}</p></section>}
    {(goal || chosen) && <Panel key={goal?.id ?? chosen?.proposalId ?? aim.id} item={chosen} goal={goal} next={mine.find(item => item.group !== 'idea')} shared={shared} props={props} />}
    <section className="simple-sec" aria-label="과제"><h2>과제</h2>{open.map(taskRow)}      {finished.length > 0 && <details className="simple-more" open={!open.length && finished.length <= 5}><summary>끝난 과제 {finished.length}개</summary>{finished.map(taskRow)}</details>}
      {live && chosen?.action.kind !== 'create_proposal' && (adding ? <div className="simple-now"><h3>새 과제</h3><TaskForm aimId={aim.id} {...shared} onSelect={onSelect} onCancel={() => setAdding(false)} /></div> : <button type="button" className="lnk" onClick={() => setAdding(true)}>과제 추가</button>)}</section>
    {children.length > 0 && <section className="simple-sec" aria-label="하위 목표"><h2>하위 목표</h2>{children.map(item => <Row key={item.id} title={item.description} state={item.paused && item.phase === 'open' ? '잠시 멈춤' : stateName(item.phase)} tone={item.phase === 'achieved' ? 'ok' : 'todo'} onClick={() => onSelect({ kind: 'aim', id: item.id })} />)}</section>}
    <section className="simple-sec"><h2>더 보기</h2>
      {(live || ideas.length > 0) && <details className="simple-more"><summary>{ideas.length ? '나중에 해 볼 생각 ' + ideas.length + '개' : '나중에 해 볼 생각 적기'}</summary>{ideas.map(item => <Row key={item.id} title={proposalTitle(item.direction)} state={live ? '과제로 만들기' : undefined} tone="act" onClick={() => onSelect({ kind: 'proposal', id: item.id })} />)}{live && <IdeaForm aimId={aim.id} {...shared} />}</details>}
      {live && <details className="simple-more"><summary>목표 멈추기와 그만두기</summary><StopForms key={aim.id} kind="aim" id={aim.id} paused={aim.paused} {...shared} onDone={() => onSelect({ kind: 'aim', id: aim.id })} /></details>}
      <button type="button" className="lnk" disabled={busy} onClick={() => onOpenRecords({ kind: 'aim', id: aim.id })}>대시보드에서 전체 기록과 구조 보기</button></section>
  </>;
}

function IdeaForm({ aimId, busy, runSteps, draft }: Shared & { aimId: string }) {
  const id = draft('idea:' + aimId);
  const save = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const form = event.currentTarget; const result = await runSteps([{ command: 'proposal-create', args: [aimId, input(form, 'idea')] }], '적어 두었습니다.'); if (result.ok) { drafts.delete(id); form.reset(); } };
  return <Draft id={id}><form className="simple-form" onSubmit={save}><Field name="idea" label="새로 떠오른 생각" /><div className="simple-acts"><button className="alt" disabled={busy}>적어 두기</button></div></form></Draft>;
}

export function SimpleView(props: ViewProps) {
  const { data, actions, selection, composing, busy, runSteps, onSelect, onCompose } = props;
  const items = useMemo(() => todayItems(data, actions), [data, actions]);
  const main = useRef<HTMLDivElement>(null);
  const reviews = actions.filter(action => action.kind.startsWith('resolve_')).length;
  const shared: Shared = { data, busy, runSteps, draft: id => (data.project_root ?? '') + '|' + id };
  const aimOfGoal = (id?: string) => data.goals.find(item => item.id === id)?.aim_id;
  const aimId = !selection ? undefined : selection.kind === 'aim' ? selection.id : selection.kind === 'goal' ? aimOfGoal(selection.id) : selection.kind === 'attempt' ? aimOfGoal(data.attempts.find(item => item.id === selection.id)?.goal_id) : data.proposals.find(item => item.id === selection.id)?.aim_id;
  const aim = data.aims.find(item => item.id === aimId);
  useEffect(() => { main.current?.scrollTo?.({ top: 0 }); }, [selection?.id, composing]);
  const writing = composing || !data.aims.length;
  // The path from the chosen Aim up to its root stays open in the list.
  const path = new Set<string>(); for (let cursor = aim; cursor && !path.has(cursor.id); cursor = data.aims.find(item => item.id === cursor?.parent_aim_id)) path.add(cursor.id);
  const openAims = data.aims.filter(item => item.phase === 'open'); const closed = data.aims.filter(item => item.phase !== 'open');
  // A folded Aim also speaks for the Aims under it.
  const under = (id: string, found = new Set<string>()): Set<string> => { if (!found.has(id)) { found.add(id); data.aims.filter(item => item.parent_aim_id === id).forEach(item => under(item.id, found)); } return found; };
  const aimButton = (item: Aim, depth: number): React.ReactNode => { const scope = under(item.id); const waiting = items.filter(entry => scope.has(entry.aimId ?? '') && entry.group === 'need').length; const left = data.goals.filter(goal => scope.has(goal.aim_id) && !done(goal)).length; return <React.Fragment key={item.id}><button type="button" style={{ paddingInlineStart: 10 + depth * 16 }} aria-current={!writing && aim?.id === item.id ? 'page' : undefined} title={item.description} onClick={() => onSelect({ kind: 'aim', id: item.id })}><span>{item.description}</span><small>{item.phase === 'achieved' ? '이룬 목표' : item.phase === 'abandoned' ? '그만둔 목표' : item.paused ? '잠시 멈춤' : waiting ? '확인할 일 ' + waiting + '개' : left ? '남은 과제 ' + left + '개' : '남은 과제 없음'}</small></button>{path.has(item.id) && item.phase === 'open' && openAims.filter(child => child.parent_aim_id === item.id).map(child => aimButton(child, depth + 1))}</React.Fragment>; };
  const roots = openAims.filter(item => !item.parent_aim_id || !openAims.some(other => other.id === item.parent_aim_id));
  return <div className="simple">
    <nav aria-label="목표">
      <button type="button" aria-current={!writing && !aim ? 'page' : undefined} onClick={() => onSelect(null)}>지금 할 일</button>
      {roots.length > 0 && <h2>진행 중인 목표</h2>}{roots.map(item => aimButton(item, 0))}
      <button type="button" className="new" onClick={() => onCompose(true)}>새 목표</button>
      {closed.length > 0 && <details><summary>끝난 목표 {closed.length}개</summary>{closed.map(item => aimButton(item, 0))}</details>}
      <div className="simple-all"><button type="button" onClick={() => props.onOpenView('inbox')}>전체 작업함{actions.length ? ' (' + actions.length + ')' : ''}</button><button type="button" onClick={() => props.onOpenView('reviews')}>검토함{reviews ? ' (' + reviews + ')' : ''}</button></div>
    </nav>
    <div className="simple-main" ref={main}><div className="simple-width">
      {writing ? <NewAim {...shared} onDone={id => onSelect({ kind: 'aim', id })} onCancel={data.aims.length ? () => onCompose(false) : undefined} />
        : aim ? <AimPage aim={aim} items={items} shared={shared} props={props} /> : <Today items={items} onSelect={onSelect} onCompose={onCompose} />}
    </div></div>
  </div>;
}
