import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const empty = { aims: [], proposals: [], goals: [], attempts: [], evidence: [], verdicts: [], aim_evaluations: [], schema_version: 19, nodes: [], edges: [] };
const answers: Record<string, unknown> = {
  workspaces: { workspaces: [{ id: 'w', name: '새 프로젝트', database: 'journal.sqlite3' }] },
  ui_projection: empty,
  next_actions: { actions: [{ kind: 'create_aim', summary: '', subject: { id: 'workspace', kind: 'workspace' }, command_argv: ['goal-loop', 'aim-create', '<description>'] }] },
  reviews: { under_review_verdicts: [], under_review_aim_evaluations: [], impact_reviews: [] },
  admission: {}, runtime_requests: { requests: [] }, activity: [], ao_status: { ao_requests: [] },
};
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: async (command: string) => answers[command] }));
const { Workspace } = await import('./Workspace');

describe('an empty project (goal-180)', () => {
  afterEach(() => { cleanup(); localStorage.clear(); });

  it('shows one waiting action in both places, and both open the Aim form', async () => {
    render(<Workspace />);
    const inbox = await screen.findByRole('button', { name: '전체 작업함 (1)' });
    const summary = screen.getByRole('region', { name: '지금 할 일 요약' });
    expect(summary.querySelector('.next-summary-heading span')?.textContent).toBe('1');
    fireEvent.click(summary.querySelector('.next-summary-item')!);
    expect(await screen.findByLabelText('이루고 싶은 변화')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    fireEvent.click(inbox);
    expect(screen.queryByLabelText('이루고 싶은 변화')).toBeNull();
    fireEvent.click(document.querySelector('.work-inbox .next-summary-item')!);
    expect(await screen.findByLabelText('이루고 싶은 변화')).toBeTruthy();
  });
});
