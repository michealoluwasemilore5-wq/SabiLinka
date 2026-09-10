(() => {
  'use strict';

  // Keep the editor's source image small before it ever reaches an <img> or
  // canvas. Phone cameras can produce 8K/12K images which can exhaust the
  // Android browser's memory even when the final 320px crop is tiny.
  const CROP_SIZE = 320;
  const MAX_SOURCE_DIM = 900;
  const MAX_SOURCE_PIXELS = 810_000;
  let state = null;

  function ensureModal() {
    if (document.getElementById('sabiCropModal')) return document.getElementById('sabiCropModal');
    const modal = document.createElement('div');
    modal.id = 'sabiCropModal';
    modal.className = 'sabi-crop-modal';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="sabi-crop-backdrop" data-crop-cancel></div>
      <section class="sabi-crop-dialog" role="dialog" aria-modal="true" aria-labelledby="sabiCropTitle">
        <div class="sabi-crop-head"><div><span class="tag">Photo editor</span><h2 id="sabiCropTitle">Choose the part to show</h2></div><button type="button" class="sabi-crop-close" data-crop-cancel aria-label="Close">×</button></div>
        <p class="muted sabi-crop-help">Drag the photo to position it. Use the slider or buttons to zoom.</p>
        <div class="sabi-crop-stage" id="sabiCropStage"><img id="sabiCropImage" alt="Photo to crop"><div class="sabi-crop-mask"></div></div>
        <div class="sabi-crop-controls"><button type="button" class="btn outline" data-crop-zoom="-">−</button><input id="sabiCropZoom" type="range" min="1" max="3" step="0.01" value="1" aria-label="Zoom"><button type="button" class="btn outline" data-crop-zoom="+">+</button></div>
        <div class="sabi-crop-actions"><button type="button" class="btn outline" data-crop-cancel>Cancel</button><button type="button" class="btn primary" data-crop-save>Save crop</button></div>
      </section>`;
    document.body.appendChild(modal);
    modal.addEventListener('click', e => {
      if (e.target.closest('[data-crop-cancel]')) close(false);
      if (e.target.closest('[data-crop-save]')) close(true);
      const z = e.target.closest('[data-crop-zoom]');
      if (z && state) setZoom(state.zoom + (z.dataset.cropZoom === '+' ? .15 : -.15));
    });
    const stage = modal.querySelector('#sabiCropStage');
    stage.addEventListener('pointerdown', e => {
      if (!state) return;
      state.dragging = true; state.startX = e.clientX; state.startY = e.clientY; state.baseX = state.x; state.baseY = state.y;
      stage.setPointerCapture?.(e.pointerId);
    });
    stage.addEventListener('pointermove', e => {
      if (!state?.dragging) return;
      state.x = state.baseX + e.clientX - state.startX; state.y = state.baseY + e.clientY - state.startY; render();
    });
    stage.addEventListener('pointerup', () => { if (state) state.dragging = false; });
    stage.addEventListener('pointercancel', () => { if (state) state.dragging = false; });
    stage.addEventListener('wheel', e => { if (!state) return; e.preventDefault(); setZoom(state.zoom + (e.deltaY < 0 ? .08 : -.08)); }, {passive:false});
    modal.querySelector('#sabiCropZoom').addEventListener('input', e => setZoom(Number(e.target.value)));
    return modal;
  }

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function setZoom(z) {
    if (!state) return;
    state.zoom = clamp(z, 1, 3);
    document.getElementById('sabiCropZoom').value = String(state.zoom);
    constrain(); render();
  }
  function constrain() {
    if (!state) return;
    const base = Math.max(CROP_SIZE / state.img.naturalWidth, CROP_SIZE / state.img.naturalHeight);
    const w = state.img.naturalWidth * base * state.zoom, h = state.img.naturalHeight * base * state.zoom;
    const maxX = Math.max(0, (w - CROP_SIZE) / 2), maxY = Math.max(0, (h - CROP_SIZE) / 2);
    state.x = clamp(state.x, -maxX, maxX); state.y = clamp(state.y, -maxY, maxY);
  }
  function render() {
    if (!state) return;
    const img = state.img;
    const base = Math.max(CROP_SIZE / img.naturalWidth, CROP_SIZE / img.naturalHeight);
    img.style.width = `${img.naturalWidth * base * state.zoom}px`;
    img.style.height = `${img.naturalHeight * base * state.zoom}px`;
    img.style.transform = `translate(calc(-50% + ${state.x}px), calc(-50% + ${state.y}px))`;
  }

  async function prepareSource(file) {
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type)) {
      throw new Error('Use JPG, PNG or WebP images only.');
    }

    // Decode at a reduced size where supported. This is the important part:
    // the original 10–50MP camera image is never placed into the crop UI.
    if ('createImageBitmap' in window) {
      let bitmap = null;
      let blob = null;
      try {
        bitmap = await createImageBitmap(file, {
          resizeWidth: MAX_SOURCE_DIM,
          resizeHeight: MAX_SOURCE_DIM,
          imageOrientation: 'from-image',
          premultiplyAlpha: 'default',
          resizeQuality: 'high'
        });
        const width = bitmap.width;
        const height = bitmap.height;
        if ((width * height) > MAX_SOURCE_PIXELS) {
          bitmap.close?.(); bitmap = null;
          throw new Error('This photo is too large for this phone browser. Please choose a smaller photo or take a new photo with the camera.');
        }
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d', {alpha:false});
        if (!ctx) throw new Error('Your browser could not prepare this photo.');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, width, height);
        bitmap.close?.(); bitmap = null;
        blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .84));
        canvas.width = 1; canvas.height = 1;
        if (!blob) throw new Error('Your browser could not prepare this photo.');
        return URL.createObjectURL(blob);
      } catch (e) {
        bitmap?.close?.();
        if (blob) URL.revokeObjectURL(blob);
        // Continue to the small-file fallback below. We deliberately do not
        // try to decode a huge file after a memory-related bitmap failure.
        if (Number(file.size || 0) > 6 * 1024 * 1024) {
          throw new Error('This photo is too large for this phone browser. Please choose a smaller photo or take a new photo with the camera.');
        }
      }
    }

    // Older browsers: only allow reasonably small originals into <img>.
    // This avoids triggering the Android "not enough memory" decoder error.
    if (Number(file.size || 0) > 6 * 1024 * 1024) {
      throw new Error('This photo is too large for this phone browser. Please choose a smaller photo or take a new photo with the camera.');
    }
    return URL.createObjectURL(file);
  }

  async function open(file, options = {}) {
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type)) {
      throw new Error('Use JPG, PNG or WebP images only.');
    }
    const modal = ensureModal();
    const img = modal.querySelector('#sabiCropImage');
    const title = modal.querySelector('#sabiCropTitle');
    const mask = modal.querySelector('.sabi-crop-mask');
    title.textContent = options.title || 'Choose the part to show';
    mask.classList.toggle('square', options.shape !== 'circle');

    const sourceUrl = await prepareSource(file);
    return new Promise((resolve, reject) => {
      const cleanup = () => URL.revokeObjectURL(sourceUrl);
      img.onload = () => {
        state = { img, url: sourceUrl, resolve, reject, cleanup, zoom: 1, x: 0, y: 0, dragging: false, shape: options.shape || 'circle', maxChars: options.maxChars || 700000 };
        modal.hidden = false; document.body.classList.add('sabi-crop-open');
        setZoom(1); render();
        img.onload = null;
      };
      img.onerror = () => { cleanup(); reject(new Error('Could not read the selected photo.')); };
      img.src = sourceUrl;
    });
  }

  function close(save) {
    if (!state) return;
    const s = state; state = null;
    const modal = document.getElementById('sabiCropModal'); modal.hidden = true; document.body.classList.remove('sabi-crop-open');
    try {
      if (!save) { s.resolve(null); return; }
      const out = document.createElement('canvas'); out.width = CROP_SIZE; out.height = CROP_SIZE;
      const ctx = out.getContext('2d');
      if (!ctx) throw new Error('Your browser could not save the photo.');
      ctx.imageSmoothingQuality = 'high';
      if (s.shape === 'circle') { ctx.beginPath(); ctx.arc(CROP_SIZE/2, CROP_SIZE/2, CROP_SIZE/2, 0, Math.PI*2); ctx.closePath(); ctx.clip(); }
      const base = Math.max(CROP_SIZE / s.img.naturalWidth, CROP_SIZE / s.img.naturalHeight);
      const scale = base * s.zoom;
      const dw = s.img.naturalWidth * scale, dh = s.img.naturalHeight * scale;
      const dx = (CROP_SIZE - dw) / 2 + s.x, dy = (CROP_SIZE - dh) / 2 + s.y;
      ctx.drawImage(s.img, dx, dy, dw, dh);
      let q = .86, data = out.toDataURL('image/jpeg', q);
      const maxChars = Number(s.maxChars || 390000);
      while (data.length > maxChars && q > .35) { q -= .05; data = out.toDataURL('image/jpeg', q); }
      if (data.length > maxChars) throw new Error('The cropped photo is too large. Please choose another image.');
      s.resolve(data);
    } catch (e) { s.reject(e); }
    finally {
      s.cleanup?.();
      // Release the decoded image as soon as the crop is finished.
      s.img.removeAttribute('src');
      s.img.removeAttribute('style');
    }
  }
  window.SabiLinkaCropper = { open };
})();
