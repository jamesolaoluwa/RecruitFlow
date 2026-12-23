import assert from 'node:assert/strict';

export async function checkSharedState({ browser, url, check, api, workspace, waitState, errors, page }) {
  const token = await page.evaluate(() => localStorage.getItem('recruitflow.demo.session.v1'));
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await context.addInitScript(token => localStorage.setItem('recruitflow.demo.session.v1', token), token);
  const phone = await context.newPage();
  phone.on('pageerror', error => errors.push(error.name));
  try {
    await phone.goto(url, { waitUntil: 'domcontentloaded' });
    await phone.getByTestId('bottom-tab-queue').waitFor();
    await check('Phone list-to-detail, Back, safe navigation and shared saved messages', async () => {
      await phone.getByTestId('bottom-tab-queue').click();
      await phone.getByTestId('person-row-person-5').click();
      await phone.getByTestId('queue-detail-back').waitFor();
      assert.equal(await phone.getByTestId('select-channel-email').count(), 0);
      await phone.getByTestId('queue-detail-back').click();
      await phone.getByTestId('bottom-tab-profile').click();
      await phone.getByText('About Me', { exact: true }).waitFor();
      assert.equal(await phone.locator('input[type=file]').count(), 0);
      assert.equal(await phone.getByTestId('profile-facts').count(), 0);
      assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await phone.screenshot({ path: 'generated-artifacts/browser-phone-profile.jpg' });
      assert.equal((await workspace(phone)).runs[0].saved, 9);
    });
    await check('Phone story edit blocks stale laptop copy and preserves unrelated saved wording', async () => {
      const current = await workspace(page);
      const stale = current.drafts.find(d => d.personId === 'person-1' && d.channel === 'linkedin');
      const story = current.stories.find(story => story.id === stale.storyId);
      const unrelated = current.drafts.find(d => d.storyId !== story.id && d.status === 'ready' && d.channel === 'linkedin');
      const wording = await api(page, 'POST', '/demo/sample-actions', { action: 'wording', choice: 'alternate', entityId: unrelated.id, expectedVersion: unrelated.version });
      assert.equal(wording.status, 200);
      const preserved = wording.data.drafts.find(d => d.id === unrelated.id);
      await page.getByTestId('nav-queue').click();
      await page.getByTestId(`person-row-${stale.personId}`).click();
      await page.getByTestId('select-channel-linkedin').click();
      await page.getByTestId('draft-linkedin-body').waitFor();
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      await page.route('**/api/recruitflow/demo/workspace', async route => { await gate; await route.continue(); });
      try {
        // Reload phone state after the independent wording change before editing.
        await phone.getByTestId('refresh-workspace').click();
        await phone.getByTestId(`sample-edit-${story.id}`).click();
        const edited = await waitState(phone, state => state.stories.find(s => s.id === story.id).version > story.version);
        assert.equal(edited.drafts.find(d => d.id === stale.id).status, 'invalidated');
        const rejection = page.waitForResponse(response => response.url().endsWith(`/drafts/${stale.id}/action`) && response.status() === 409);
        await page.getByTestId('copy-linkedin-note').click();
        await rejection;
      } finally {
        release();
        await page.unrouteAll({ behavior: 'wait' });
      }
      await page.getByText('A source story changed or was withdrawn.', { exact: false }).waitFor();
      assert.equal(await page.getByTestId('draft-linkedin-body').count(), 0);
      const latest = await workspace(phone);
      assert.deepEqual(latest.drafts.find(d => d.id === unrelated.id), preserved);
      assert.ok(latest.drafts.filter(d => d.storyId === story.id).every(d => d.status === 'invalidated' && !d.selectedFact));
      assert.equal((await api(page, 'PUT', `/demo/drafts/${stale.id}`, stale)).status, 403);
    });
    await check('Phone withdrawal excludes source from laptop cached drafts and replacement choices', async () => {
      const before = await workspace(phone);
      const draft = before.drafts.find(d => d.personId === 'person-1' && d.channel === 'linkedin');
      const story = before.stories.find(s => s.id === draft.storyId);
      await phone.getByTestId(`sample-private-${story.id}`).click();
      await waitState(phone, state => state.stories.find(s => s.id === story.id).permission === 'private');
      await page.getByTestId('refresh-desktop-workspace').click();
      const latest = await waitState(page, state => state.stories.find(s => s.id === story.id).permission === 'private');
      assert.ok(latest.drafts.filter(d => d.storyId === story.id).every(d => d.status === 'invalidated' && !d.selectedFact));
      assert.equal(await page.getByTestId('copy-linkedin-note').count(), 0);
      assert.equal(await page.getByRole('button', { name: new RegExp(story.title) }).count(), 0);
    });
    await check('Delayed GET cannot replace a newer workspace revision', async () => {
      await page.getByTestId('nav-profile').click();
      let captured, release;
      const capturedPromise = new Promise(resolve => { captured = resolve; });
      const gate = new Promise(resolve => { release = resolve; });
      const handler = async route => {
        const response = await route.fetch();
        const json = await response.json();
        captured();
        await gate;
        await route.fulfill({ response, json });
      };
      await page.route('**/api/recruitflow/demo/workspace', handler);
      try {
        await page.getByTestId('refresh-desktop-workspace').click();
        await capturedPromise;
        await page.getByRole('button', { name: 'Use 8 AM sample', exact: true }).click();
        await waitState(phone, state => state.profile.runTime === '08:00');
      } finally { release(); await page.unrouteAll({ behavior: 'wait' }); }
      await page.getByText('08:00 · America/Chicago', { exact: false }).waitFor();
      assert.equal((await workspace(page)).profile.runTime, '08:00');
    });
    await check('Phone progress panels and recovery layout stay within a 375px viewport', async () => {
      await phone.getByTestId('bottom-tab-activity').click();
      for (let index = 0; index < 7; index++) await phone.getByTestId(`diagram-step-${index}`).waitFor();
      assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await phone.screenshot({ path: 'generated-artifacts/browser-phone-progress.jpg' });
    });
  } finally { await context.close(); }
}
