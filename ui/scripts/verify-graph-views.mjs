// Read-only reproduction of a real journal projection in the built UI.
// PLAYWRIGHT_MODULE: absolute path to an existing playwright(-core)/index.mjs.
// node ui/scripts/verify-graph-views.mjs projection.json output-directory
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const [projectionFile, outputDirectory] = process.argv.slice(2);
if (!projectionFile || !outputDirectory || !process.env.PLAYWRIGHT_MODULE) throw new Error('Supply projection, output directory and PLAYWRIGHT_MODULE.');
const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const output = resolve(outputDirectory); await mkdir(output, { recursive: true });
const projection = JSON.parse((await readFile(projectionFile, 'utf8')).replace(/^\uFEFF/, ''));
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const server = createServer(async (req, res) => {
  try {
    if (req.url === '/ui-projection.json') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(projection)); return; }
    const path = resolve(dist, '.' + (req.url === '/' ? '/index.html' : req.url.split('?')[0]));
    if (!path.startsWith(dist + '/') && !path.startsWith(dist + '\\')) { res.writeHead(403).end(); return; }
    res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' })[extname(path)] ?? 'application/octet-stream');
    res.end(await readFile(path));
  } catch { res.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const choice = page.getByRole('combobox', { name: '보기 방식' });
  const node = id => page.locator(`.react-flow__node[data-id="${id}"]`);
  await node(projection.aims[0].id).waitFor();
  const observations = { source: resolve(projectionFile), project: projection.project_root, views: {} };
  const positions = () => page.locator('.react-flow__node').evaluateAll(nodes => Object.fromEntries(nodes.map(n => {
    const [, x, y] = n.style.transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px/) ?? [];
    return [n.dataset.id, { x: Number(x), y: Number(y) }];
  })));
  const stable = async () => { await page.waitForTimeout(350); };
  for (const view of ['list', 'columns', 'current']) {
    await choice.selectOption(view); await stable();
    if (view === 'current') await page.getByRole('checkbox', { name: '접근안 표시' }).check();
    await page.getByRole('button', { name: '전체 보기', exact: true }).click(); await stable();
    const all = await positions(); let overlaps = 0;
    const boxes = await page.locator('.react-flow__node').evaluateAll(ns => ns.map(n => { const b = n.getBoundingClientRect(); return { id: n.dataset.id, x: b.x, y: b.y, w: b.width, h: b.height }; }));
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => { if (a.x < b.x + b.w - 1 && a.x + a.w > b.x + 1 && a.y < b.y + b.h - 1 && a.y + a.h > b.y + 1) overlaps++; }));
    assert.equal(overlaps, 0, `${view}: overlapping cards`);
    observations.views[view] = { nodes: Object.keys(all).length, overlaps, positions: all };
    await page.screenshot({ path: resolve(output, `${view}.png`) });
  }
  const currentGoals = await page.locator('.react-flow__node[data-id^="goal-"]').count();
  assert.equal(currentGoals, projection.goals.filter(g => !['verified', 'stopped'].includes(g.phase)).length);
  const openCount = projection.proposals.filter(p => p.status === 'open').length;
  assert.equal(await page.locator('.react-flow__node[data-id^="proposal-"]').count(), openCount);
  const summary = page.locator('.current-summary').first();
  if (await summary.count()) {
    await summary.click(); await stable();
    assert.ok(await page.locator('.react-flow__node[data-id^="goal-"]').count() > currentGoals);
    await summary.click(); await stable();
  }
  await choice.selectOption('columns'); await stable();
  const relation = await positions();
  for (const edge of projection.edges.filter(e => e.kind === 'follows')) assert.ok(relation[edge.source].x < relation[edge.target].x, edge.id);
  // Choose a real Goal, retain its inspector through switches, and copy the graph.
  const selected = projection.goals.find(g => !['verified', 'stopped'].includes(g.phase)) ?? projection.goals[0];
  await page.getByRole('button', { name: '전체 보기', exact: true }).click(); await stable();
  await node(selected.id).click({ force: true });
  await page.getByRole('button', { name: '현재 배치를 사용자 배치로 복사' }).click(); await stable();
  assert.equal(await choice.inputValue(), 'manual');
  await page.getByRole('button', { name: '위치 저장', exact: true }).click();
  const initial = (await positions())[selected.id];
  const drag = async () => {
    const box = await node(selected.id).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2 + 40, { steps: 10 }); await page.mouse.up(); await stable();
  };
  await drag();
  assert.notDeepEqual((await positions())[selected.id], initial);
  await page.getByRole('button', { name: '변경 취소' }).click(); await stable();
  assert.deepEqual((await positions())[selected.id], initial);
  await drag(); await page.getByRole('button', { name: '위치 저장', exact: true }).click(); await stable();
  const saved = (await positions())[selected.id];
  await page.screenshot({ path: resolve(output, 'manual.png') });
  // Distinct viewport, then switch away and back. The actual transform must return.
  const pane = await page.locator('.react-flow__pane').boundingBox();
  await page.mouse.move(pane.x + 20, pane.y + 20); await page.mouse.down();
  await page.mouse.move(pane.x + 70, pane.y + 60, { steps: 6 }); await page.mouse.up(); await stable();
  const viewport = await page.locator('.react-flow__viewport').getAttribute('style');
  await choice.selectOption('list'); await stable(); await choice.selectOption('manual'); await stable();
  assert.equal(await page.locator('.react-flow__viewport').getAttribute('style'), viewport);
  assert.ok((await page.locator('.inspector').innerText()).includes(selected.target));
  await page.reload(); await node(selected.id).waitFor(); await stable();
  assert.equal(await choice.inputValue(), 'manual');
  assert.deepEqual((await positions())[selected.id], saved);
  // Reproduce a projection reload with a newly arrived card, never touching the real journal.
  projection.goals.push({ ...selected, id: 'goal-99999', target: '새 항목 시험' });
  projection.nodes.push({ ...projection.nodes.find(n => n.id === selected.id), id: 'goal-99999', label: '새 항목 시험' });
  await page.getByRole('button', { name: '새로고침', exact: true }).click(); await node('goal-99999').waitFor(); await stable();
  assert.deepEqual((await positions())[selected.id], saved);
  assert.ok((await node('goal-99999').getAttribute('class')).includes('new-layout-node'));
  observations.views.manual = { movedGoal: selected.id, before: initial, saved, restored: true, cancelRestored: true, viewportRestored: true, newNodePreservedPositions: true };
  observations.errors = errors;
  assert.deepEqual(errors, []);
  await writeFile(resolve(output, 'observations.json'), JSON.stringify(observations, null, 2));
  console.log(JSON.stringify({ output, views: Object.fromEntries(Object.entries(observations.views).map(([k, v]) => [k, k === 'manual' ? v : { nodes: v.nodes, overlaps: v.overlaps }])), errors }));
} finally { await browser.close(); server.close(); }
