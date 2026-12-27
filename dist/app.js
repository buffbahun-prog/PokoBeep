'use strict';
const $ = selector => document.querySelector(selector);
const dialog = $('#scanner');
const video = $('video');
const field = $('#barcode');
const frame = document.createElement('canvas');
const context = frame.getContext('2d', {willReadFrequently: true});
const barcodeFormats = ['ean_13','ean_8','upc_a','upc_e','code_128','code_39','itf','qr_code'];
const scanHint = 'Fit the whole barcode inside the frame';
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

function stopCamera() {
  // Ignore late permission grants from an earlier screen.
  session++;
  clearTimeout(timer);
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

function showResult(code) {
  closeScanner();
  inventory.lookup(code.trim());
}

function captureFrame() {
  // Map the visible guide back to the video pixels, accounting for object-fit: cover.
  const box = $('.target').getBoundingClientRect();
  const view = video.getBoundingClientRect();
  const scale = Math.max(view.width/video.videoWidth, view.height/video.videoHeight);
  if (!scale || !box.width || !box.height) return false;
  const sw = box.width / scale, sh = box.height / scale;
  const w = Math.min(1152, Math.round(sw));
  const h = Math.round(w * sh/sw);
  if (frame.width !== w || frame.height !== h) {
    frame.width = w;
    frame.height = h;
  }
  context.drawImage(video, (video.videoWidth-sw)/2, (video.videoHeight-sh)/2, sw, sh, 0, 0, w, h);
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

async function loop(token, detector, misses = 0) {
  if (session !== token) return;
  if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
    try {
      if (captureFrame()) {
        let code, multiple = false;
        if (detector) {
          try {
            const hits = await withDeadline(detector.detect(frame), 700);
            if (session !== token) return;
            multiple = hits.length > 1;
            if (hits.length === 1) code = nativeCode(hits[0]);
          } catch {
            if (session !== token) return;
            detector = null;
          }
        }
        const hint = multiple ? 'Fit just one barcode inside the frame' : scanHint;
        if ($('#hint').textContent !== hint) $('#hint').textContent = hint;
        if (multiple) {
          misses = 0;
        } else {
          // A detector may silently miss formats it doesn't support. Check
          // periodically with ZXing, or every frame if native decoding fails.
          if (!code && (!detector || ++misses >= 3)) {
            misses = 0;
            if (window.ZXing) code = decodeWithZXing();
            else if (!detector) throw new Error('No barcode reader available');
          }
          if (code) {
            showResult(code);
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
  if (session === token) timer = setTimeout(() => loop(token, detector, misses), 150);
}

function cameraError(message) {
  stopCamera();
  $('.camera').classList.add('error');
  $('#hint').textContent = message;
  $('#retry').hidden = false;
}

async function startCamera() {
  screen('camera', 'Scan barcode');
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
    const feed = await navigator.mediaDevices.getUserMedia({
      video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},
      audio:false
    });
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
    $('#hint').textContent = scanHint;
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

$('#scan').onclick = $('#back').onclick = $('#retry').onclick = startCamera;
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
