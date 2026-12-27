import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

function checkout(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pokobeep-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  for (const name of ['dist', 'scripts']) {
    cpSync(new URL('../' + name, import.meta.url), join(dir, name), {recursive: true});
  }
  function build() {
    execFileSync(process.execPath, ['scripts/version-cache.mjs'], {cwd: dir});
    return readFileSync(join(dir, 'dist/sw.js'), 'utf8');
  }
  return {dir, build};
}

test('same build is stable, changed files and new URLs update the cache', t => {
  const {dir, build} = checkout(t);
  const first = build();
  writeFileSync(join(dir, 'README.md'), 'Docs only');
  assert.equal(build(), first);
  const key = source => source.match(/const cacheName = prefix \+ '([a-f0-9]+)'/)[1];
  writeFileSync(join(dir, 'dist/style.css'), 'body { color: blue }');
  const second = build();
  assert.notEqual(key(second), key(first));
  writeFileSync(join(dir, 'dist/img/shop icon.svg'), '<svg/>');
  const third = build();
  assert.notEqual(key(third), key(second));
  assert.match(third, /img\/shop%20icon.svg/);
  assert.equal(build(), third);
});

test('failed install retains the old cache, activation only clears this app’s old versions', async t => {
  const {build} = checkout(t);
  const scope = 'https://example.org/shop/';
  const previous = 'pokobeep:' + scope + ':v8';
  const keys = new Set([previous, 'other-app', 'pokobeep:https://example.org/:v8']);
  let fail = true, activated = false, claimed = false, current;
  const handlers = {};
  const self = {
    registration: {scope},
    addEventListener(type, handler) { handlers[type] = handler; },
    skipWaiting() { activated = true; },
    clients: {claim() { claimed = true; }}
  };
  const caches = {
    keys: () => [...keys],
    delete: name => keys.delete(name),
    open(name) {
      current = name;
      keys.add(name);
      return {addAll(requests) {
        assert.ok(requests.every(r => r.cache === 'reload'));
        assert.ok(requests.some(r => r.url === scope + 'inventory.js'));
        assert.ok(requests.some(r => r.url === scope));
        assert.ok(!requests.some(r => r.url === scope + 'sw.js'));
        if (fail) throw new Error('offline');
      }};
    }
  };
  class ScopedRequest extends Request {
    constructor(path, options) { super(new URL(path, scope), options); }
  }
  runInNewContext(build(), {self, caches, Request: ScopedRequest});
  function run(type) {
    let done;
    handlers[type]({waitUntil(promise) { done = promise; }});
    return done;
  }
  await assert.rejects(run('install'), /offline/);
  assert.equal(activated, false);
  assert.ok(keys.has(previous));
  fail = false;
  await run('install');
  assert.equal(activated, true);
  assert.ok(keys.has(previous));
  await run('activate');
  assert.equal(claimed, true);
  assert.deepEqual([...keys], ['other-app', 'pokobeep:https://example.org/:v8', current]);
});
