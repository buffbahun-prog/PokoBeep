import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const script = name => readFileSync(new URL('../dist/' + name + '.js', import.meta.url), 'utf8');

function scanner() {
  const elements = new Map();
  const element = selector => {
    if (!elements.has(selector)) elements.set(selector, {
      hidden: false, style: {}, children: [], value: '', close() {},
      getBoundingClientRect: () => ({left: 10, top: 100, width: 300, height: 300})
    });
    return elements.get(selector);
  };
  const video = element('video');
  Object.assign(video, {videoWidth: 640, videoHeight: 1200, readyState: 4,
    getBoundingClientRect: () => ({left: 0, top: 0, width: 320, height: 600})});
  const results = [], tones = [], captures = [];
  class AudioContext {
    state = 'running';
    currentTime = 0;
    createGain() { return {connect() {}, gain: {setValueAtTime() {}, linearRampToValueAtTime() {}}}; }
    createOscillator() {
      return {frequency: {}, connect() {}, start() {}, stop(time) { tones.push(time); }};
    }
  }
  const context = {
    document: {documentElement: {hasAttribute: () => false}, querySelector: element, addEventListener() {},
      createElement: () => ({getContext: () => ({drawImage: (...args) => captures.push(args.slice(1))})})},
    navigator: {mediaDevices: {getSupportedConstraints: () => ({pointsOfInterest: true})}},
    location: {protocol: 'file:'}, window: {AudioContext, addEventListener() {}},
    inventory: {lookup: code => results.push(code)}, clearTimeout,
    setTimeout: (fn, ms) => setTimeout(fn, ms).unref()
  };
  const api = runInNewContext(['storage','backup','app'].map(script).join('\n;\n') +
    '\n;({Products, Backup, prepareBeep, loop, cameraControls, captureFrame, closeScanner})', context);
  return {api, element, results, tones, captures, context};
}

test('one beep on a QR read, no navigation, and a long code survives a backup', async () => {
  const {api, results, tones} = scanner();
  const link = 'https://example.org/item/' + 'a'.repeat(160);
  api.prepareBeep();
  const detector = {detect: async () => [{format:'qr_code', rawValue:link}]};
  await api.loop(0, detector);
  await api.loop(0, detector);
  assert.deepEqual(results, [link]);
  assert.deepEqual(tones, [0.095]);
  const now = new Date().toISOString();
  const row = {id:1, barcode:link, name:'Tea', revision:1, generated:false, quantity:5,
    minimum:null, buying:null, selling:null, mrp:null, createdAt:now, updatedAt:now};
  assert.equal(api.Backup.parse(api.Backup.encode([row])).products[0].barcode, link);
  assert.equal(api.Products.validCode('a'.repeat(2049)), false);
  assert.equal(api.Products.validCode('two\nlines'), false);
});

test('multiple codes, canceled reads and manual entry stay silent', async () => {
  const {api, element, results, tones} = scanner();
  api.prepareBeep();
  const hit = {format:'code_128', rawValue:'SHOP0004'};
  await api.loop(0, {detect: async () => [hit, hit]});
  assert.match(element('#hint').textContent, /just one/);
  let resolve;
  const pending = api.loop(0, {detect: () => new Promise(done => { resolve = done; })});
  api.closeScanner();
  resolve([hit]);
  await pending;
  element('#barcode').value = '00123';
  element('#entry').onsubmit({preventDefault() {}});
  assert.deepEqual(results, ['00123']);
  assert.equal(tones.length, 0);
});

test('focus uses sensor coordinates and camera zoom resets on close', async () => {
  const {api, element} = scanner();
  let zoom = 1, constraints;
  const track = {
    getCapabilities: () => ({focusMode:['continuous'], zoom:{max:3}}),
    getSettings: () => ({zoom}),
    applyConstraints: async ({advanced}) => { constraints = advanced[0]; zoom = constraints.zoom || 1; }
  };
  api.cameraControls(track, 0);
  assert.equal(constraints.focusMode, 'continuous');
  await element('#zoom').onclick({target:{dataset:{zoom:'2'}}});
  assert.equal(zoom, 2);
  await element('.target').onclick({detail:1, clientX:80, clientY:300});
  assert.equal(constraints.pointsOfInterest[0].x, 0.25);
  assert.equal(constraints.pointsOfInterest[0].y, 0.5);
  assert.equal(constraints.zoom, 2);
  api.closeScanner();
  assert.equal(element('#zoom').hidden, true);
  assert.equal(element('video').style.transform, '');
});

test('digital zoom keeps an off-center guide aligned and sound failure does not block lookup', async () => {
  const {api, element, context, results, captures} = scanner();
  context.window.AudioContext = class {constructor() { throw Error('blocked'); }};
  api.prepareBeep();
  api.cameraControls({}, 0);
  assert.ok(element('.target').disabled);
  await element('#zoom').onclick({target:{dataset:{zoom:'2'}}});
  assert.equal(element('video').style.transformOrigin, '160px 250px');
  assert.equal(element('video').style.transform, 'scale(2)');
  element('video').getBoundingClientRect = () => ({left:-160,top:-250,width:640,height:1200});
  api.captureFrame();
  assert.deepEqual(captures[0].slice(0,4), [170,350,300,300]);
  await api.loop(0, {detect: async () => [{format:'ean_13', rawValue:'5901234123457'}]});
  assert.deepEqual(results, ['5901234123457']);
});
