import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { checkSharedState } from './recruitflow-safety-checks.mjs';

const url = process.env.RECRUITFLOW_TEST_URL || `https://${process.env.REPLIT_EXPO_DEV_DOMAIN}/`;
if (url.includes('undefined')) throw new Error('A browser preview URL is required.');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/repl/tools/bin/chromium', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const results = [], errors = [], requests = [], forbiddenProviderRequests = [];
await mkdir('generated-artifacts', { recursive: true });
await Promise.all(['browser-failure.txt', 'browser-failure.jpg', 'browser-results.json'].map(name => rm(`generated-artifacts/${name}`, { force: true })));
async function api(page, method, path, data, tokenOverride) {
  return page.evaluate(async ({ method, path, data, tokenOverride }) => {
    const token = tokenOverride ?? localStorage.getItem('recruitflow.demo.session.v1');
    const response = await fetch(`/api/recruitflow${path}`, { method,
      headers: { 'X-Recruitflow-Demo': token ?? '', 'Content-Type': 'application/json' },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
    return { status: response.status, data: await response.json() };
  }, { method, path, data, tokenOverride });
}
async function workspace(page) {
  const result = await api(page, 'GET', '/demo/workspace');
  assert.equal(result.status, 200);
  return result.data;
}
async function waitState(page, predicate) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const state = await workspace(page);
    if (predicate(state)) return state;
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  throw new Error('The persisted workspace did not reach the expected state.');
}
async function check(label, run) {
  await run(); results.push({ label, passed: true }); console.log(`PASS ${label}`);
}
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
page.setDefaultTimeout(20_000);
page.on('pageerror', error => errors.push(error.name));
page.on('request', request => {
  if (request.url().includes('/api/recruitflow/')) requests.push({ method: request.method(), path: new URL(request.url()).pathname });
  if (/api\.openai\.com|anthropic\.com|apollo\.io|brightdata\.com|generativelanguage\.googleapis\.com/.test(request.url())) forbiddenProviderRequests.push(new URL(request.url()).hostname);
});
let interrupted, editedSeven, recovered, restartVerified = false;
const restartSignal = 'generated-artifacts/browser-restart-resume.json';
if (process.env.RECRUITFLOW_BROWSER_RESTART_TEST === '1') await rm(restartSignal, { force: true });
try {
  let releaseStart;
  const firstStep = new Promise(resolve => { releaseStart = resolve; });
  await page.route('**/api/recruitflow/demo/runs/*/advance', async route => { await firstStep; await route.continue(); });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await check('Fresh signed-out browser starts in the live seven-step diagram', async () => {
    await page.getByTestId('diagram-step-0').waitFor({ timeout: 120_000 });
    for (let i = 0; i < 7; i++) assert.equal(await page.getByTestId(`diagram-step-${i}`).count(), 1);
    const state = await workspace(page);
    assert.equal(state.runs[0].status, 'running');
    assert.equal(state.runs[0].cursor, 0);
    assert.ok((await page.getByTestId('diagram-step-0').boundingBox()).y < 1000);
    assert.equal(await page.getByTestId('failure-demo-action').count(), 0);
    await page.screenshot({ path: 'generated-artifacts/browser-live-desktop.jpg' });
  });
  releaseStart();
  await check('Default run selects six people, plans nine channel messages and interrupts at seven', async () => {
    interrupted = await waitState(page, state => state.runs[0].status === 'interrupted');
    const run = interrupted.runs[0];
    assert.equal(run.personIds.length, 6); assert.equal(run.messagePlan.length, 9);
    assert.equal(run.target, 9); assert.equal(run.saved, 7); assert.equal(interrupted.drafts.length, 7);
    assert.equal(interrupted.daily.count, 6);
    const counts = run.personIds.map(id => run.messagePlan.filter(message => message.personId === id).length);
    assert.equal(counts.filter(count => count === 2).length, 3);
    assert.equal(run.messagePlan.filter(message => message.channel === 'email').length, 5);
    assert.equal(run.messagePlan.filter(message => message.channel === 'linkedin').length, 4);
    assert.equal(run.recordsFound, 9); assert.equal(run.duplicatesRemoved + run.held + run.unreachable, 3);
    assert.equal(run.events.find(event => event.status === 'interrupted').step, 5);
    assert.ok(run.events.every(event => Number.isFinite(event.durationMs) && event.durationMs >= 0 && !Number.isNaN(Date.parse(event.at))));
    await page.getByTestId('retry-interrupted-run').waitFor();
  });
  await check('Saved sample wording and opened/confirmed contact states remain separate', async () => {
    await page.getByTestId('nav-queue').click();
    await page.getByTestId('person-row-person-1').click();
    await page.getByTestId('select-channel-linkedin').click();
    assert.equal(await page.getByTestId('draft-linkedin-body').getAttribute('readonly'), '');
    const previous = interrupted.drafts.find(d => d.personId === 'person-1' && d.channel === 'linkedin');
    await page.getByTestId('sample-wording').click();
    await waitState(page, state => state.drafts.find(d => d.id === previous.id).version > previous.version);
    await page.getByRole('button', { name: 'Mark profile opened · demo', exact: true }).click();
    let state = await waitState(page, state => state.drafts.find(d => d.id === previous.id).contactState === 'opened');
    assert.equal(state.drafts.find(d => d.id === previous.id).linkedinSentAt, null);
    await page.getByRole('button', { name: 'Undo opened', exact: true }).click();
    await waitState(page, state => state.drafts.find(d => d.id === previous.id).contactState === 'none');
    await page.getByRole('button', { name: 'Mark profile opened · demo', exact: true }).click();
    await waitState(page, state => state.drafts.find(d => d.id === previous.id).contactState === 'opened');
    await page.getByRole('button', { name: 'Confirm I sent a note', exact: true }).click();
    state = await waitState(page, state => state.drafts.find(d => d.id === previous.id).contactState === 'confirmed_sent');
    assert.match(state.drafts.find(d => d.id === previous.id).body, /Thanks for your time/);
    assert.equal(state.drafts.find(d => d.personId === 'person-1' && d.channel === 'email').emailState, 'not_sent');
    editedSeven = structuredClone(state.drafts);
  });
  await check('Reload at 7/9 restores the same run and an explicit in-page two-message recovery action', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('retry-interrupted-run').waitFor();
    assert.match(await page.getByTestId('retry-interrupted-run').innerText(), /Recover 2 missing messages/);
    const state = await workspace(page);
    assert.equal(state.runs[0].id, interrupted.runs[0].id);
    assert.equal(state.runs[0].attempt, 1);
    assert.deepEqual(state.drafts, editedSeven);
    await page.screenshot({ path: 'generated-artifacts/browser-interrupted-desktop.jpg' });
  });
  if (process.env.RECRUITFLOW_BROWSER_RESTART_TEST === '1') await check('Actual API workflow restart preserves the interrupted run, seven messages and edits', async () => {
    console.log('READY_FOR_API_RESTART');
    const deadline = Date.now() + 300000;
    let resume = false;
    while (Date.now() < deadline) {
      if (await readFile(restartSignal, 'utf8').catch(() => '') === '{"continue":true}\n') { resume = true; break; }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    assert.ok(resume, 'Restart coordinator did not release the checkpoint');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('retry-interrupted-run').waitFor();
    const state = await workspace(page);
    assert.equal(state.runs[0].id, interrupted.runs[0].id);
    assert.equal(state.runs[0].saved, 7);
    assert.deepEqual(state.drafts, editedSeven);
    restartVerified = true;
  });
  await check('Concurrent retry requests create only two missing messages on attempt two', async () => {
    const id = interrupted.runs[0].id;
    await Promise.all([
      page.getByTestId('retry-interrupted-run').click(),
      api(page, 'POST', `/demo/runs/${id}/retry`),
      api(page, 'POST', `/demo/runs/${id}/retry`),
    ]);
    recovered = await waitState(page, state => state.runs[0].status === 'completed');
    assert.equal(recovered.runs[0].id, id); assert.equal(recovered.runs[0].attempt, 2);
    assert.equal(recovered.drafts.length, 9);
    assert.deepEqual(recovered.drafts.slice(0, 7), editedSeven);
    assert.deepEqual(recovered.runs[0].attempts.map(attempt => [attempt.savedBefore, attempt.savedAfter]), [[0, 7], [7, 9]]);
    assert.equal(new Set(recovered.drafts.map(d => `${d.personId}:${d.channel}`)).size, 9);
    assert.equal(new Set(recovered.drafts.map(d => d.personId)).size, 6);
    assert.equal(new Set(recovered.runs[0].events.map(event => event.step)).size, 7);
    await page.screenshot({ path: 'generated-artifacts/browser-recovered-desktop.jpg' });
  });
  await check('Reopening saved queues adds no model/enrichment calls or workflow operations', async () => {
    const before = await workspace(page);
    const beforePosts = requests.filter(r => r.method === 'POST').length;
    await page.getByTestId('nav-queue').click();
    await page.getByTestId('nav-activity').click();
    await page.getByTestId('nav-queue').click();
    await page.getByTestId('refresh-desktop-workspace').click();
    const after = await workspace(page);
    assert.deepEqual(after.efficiency, before.efficiency);
    assert.equal(after.revision, before.revision);
    assert.equal(requests.filter(r => r.method === 'POST').length, beforePosts);
    assert.equal(after.efficiency.modelCalls, 0); assert.equal(after.efficiency.enrichmentCalls, 0);
  });
  await check('Complementary details survive merging; email-only and LinkedIn-only have correct controls', async () => {
    const person = recovered.people.find(person => person.id === 'person-1');
    assert.ok(person.email); assert.ok(person.linkedinUrl);
    await page.getByTestId('person-row-person-4').click();
    await page.getByTestId('email-body').waitFor();
    assert.equal(await page.getByTestId('select-channel-linkedin').count(), 0);
    await page.getByTestId('person-row-person-5').click();
    await page.getByTestId('draft-linkedin-body').waitFor();
    assert.equal(await page.getByTestId('select-channel-email').count(), 0);
    await page.getByTestId('person-row-person-12').click();
    await page.getByText('Excluded: no reachable channel', { exact: true }).waitFor();
  });
  await check('Email bounce blocks only email and leaves LinkedIn usable', async () => {
    await page.getByTestId('person-row-person-2').click();
    await page.getByTestId('select-channel-email').click();
    await page.getByTestId('sample-email-bounce').click();
    await waitState(page, state => state.people.find(person => person.id === 'person-2').emailStatus === 'bounced');
    await page.getByTestId('select-channel-linkedin').click();
    await page.getByRole('button', { name: 'Mark profile opened · demo', exact: true }).click();
    const state = await waitState(page, state => state.drafts.find(d => d.personId === 'person-2' && d.channel === 'linkedin').contactState === 'opened');
    const email = state.drafts.find(d => d.personId === 'person-2' && d.channel === 'email');
    assert.equal(email.emailState, 'blocked');
    assert.equal((await api(page, 'POST', `/demo/drafts/${email.id}/action`, { action: 'validate', version: email.version })).status, 409);
    assert.equal(state.daily.count, 6);
  });
  await check('Conflicting sample identity stays held and cannot be forced into selection', async () => {
    await page.getByTestId('person-row-person-11').click();
    assert.equal(await page.getByRole('button', { name: 'Conflicting sample stays held', exact: true }).getAttribute('aria-disabled'), 'true');
    assert.equal((await api(page, 'POST', '/demo/people/person-11/resolve', { confirmed: true })).status, 403);
    assert.equal((await workspace(page)).daily.count, 6);
  });
  await check('Public content endpoints reject non-sample inputs, uploads and simulated sends', async () => {
    const input = { title: 'Unapproved fictional test input', body: 'Must not persist', tags: [], permission: 'mentionable' };
    for (const [method, path, data] of [
      ['POST', '/demo/stories', input], ['PUT', '/demo/profile', { name: 'Must not persist' }],
      ['POST', '/demo/applications', { company: 'Must not persist' }], ['POST', '/demo/interests', { company: 'Must not persist' }],
      ['PUT', `/demo/drafts/${recovered.drafts[0].id}`, { ...recovered.drafts[0], body: 'Must not persist' }],
    ]) assert.equal((await api(page, method, path, data)).status, 403);
    assert.equal((await api(page, 'POST', '/demo/sample-actions', { action: 'story', choice: 'alternate', body: 'Must not persist' })).status, 400);
    const current = await workspace(page);
    const email = current.drafts.find(d => d.channel === 'email' && d.emailState === 'not_sent');
    const person = current.people.find(p => p.id === email.personId);
    assert.equal((await api(page, 'POST', `/demo/drafts/${email.id}/action`, { action: 'approve_email', version: email.version, recipient: person.email })).status, 403);
    assert.equal((await api(page, 'POST', '/private/uploads', { content: 'Must not persist' })).status, 401);
    assert.ok(!(JSON.stringify((await workspace(page)).stories)).includes('Must not persist'));
  });
  await check('Fictional application and interest choices persist without unrestricted forms', async () => {
    await page.getByTestId('nav-applications').click();
    await page.getByTestId('add-landscape-record').click();
    await waitState(page, state => state.applications.some(app => app.company === 'Paperplane Studio'));
    await page.getByTestId('show-interests').click();
    await page.getByTestId('add-landscape-record').click();
    const state = await waitState(page, state => state.interests.some(interest => interest.company === 'Willow Research'));
    assert.ok(!state.applications.some(app => app.company === 'Willow Research'));
    assert.equal(await page.locator('input[type=file]').count(), 0);
  });
  await check('Separate signed-out visitor cannot read or mutate another session by record ID', async () => {
    const otherContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const other = await otherContext.newPage();
      await other.goto(url, { waitUntil: 'domcontentloaded' });
      await other.getByTestId('retry-interrupted-run').waitFor();
      const own = await workspace(other);
      assert.notEqual(own.runs[0].id, recovered.runs[0].id);
      const foreign = (await workspace(page)).drafts[0];
      assert.equal((await api(other, 'POST', `/demo/drafts/${foreign.id}/action`, { action: 'validate', version: foreign.version })).status, 404);
      assert.equal((await api(other, 'POST', `/demo/runs/${recovered.runs[0].id}/retry`)).status, 404);
      assert.equal((await api(other, 'GET', '/demo/workspace', undefined, 'invalid')).status, 401);
      assert.equal((await api(other, 'GET', '/private/workspace')).status, 401);
      assert.ok(!own.applications.some(app => app.company === 'Paperplane Studio'));
    } finally { await otherContext.close(); }
  });
  await checkSharedState({ browser, url, check, api, workspace, waitState, errors, page });
  await check('Desktop progress and profile controls have no serious or critical accessibility findings', async () => {
    for (const tab of ['profile', 'activity', 'queue']) {
      await page.getByTestId(`nav-${tab}`).click();
      const report = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(report.violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => ({ id: v.id, count: v.nodes.length })), []);
    }
  });
  await check('Private route stays locked without exposing sign-in or upload controls', async () => {
    await page.goto(new URL('/private', url).href, { waitUntil: 'domcontentloaded' });
    await page.getByText('Private experience is locked.', { exact: true }).waitFor();
    assert.equal(await page.locator('input').count(), 0);
    await page.getByRole('button', { name: 'Back to fictional demo', exact: true }).click();
    await page.getByTestId('diagram-step-0').waitFor();
  });
  assert.deepEqual(forbiddenProviderRequests, []);
  assert.deepEqual(errors, []);
  console.log(`Completed ${results.length} browser checks.`);
} catch (error) {
  await writeFile('generated-artifacts/browser-failure.txt', `${error.stack}\n\n${await page.locator('body').innerText().catch(() => 'No page text')}`);
  await page.screenshot({ path: 'generated-artifacts/browser-failure.jpg' }).catch(() => {});
  throw error;
} finally {
  await writeFile('generated-artifacts/browser-results.json', JSON.stringify({ url, results, runtimeErrors: errors, forbiddenProviderRequests, restartVerified, recovery: recovered && {
    people: recovered.runs[0].personIds.length, messages: recovered.drafts.length, attempts: recovered.runs[0].attempts.map(a => [a.savedBefore, a.savedAfter]),
    preservedFirstSeven: JSON.stringify(recovered.drafts.slice(0, 7)) === JSON.stringify(editedSeven),
    actualModelCalls: recovered.efficiency.modelCalls, actualEnrichmentCalls: recovered.efficiency.enrichmentCalls,
    events: recovered.runs[0].events,
  }, completedAt: new Date().toISOString() }, null, 2));
  await browser.close();
}
