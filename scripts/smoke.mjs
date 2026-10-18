import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from 'vite';

globalThis.window = {
  matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
};
globalThis.localStorage = { getItem: () => null, setItem() {} };

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
try {
  const { default: App } = await vite.ssrLoadModule('/src/app/App.tsx');
  const { AppGuard } = await vite.ssrLoadModule('/src/screens/AppGuard.tsx');
  const { createInitialState } = await vite.ssrLoadModule('/src/state/seed.ts');
  const { reducer, normalizeState } = await vite.ssrLoadModule('/src/state/store.ts');
  const { createBlockRules, isBlockedUrl } = await vite.ssrLoadModule('/src/extension/rules.ts');
  const { generateFlashcards, localAIAvailability } = await vite.ssrLoadModule('/src/services/localAI.ts');
  const markup = renderToString(React.createElement(App));
  assert.match(markup, /STRONGROOM/);
  assert.match(markup, /COMMISSIONING/);
  globalThis.window.strongroomDesktop = { scanApps() {}, chooseApp() {} };
  const appsMarkup = renderToString(React.createElement(AppGuard, { rules: [], events: [], onChange() {} }));
  assert.match(appsMarkup, /APPLICATION SCAN/);
  delete globalThis.window.strongroomDesktop;

  let state = createInitialState();
  assert.deepEqual(state.subjects.map(subject => subject.name), ['Maths', 'SST', 'English', 'Hindi', 'Science', 'Computer Science']);
  assert.equal(state.subjects.find(subject => subject.id === 'sst').cards.length, 12);
  assert.equal(normalizeState({ blockedApps: [{ name: 'Old game', path: 'C:\\Games\\old.exe', enabled: true }] }).blockedApps[0].matchMode, 'name');
  state = reducer(state, { type: 'accent', value: '#59C9E8' });
  state = reducer(state, { type: 'density', value: 'compact' });
  state = reducer(state, { type: 'faceplate', value: 'brass' });
  assert.equal(state.accent, '#59C9E8');
  assert.equal(state.density, 'compact');
  assert.equal(state.faceplate, 'brass');
  state = reducer(state, { type: 'blockedApps', value: [{ name: 'Test app', path: 'C:\\Focus\\test.exe', enabled: true, matchMode: 'name' }] });
  assert.equal(state.blockedApps.length, 1);
  state = reducer(state, { type: 'appBlocked', name: 'Test app', at: 1_000_000 });
  assert.equal(state.appBlockEvents[0].name, 'Test app');
  assert.equal(createBlockRules(state).length, 0);
  state = reducer(state, { type: 'duration', value: 5 });
  state = reducer(state, { type: 'seal', now: 1_000_000 });
  assert.equal(state.session.status, 'SEALED');
  const rules = createBlockRules(state, 1_001_000);
  assert.ok(rules.some(rule => rule.condition.urlFilter === '||youtube.com/shorts/'));
  assert.ok(rules.some(rule => rule.condition.requestDomains?.includes('tiktok.com')));
  assert.ok(!rules.some(rule => rule.condition.requestDomains?.includes('instagram.com')));
  assert.equal(isBlockedUrl(state, 'https://www.youtube.com/shorts/demo', 1_001_000), true);
  assert.equal(isBlockedUrl(state, 'https://www.youtube.com/watch?v=study', 1_001_000), false);
  assert.equal(isBlockedUrl(state, 'https://evil-discord.com/', 1_001_000), false);
  state = reducer(state, { type: 'pass', now: 1_001_000 });
  assert.equal(state.session.status, 'PASS_ACTIVE');
  assert.equal(createBlockRules(state, 1_002_000).length, 0);
  state = reducer(state, { type: 'tick', now: 1_000_000 + 300_000 });
  assert.equal(state.session, null);
  assert.equal(state.receipts[0].outcome, 'COMPLETE');
  assert.equal(state.receipts[0].focusedMin, 5);
  globalThis.chrome = { runtime: { id: 'test-extension' } };
  globalThis.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({
      prompt: async () => JSON.stringify([
        { front: 'What is x?', back: 'A variable' },
        { front: 'What is y?', back: 'Another variable' },
        { front: 'What is z?', back: 'A third variable' },
      ]),
      destroy() {},
    }),
  };
  assert.equal(await localAIAvailability(), 'available');
  assert.equal((await generateFlashcards('Maths', 'Variables represent unknown quantities.', () => {})).length, 3);
  console.log('Strongroom render, subjects, app selection, browser rules, local AI, and session checks passed.');
} finally {
  await vite.close();
}
