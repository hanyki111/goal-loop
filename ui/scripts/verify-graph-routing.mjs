// Reproduce a real projection and copied VS Code preferences without changing either.
// node ui/scripts/verify-graph-routing.mjs projection.json storage.json output-directory before|after
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const [projectionFile, storageFile, outputDirectory, mode = 'after'] = process.argv.slice(2);
const projection = JSON.parse((await readFile(projectionFile, 'utf8')).replace(/^\uFEFF/, ''));
const storage = JSON.parse(await readFile(storageFile, 'utf8'));
const preferences = Object.entries(storage).find(([key]) => key.startsWith('goal-loop.graph.views.v1.'))?.[1];
const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const output = resolve(outputDirectory); await mkdir(output, { recursive: true });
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
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await page.addInitScript(({ storage, preferences }) => {
    if (sessionStorage.getItem('seeded')) return;
    for (const [key, value] of Object.entries(storage)) if (key.startsWith('goal-loop.graph.') && !key.startsWith('goal-loop.graph.views.')) localStorage.setItem(key, value);
    if (preferences) localStorage.setItem('goal-loop.graph.views.v1.preview', preferences);
    localStorage.setItem('goal-loop.workspace.id', 'preview'); sessionStorage.setItem('seeded', 'true');
  }, { storage, preferences });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const selector = page.getByRole('combobox', { name: '보기 방식' });
  await selector.waitFor(); await page.waitForTimeout(350);
  await page.screenshot({ path: resolve(output, 'stored-view.png') });
  const report = { project: projection.project_root, mode, storedView: await selector.inputValue(), views: {}, errors };
  for (const view of ['list', 'columns', 'current', 'manual']) {
    await selector.selectOption(view); await page.waitForTimeout(200);
    await page.getByRole('button', { name: '전체 보기', exact: true }).click(); await page.waitForTimeout(200);
    if (view !== 'current') await page.getByRole('checkbox', { name: '접근안 표시' }).check();
    const stats = await page.evaluate(() => {
      const nodes = new Map([...document.querySelectorAll('.react-flow__node')].map(n => [n.dataset.id, n.getBoundingClientRect()]));
      const edges = [...document.querySelectorAll('.react-flow__edge')];
      const accepted = edges.filter(e => e.classList.contains('edge-accepted'));
      let reversed = 0, detours = 0, sidePairs = 0, overlaps = 0;
      for (const e of accepted) {
        const ids = e.dataset.id.split(':'); const from = nodes.get(ids[1]), to = nodes.get(ids[2]);
        if (!from || !to) continue;
        if (from.x > to.x + 1) reversed++;
        if (Math.abs(from.y - to.y) < 2) {
          const path = e.querySelector('.react-flow__edge-path'); const points = Array.from({ length: 41 }, (_, i) => path.getPointAtLength(path.getTotalLength() * i / 40));
          const span = Math.max(...points.map(p => p.y)) - Math.min(...points.map(p => p.y));
          if (span > 1) detours++; else sidePairs++;
        }
      }
      const boxes = [...nodes.values()]; boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => { if (a.x < b.right - 1 && a.right > b.x + 1 && a.y < b.bottom - 1 && a.bottom > b.y + 1) overlaps++; }));
      const buttons = [...document.querySelectorAll('.canvas-actions button')].map(b => b.getBoundingClientRect());
      const gaps = buttons.slice(1).map((b, i) => Math.abs(b.y - buttons[i].y) < 2 ? b.x - buttons[i].right : b.y - buttons[i].bottom);
      return { accepted: accepted.length, reversed, detours, sidePairs, overlaps, buttonGaps: gaps };
    });
    report.views[view] = stats;
    await page.screenshot({ path: resolve(output, `${view}.png`) });
    if (mode === 'after' && view === 'list') { assert.equal(stats.reversed, 0); assert.equal(stats.detours, 0); assert.equal(stats.overlaps, 0); assert.ok(stats.accepted > 0); }
    if (mode === 'after') assert.ok(stats.buttonGaps.every(g => g >= 7.9), `${view} toolbar gap`);
    if (view === 'current') {
      const toggle = page.getByRole('checkbox', { name: '접근안 표시' });
      report.currentToggleDisabled = await toggle.isDisabled();
      if (mode === 'after') {
        assert.equal(report.currentToggleDisabled, false);
        await toggle.uncheck(); await page.waitForTimeout(150);
        assert.equal(await page.locator('.react-flow__node[data-id^="proposal-"]').count(), 0);
        await toggle.check(); await page.waitForTimeout(150);
        report.currentOpenProposals = await page.locator('.react-flow__node[data-id^="proposal-"]').count();
        assert.equal(report.currentOpenProposals, projection.proposals.filter(p => p.status === 'open' && projection.aims.find(a => a.id === p.aim_id)?.phase !== 'abandoned').length);
      }
    }
  }
  if (mode === 'after') {
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('goal-loop.graph.views.v1.preview')).saved);
    assert.deepEqual(saved, JSON.parse(preferences).saved);
    report.manualPositionsPreserved = true;
    await page.setViewportSize({ width: 1100, height: 800 }); await page.waitForTimeout(200);
    const style = await page.locator('.canvas-actions').evaluate(e => ({ display: getComputedStyle(e).display, wrap: getComputedStyle(e).flexWrap, gap: getComputedStyle(e).gap }));
    assert.equal(style.display, 'flex'); assert.equal(style.wrap, 'wrap'); report.narrowToolbar = style;
  }
  assert.deepEqual(errors, []);
  await writeFile(resolve(output, 'observations.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally { await browser.close(); server.close(); }
