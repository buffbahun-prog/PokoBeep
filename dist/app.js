'use strict';
const $ = selector => document.querySelector(selector);
const dialog = $('#scanner');
const video = $('video');
const field = $('#barcode');
const frame = document.createElement('canvas');
const context = frame.getContext('2d', {willReadFrequently: true});
const barcodeFormats = ['ean_13','ean_8','upc_a','upc_e','code_128','code_39','itf','qr_code'];
const scanHint = () => target.disabled ? 'Center one barcode or QR code' : 'Center one code · Tap to focus';
let stream, timer, reader;
let session = 0;

if (location.protocol === 'file:' || document.documentElement.hasAttribute('data-preview')) {
  // The single-file preview embeds its own resources.
  if (document.documentElement.hasAttribute('data-preview')) $('#offline').hidden = false;
} else if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => { $('#offline').hidden = false; })
    .catch(error => console.warn('Offline setup unavailable', error));
}

// Unlock audio from the scan button tap, before camera permission and decoding.
let audio;
function prepareBeep() {
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    if (!audio || audio.state === 'closed') audio = new Audio();
    if (audio.state !== 'running') audio.resume().catch(() => {});
  } catch { /* Sound is optional. */ }
}

function beep() {
  if (audio?.state !== 'running') return;
  try {
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    const now = audio.currentTime;
    tone.frequency.value = 2650;
    volume.gain.setValueAtTime(0, now);
    volume.gain.linearRampToValueAtTime(0.11, now + 0.004);
    volume.gain.setValueAtTime(0.11, now + 0.076);
    volume.gain.linearRampToValueAtTime(0, now + 0.09);
    tone.connect(volume);
    volume.connect(audio.destination);
    tone.start(now);
    tone.stop(now + 0.095);
  } catch { /* A muted or disconnected output must not interrupt lookup. */ }
}

const target = $('.target');
const zoomBar = $('#zoom');
const ring = $('#focus-ring');
const switchCamera = $('#switch-camera');
const lensKey = 'pokobeep.rearCamera';
let initialFocusTimer, restoreFocusTimer;
let ringTimer, zoomLevel = 1, viewRevision = 0, zoomBusy = false;

function resetCameraControls() {
  clearTimeout(initialFocusTimer);
  clearTimeout(restoreFocusTimer);
  switchCamera.hidden = true;
  switchCamera.onclick = null;
  clearTimeout(ringTimer);
  ring.hidden = zoomBar.hidden = target.disabled = true;
  target.onclick = zoomBar.onclick = null;
  video.style.transform = video.style.transformOrigin = '';
  viewRevision = 0;
  zoomBusy = false;
  setZoomButtons(1);
}

function setZoomButtons(level) {
  zoomLevel = level;
  for (const button of zoomBar.children) {
    if (!button.dataset.zoom) continue;
    button.setAttribute('aria-pressed', String(Number(button.dataset.zoom) === level));
  }
}

// Translate screen positions into source pixels, including the portion hidden
// by object-fit: cover and any digital zoom applied to the video element.
function videoGeometry() {
  const view = video.getBoundingClientRect();
  const scale = Math.max(view.width / video.videoWidth, view.height / video.videoHeight);
  return {
    scale,
    x: px => video.videoWidth / 2 + (px - (view.left || 0) - view.width / 2) / scale,
    y: py => video.videoHeight / 2 + (py - (view.top || 0) - view.height / 2) / scale
  };
}

function cameraControls(track, token) {
  let caps = {}, points = false, originalZoom = 1;
  try {
    caps = track.getCapabilities?.() || {};
    originalZoom = track.getSettings?.().zoom || 1;
    points = !!navigator.mediaDevices.getSupportedConstraints?.().pointsOfInterest;
  } catch { /* Some cameras provide only a plain video stream. */ }
  const continuous = caps.focusMode?.includes('continuous');
  const single = caps.focusMode?.includes('single-shot');
  const cameraZoom = caps.zoom?.max >= originalZoom * 2;
  // Serialize lens changes. A slow tap must not override a later zoom or
  // restore continuous autofocus in the middle of another focus sweep.
  let pending = Promise.resolve();
  let focusRequest = 0;
  function adjust(options) {
    pending = pending.then(async () => {
      if (session !== token) return false;
      try {
        await withDeadline(track.applyConstraints({advanced: [options]}), 1200);
        // An unsupported advanced constraint can be silently ignored.
        const mode = track.getSettings?.().focusMode;
        return !options.focusMode || !mode || mode === options.focusMode;
      } catch { return false; }
    });
    return pending;
  }

  const autoMode = continuous ? 'continuous' : single ? 'single-shot' : null;
  let currentZoom = originalZoom;
  const keepZoom = () => cameraZoom && currentZoom !== originalZoom ? {zoom: currentZoom} : {};
  if (autoMode) adjust({focusMode: autoMode});
  // Browser-wide support for points of interest alone says nothing about
  // autofocus on this particular camera.
  target.disabled = !(track.applyConstraints && (single || (continuous && points)));
  target.onclick = async event => {
    if (target.disabled || zoomBusy || token !== session || !video.videoWidth) return;
    clearTimeout(initialFocusTimer);
    const request = ++focusRequest;
    clearTimeout(restoreFocusTimer);
    const box = target.getBoundingClientRect();
    const x = points && event?.detail ? event.clientX : box.left + box.width / 2;
    const y = points && event?.detail ? event.clientY : box.top + box.height / 2;
    const source = videoGeometry();
    const clamp = n => Math.min(1, Math.max(0, n));
    const focusPoint = {x:clamp(source.x(x) / video.videoWidth), y:clamp(source.y(y) / video.videoHeight)};
    if (event) {
      ring.style.left = (x - box.left) + 'px';
      ring.style.top = (y - box.top) + 'px';
      ring.hidden = false;
      clearTimeout(ringTimer);
      ringTimer = setTimeout(() => { ring.hidden = true; }, 750);
    }
    const options = {...keepZoom(), focusMode: single ? 'single-shot' : 'continuous'};
    const current = () => session === token && request === focusRequest;
    let ok = await adjust(points ? {...options, pointsOfInterest: [focusPoint]} : options);
    if (!current()) return;
    if (!ok && points && single) {
      // Some cameras can only focus in the center.
      points = false;
      ok = await adjust(options);
      if (!current()) return;
    }
    if (!ok) target.disabled = true;
    if (continuous && single) {
      restoreFocusTimer = setTimeout(() => {
        if (current()) adjust({...keepZoom(), focusMode: 'continuous'});
      }, ok ? 1300 : 0);
    }
  };
  // If the first frames stay unread, try the center of the guide once.
  // Avoid repeated focus sweeps while the user is holding the phone still.
  if (!target.disabled) {
    initialFocusTimer = setTimeout(() => {
      if (token === session) target.onclick();
    }, 2000);
  }
  zoomBar.hidden = false;
  zoomBar.onclick = async event => {
    const level = Number(event.target.dataset.zoom);
    if (![1,2].includes(level) || level === zoomLevel || zoomBusy || session !== token) return;
    zoomBusy = true;
    viewRevision++;
    focusRequest++;
    clearTimeout(restoreFocusTimer);
    if (cameraZoom || (continuous && single)) {
      const zoom = cameraZoom ? {zoom: originalZoom * level} : {};
      const ok = await adjust(autoMode ? {...zoom, focusMode: autoMode} : zoom);
      if (!ok && cameraZoom && autoMode && token === session) await adjust(zoom);
    }
    if (session !== token) return;
    // Use a digital crop for fixed-zoom cameras or ignored zoom requests.
    try { currentZoom = track.getSettings?.().zoom || originalZoom; } catch {}
    const actual = currentZoom / originalZoom;
    const shown = Math.max(level, actual);
    // The guide sits above the phone's midpoint to leave room for controls.
    // Magnify around the guide so the small label stays on the scan line.
    video.style.transform = '';
    const box = target.getBoundingClientRect();
    const view = video.getBoundingClientRect();
    video.style.transformOrigin = (box.left + box.width/2 - view.left) + 'px ' +
      (box.top + box.height/2 - view.top) + 'px';
    video.style.transform = 'scale(' + shown / actual + ')';
    setZoomButtons(shown >= 1.9 ? 2 : 1);
    zoomBusy = false;
    viewRevision++;
  };
}

function stopCamera() {
  // Ignore late permission grants from an earlier screen.
  session++;
  clearTimeout(timer);
  resetCameraControls();
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
  frame.width = 0;
}

function screen(state, title) {
  stopCamera();
  $('#heading').textContent = title;
  $('.camera').hidden = video.hidden = state !== 'camera';
  $('#entry').hidden = state !== 'manual';
  $('.camera').classList.remove('error');
  $('#retry').hidden = true;
}

function showResult(code, scanned = false) {
  code = code.trim();
  if (scanned && Products.validCode(code)) {
    beep();
    // Only remember a lens once it has actually read a code.
    try {
      const settings = stream?.getVideoTracks()[0].getSettings?.();
      if (settings?.deviceId && settings.facingMode === 'environment') {
        localStorage.setItem(lensKey, settings.deviceId);
      }
    } catch { /* Storage and camera identifiers are optional. */ }
  }
  closeScanner();
  inventory.lookup(code);
}

function captureFrame(pass = 0) {
  const box = target.getBoundingClientRect();
  const source = videoGeometry();
  if (!source.scale || !box.width || !box.height) return false;
  const sw = box.width / source.scale, sh = box.height / source.scale;
  // Preserve detail in small labels without processing the whole camera feed.
  // Alternate unscaled pixels and magnification. Interpolation can blur
  // neighboring bars together, especially on a tiny Code 128 label.
  const ratio = Math.min(1280 / Math.max(sw, sh), pass % 3 === 0 ? 1 : zoomLevel);

  const w = Math.max(1, Math.round(sw * ratio));
  const h = Math.max(1, Math.round(sh * ratio));
  if (frame.width !== w || frame.height !== h) {
    frame.width = w;
    frame.height = h;
  }
  context.imageSmoothingEnabled = pass % 3 !== 2;
  context.drawImage(video, source.x(box.left || 0), source.y(box.top || 0), sw, sh, 0, 0, w, h);
  return true;
}

function decodeWithZXing() {
  if (!reader) {
    reader = new ZXing.MultiFormatReader();
    const formats = barcodeFormats.map(name => ZXing.BarcodeFormat[name.toUpperCase()]);
    reader.setHints(new Map([[ZXing.DecodeHintType.POSSIBLE_FORMATS, formats]]));
  }
  const bitmap = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(
    new ZXing.HTMLCanvasElementLuminanceSource(frame)
  ));
  try {
    return reader.decodeWithState(bitmap).getText();
  } catch (error) {
    if (error instanceof ZXing.NotFoundException || error instanceof ZXing.ChecksumException ||
        error instanceof ZXing.FormatException) return null;
    throw error;
  } finally {
    reader.reset();
  }
}

// Some Android builds expose the API without a working detection service.
// A stalled native operation must never prevent the offline reader from running.
async function withDeadline(operation, ms) {
  let timeout;
  try {
    return await Promise.race([operation, new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error('Detector timed out')), ms);
    })]);
  } finally { clearTimeout(timeout); }
}

async function nativeReader() {
  try {
    const Detector = window.BarcodeDetector;
    if (typeof Detector?.getSupportedFormats !== 'function') return null;
    const supported = await withDeadline(Detector.getSupportedFormats(), 500);
    const formats = barcodeFormats.filter(name => supported.includes(name));
    if (!formats.length) return null;
    return new Detector({formats});
  } catch { return null; }
}

function nativeCode(result) {
  const {format, rawValue} = result;
  if (!barcodeFormats.includes(format) || typeof rawValue !== 'string') return null;
  const code = rawValue.trim();
  // ZXing returns UPC-A as 12 digits, even when another reader reports
  // the equivalent 13-digit EAN. Keep all other leading zeros intact.
  if ((format === 'ean_13' || format === 'upc_a') && /^0\d{12}$/.test(code)) {
    return code.slice(1);
  }
  return code || null;
}

async function loop(token, detector, misses = 0, pass = 0) {
  if (session !== token) return;
  if (!zoomBusy && video.readyState >= 2 && video.videoWidth && video.videoHeight) {
    try {
      if (captureFrame(pass)) {
        let code, multiple = false;
        if (detector) {
          const revision = viewRevision;
          try {
            const hits = await withDeadline(detector.detect(frame), 700);
            if (session !== token) return;
            multiple = hits.length > 1;
            if (hits.length === 1) code = nativeCode(hits[0]);
          } catch {
            if (session !== token) return;
            detector = null;
          }
          // Ignore frames from the previous zoom, including late rejections.
          if (revision !== viewRevision) {
            timer = setTimeout(() => loop(token, detector), 150);
            return;
          }
        }
        const hint = multiple ? 'Show just one code at a time' : scanHint();
        if ($('#hint').textContent !== hint) $('#hint').textContent = hint;
        if (multiple) {
          misses = 0;
        } else {
          // A detector may silently miss formats it doesn't support. Check
          // periodically with ZXing, or every frame if native decoding fails.
          if (!code && (!detector || ++misses >= 3)) {
            misses = 0;
            if (window.ZXing) {
              code = decodeWithZXing();
              pass++;
            } else if (!detector) throw new Error('No barcode reader available');
          }
          if (code) {
            showResult(code, true);
            return;
          }
        }
      }
    } catch (error) {
      console.warn(error);
      cameraError('The reader couldn’t start. Try again or enter the barcode manually.');
      return;
    }
  }
  if (session === token) timer = setTimeout(() => loop(token, detector, misses, pass), 150);
}

function cameraError(message) {
  stopCamera();
  $('.camera').classList.add('error');
  $('#hint').textContent = message;
  $('#retry').hidden = false;
}

async function offerRearCameras(track, token) {
  try {
    const current = track.getSettings().deviceId;
    if (!current || !navigator.mediaDevices.enumerateDevices) return;
    const devices = await navigator.mediaDevices.enumerateDevices();
    if (token !== session) return;
    const cameras = devices.filter(device => {
      if (device.kind !== 'videoinput' || !device.deviceId) return false;
      if (device.deviceId === current) return true;
      let facing;
      try { facing = device.getCapabilities?.()?.facingMode; } catch {}
      if (facing?.length) return facing.includes('environment');
      return /\b(back|rear|environment)\b/i.test(device.label) && !/\bfront\b/i.test(device.label);
    });
    const index = cameras.findIndex(device => device.deviceId === current);
    if (index < 0 || cameras.length < 2) return;
    const next = cameras[(index + 1) % cameras.length];
    switchCamera.onclick = () => {
      if (token === session) return startCamera(next.deviceId);
    };
    switchCamera.hidden = false;
  } catch { /* Enumeration is optional. Keep scanning with the active lens. */ }
}

async function openCamera(deviceId, token) {
  const request = id => navigator.mediaDevices.getUserMedia({
    video: {
      ...(id ? {deviceId: {exact: id}} : {facingMode: {ideal: 'environment'}}),
      width: {ideal: 1920}, height: {ideal: 1080}
    },
    audio: false
  });
  if (!deviceId) {
    try { deviceId = localStorage.getItem(lensKey); } catch {}
  }
  if (!deviceId) return request();
  try {
    return await request(deviceId);
  } catch (error) {
    if (token !== session || error.name === 'NotAllowedError' || error.name === 'SecurityError') throw error;
    // Device IDs may change after permissions or site data are reset.
    try {
      if (localStorage.getItem(lensKey) === deviceId) localStorage.removeItem(lensKey);
    } catch {}
    return request();
  }
}

async function startCamera(deviceId) {
  prepareBeep();
  screen('camera', 'Scan barcode or QR');
  if (!dialog.open) dialog.showModal();
  $('#close').focus();
  const token = session;
  $('#hint').textContent = 'Starting camera…';
  if (!window.isSecureContext) {
    cameraError('Camera access needs HTTPS or localhost. You can still enter a code below.');
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    cameraError('Scanner unavailable here. Open in a browser or enter a barcode below.');
    return;
  }
  try {
    const pendingReader = nativeReader();
    const feed = await openCamera(deviceId, token);
    if (session !== token) {
      feed.getTracks().forEach(track => track.stop());
      return;
    }
    stream = feed;
    const track = stream.getVideoTracks()[0];
    track.addEventListener('ended', () => {
      if (token === session) cameraError('The camera stopped. Try again or enter a code.');
    });
    video.srcObject = feed;
    await video.play();
    const detector = await pendingReader;
    if (session !== token) return;
    if (!detector && !window.ZXing) {
      cameraError('Scanner unavailable here. Enter the barcode below.');
      return;
    }
    cameraControls(track, token);
    offerRearCameras(track, token);
    $('#hint').textContent = scanHint();
    loop(token, detector);
  } catch (error) {
    if (token !== session) return;
    const messages = {
      NotAllowedError:'Allow camera access in your browser settings or enter the barcode below.',
      NotFoundError:'No camera found. Enter the barcode below.',
      NotReadableError:'Camera busy. Close other camera apps and try again.'
    };
    cameraError(messages[error.name] || 'Camera unavailable. Try again or enter the barcode below.');
  }
}

function closeScanner() {
  stopCamera();
  dialog.close();
  field.value = '';
}

$('#scan').onclick = $('#back').onclick = $('#retry').onclick = () => startCamera();
$('#close').onclick = closeScanner;
dialog.oncancel = event => { event.preventDefault(); closeScanner(); };
$('#manual').onclick = () => {
  screen('manual','Enter manually');
  field.value = '';
  $('#submit').disabled = true;
  field.focus();
};
field.oninput = () => { $('#submit').disabled = !field.value.trim(); };
$('#entry').onsubmit = event => {
  event.preventDefault();
  const code = field.value.trim();
  if (code) showResult(code);
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden && dialog.open && !$('.camera').hidden) closeScanner();
});
window.addEventListener('pagehide', closeScanner);
