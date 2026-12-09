'use strict';
// DeckFriend: interface (editor visual dos botões, configurações e cliente do OBS)
(async function () {
  const deck = window.deck;
  const $ = s => document.querySelector(s);
  const PER_PAGE = 6;
  const MAX_PAGES = 8; // páginas + pastas

  let cfg = await deck.getCfg();
  // idioma: o que estiver salvo, senão o do Windows
  const autoLang = String(navigator.language || '').toLowerCase().startsWith('pt') ? 'pt' : 'en';
  window.I18N.setLang(cfg.lang || autoLang);
  const T = s => window.I18N.tr(s);
  let page = 0;
  let sel = 0;
  let lit = new Map(await deck.litGet());
  let connected = false;
  const isWin = (await deck.platform()) === 'win32';

  const isFolder = p => !!p && p.kind === 'pasta';
  function deckOrder() {
    const nav = [], fol = [];
    cfg.pages.forEach((p, i) => (isFolder(p) ? fol : nav).push(i));
    return { order: nav.concat(fol), nav: nav.length };
  }
  const deckGi = (ci, s) => deckOrder().order.indexOf(ci) * PER_PAGE + s;
  const normalPages = () => cfg.pages.map((p, i) => [i, p]).filter(([, p]) => !isFolder(p));
  const folders = () => cfg.pages.map((p, i) => [i, p]).filter(([, p]) => isFolder(p));
  const pageName = ci => isFolder(cfg.pages[ci]) ? (cfg.pages[ci].name || 'Pasta') : 'Página ' + (normalPages().findIndex(([i]) => i === ci) + 1);
  const blankButtons = () => Array.from({ length: PER_PAGE }, () => ({ label: '', color: '#19c3b1', icon: 0, action: { type: 'nada' }, toggle: false }));

  const save = (() => { let t; return () => { clearTimeout(t); t = setTimeout(async () => { await buildImages(); deck.setCfg(cfg); }, 350); }; })();
  const cur = () => cfg.pages[page].buttons[sel];
  const ascii = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '').replace(/,/g, ' ');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function toast(msg, type = '') {
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = msg;
    $('#toasts').append(t);
    setTimeout(() => t.remove(), 3500);
  }

  // cor de texto igual à do UNO (cálculo em RGB565)
  function fgFor(hex) {
    const n = parseInt((hex || '#19c3b1').slice(1), 16);
    const r = ((n >> 19) & 31) * 2, g = (n >> 10) & 63, b = ((n >> 3) & 31) * 2;
    return (r * 299 + g * 587 + b * 114) / 1000 > 38 ? '#000' : '#fff';
  }

  // ---------------------------------------------------------- imagens próprias
  // O UNO não guarda imagem (só 2 KB de RAM). O app prepara cada uma já no tamanho certo,
  // misturada com a cor do botão e comprimida (RLE), e manda pela serial quando a página aparece.
  // GIF: cada quadro é preparado aqui; o app do PC manda só o que muda de um quadro pro outro.
  const CELL = { land: { w: 98, h: 96 }, port: { w: 111, h: 88 } };
  const cellDims = () => (((cfg.rotation | 0) & 1) ? CELL.land : CELL.port);
  const MAX_FILE = 4 * 1024 * 1024;
  const MAX_FRAMES = 40;
  const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Não consegui abrir essa imagem')); i.src = src; });
  const readAsDataURL = file => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Não consegui ler o arquivo')); r.readAsDataURL(file); });
  const isGif = src => /^data:image\/gif/i.test(src || '');

  async function fileToSrc(file) {
    if (!/^image\//.test(file.type)) throw new Error('Isso não é uma imagem');
    if (file.size > MAX_FILE) throw new Error('Imagem grande demais (máximo 4 MB)');
    const url = await readAsDataURL(file);
    if (file.type === 'image/gif') return url; // mantém o GIF original pra animar
    const img = await loadImg(url);
    const iw = img.width || 256, ih = img.height || 256;
    const k = Math.min(1, 256 / Math.max(iw, ih));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(iw * k));
    c.height = Math.max(1, Math.round(ih * k));
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  }

  async function sourceFrames(src) {
    if (isGif(src) && 'ImageDecoder' in window) {
      const data = await (await fetch(src)).arrayBuffer();
      const dec = new window.ImageDecoder({ data, type: 'image/gif' });
      await dec.tracks.ready;
      const n = dec.tracks.selectedTrack.frameCount || 1;
      const step = Math.max(1, Math.ceil(n / MAX_FRAMES));
      const frames = [];
      for (let i = 0; i < n; i += step) {
        const { image } = await dec.decode({ frameIndex: i });
        const bmp = await createImageBitmap(image);
        const d = Math.round(((image.duration || 100000) / 1000) * step);
        image.close();
        frames.push({ img: bmp, d: Math.max(70, d) });
      }
      dec.close();
      return frames;
    }
    return [{ img: await loadImg(src), d: 0 }];
  }

  function imgDims(b) {
    const c = cellDims();
    if (b.imgMode === 'full') return { w: c.w, h: c.h };
    const max = b.label ? Math.min(c.w - 16, c.h - 36) : Math.min(c.w, c.h) - 14;
    const sz = Math.max(16, Math.round(max * (b.imgScale || 70) / 100));
    return { w: sz, h: sz };
  }

  // desenha um quadro já do tamanho do deck e devolve em RGB565
  function drawFrame(src, b, W, H) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = b.color;
    g.fillRect(0, 0, W, H);
    let im = src;
    const iw = src.width || W, ih = src.height || H;
    if (b.imgTint) {
      const t = document.createElement('canvas');
      t.width = iw;
      t.height = ih;
      const tg = t.getContext('2d');
      tg.drawImage(src, 0, 0, iw, ih);
      tg.globalCompositeOperation = 'source-in';
      tg.fillStyle = fgFor(b.color);
      tg.fillRect(0, 0, iw, ih);
      im = t;
    }
    const full = b.imgMode === 'full';
    const k = full && b.imgFit !== 'caber' ? Math.max(W / iw, H / ih) : Math.min(W / iw, H / ih);
    g.imageSmoothingQuality = 'high';
    g.drawImage(im, (W - iw * k) / 2, (H - ih * k) / 2, iw * k, ih * k);
    if (full && b.label) { // no botão inteiro o nome vai desenhado na própria imagem (com acento!)
      g.font = `bold ${b.label.length > 9 ? 12 : 15}px "Segoe UI", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.lineJoin = 'round';
      g.lineWidth = 3.5;
      g.strokeStyle = 'rgba(0,0,0,.85)';
      g.fillStyle = '#fff';
      g.strokeText(b.label, W / 2, H - 9, W - 8);
      g.fillText(b.label, W / 2, H - 9, W - 8);
    }
    const d = g.getImageData(0, 0, W, H).data;
    const out = new Uint16Array(W * H);
    const R = 10;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (full) { // cantos arredondados: fora do raio vira preto (fundo do deck)
          const cx = x < R ? R : x >= W - R ? W - R - 1 : x;
          const cy = y < R ? R : y >= H - R ? H - R - 1 : y;
          if ((x - cx) ** 2 + (y - cy) ** 2 > R * R) { out[i] = 0; continue; }
        }
        out[i] = ((d[i * 4] >> 3) << 11) | ((d[i * 4 + 1] >> 2) << 5) | (d[i * 4 + 2] >> 3);
      }
    }
    return out;
  }

  function rleB64(px) {
    const out = [];
    let prev = -1, cnt = 0;
    for (const v of px) {
      if (v === prev && cnt < 255) cnt++;
      else { if (cnt) out.push(cnt, prev >> 8, prev & 255); prev = v; cnt = 1; }
    }
    if (cnt) out.push(cnt, prev >> 8, prev & 255);
    let bin = '';
    for (let i = 0; i < out.length; i += 8192) bin += String.fromCharCode.apply(null, out.slice(i, i + 8192));
    return btoa(bin);
  }

  // ícone embutido vira SVG colorido -> imagem (o firmware 13+ não desenha ícone sozinho: economiza ~3 KB)
  function iconSrc(b) {
    const it = window.DECK_ICONS.find(x => x[0] === b.icon);
    if (!it || !it[2]) return null;
    const fg = fgFor(b.color);
    const body = it[2].replace(/var\(--bg\)/g, b.color).replace(/currentColor/g, fg);
    return 'data:image/svg+xml;base64,' + btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="128" height="128" fill="${fg}">${body}</svg>`);
  }
  async function makeIcon(b) {
    if (b.img && !b.imgSrc) b.imgSrc = b.img; // configuração da v0.2/0.3
    delete b.img; delete b.imgRle; delete b.imgSize;
    const src = b.imgSrc || (b.icon ? iconSrc(b) : null);
    if (!src) { delete b.imgFrames; delete b.imgKey; delete b.imgW; delete b.imgH; delete b.imgFull; return; }
    // ícone embutido: modo ícone, tamanho fixo, já vem na cor certa
    const v = b.imgSrc ? b : { ...b, imgMode: 'icon', imgScale: 62, imgTint: false };
    const { w, h } = imgDims(v);
    const key = [src.length, src.slice(-48), b.color, w, h, v.imgMode, v.imgFit, !!v.imgTint, v.imgMode === 'full' ? b.label : '', b.imgSrc ? '' : 'ic' + b.icon].join('|');
    b.imgFull = !!(b.imgSrc && b.imgMode === 'full');
    if (b.imgKey === key && b.imgFrames && b.imgFrames.length) return;
    const frames = await sourceFrames(src);
    b.imgFrames = frames.map(f => ({ rle: rleB64(drawFrame(f.img, v, w, h)), d: f.d }));
    b.imgW = w;
    b.imgH = h;
    b.imgKey = key;
  }
  async function buildImages() {
    for (const b of cfg.pages.flatMap(p => p.buttons)) {
      try { await makeIcon(b); } catch (e) { b.imgSrc = null; delete b.imgFrames; toast(e.message, 'err'); }
    }
  }
  async function setImage(b, file) {
    try {
      b.imgSrc = await fileToSrc(file);
      b.icon = 0;
      if (!b.imgMode) b.imgMode = 'icon';
      if (!b.imgScale) b.imgScale = 75;
      if (isGif(b.imgSrc) && !('ImageDecoder' in window)) toast('Esse computador não consegue animar o GIF: vai só o primeiro quadro.', 'err');
      save();
      renderAll();
    } catch (e) { toast(e.message, 'err'); }
  }
  function iconHtml(b, fg, scale = 1.5) {
    if (b.imgSrc && b.imgMode !== 'full') {
      const { w } = imgDims(b);
      const px = Math.round(w * scale);
      return b.imgTint
        ? `<div class="tint" style="width:${px}px;height:${px}px;background:${fg};-webkit-mask-image:url(${b.imgSrc});mask-image:url(${b.imgSrc})"></div>`
        : `<img src="${b.imgSrc}" style="width:${px}px;height:${px}px" alt="">`;
    }
    return b.icon ? window.deckIconSvg(b.icon, 40) : '';
  }
  function fullHtml(b, fg) {
    const fit = b.imgFit === 'caber' ? 'contain' : 'cover';
    const pic = b.imgTint
      ? `<div class="full tint" style="background:${fg};-webkit-mask-image:url(${b.imgSrc});mask-image:url(${b.imgSrc});-webkit-mask-size:${fit};mask-size:${fit}"></div>`
      : `<img class="full" src="${b.imgSrc}" style="object-fit:${fit}" alt="">`;
    return pic + (b.label ? `<div class="flabel">${esc(b.label)}</div>` : '');
  }


  // ---------------------------------------------------------- botões vivos
  // Relógio, CPU, RAM, música e dado: desenhados aqui num canvas e mandados pro deck como imagem.
  const LIVE_TYPES = [['', 'Não (botão normal)'], ['relogio', 'Relógio'], ['cpu', 'Uso da CPU'], ['ram', 'Uso da RAM'], ['musica', 'Música tocando (Windows)'], ['visualizador', 'Visualizador de música'], ['dado', 'Dado de RPG']];
  const DICE = [4, 6, 8, 10, 12, 20, 100];
  const isLive = b => !!(b && b.live && b.live.type);
  const liveState = { data: { cpu: 0, ram: 0, music: null }, dice: new Map(), lastKey: new Map(), deckCi: null };
  const DIAS = window.I18N.lang === 'en' ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] : ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

  function liveContent(b, ci, s) {
    const L = b.live, d = liveState.data;
    const lbl = b.label;
    if (L.type === 'relogio') {
      const t = new Date();
      const dd = String(t.getDate()).padStart(2, '0'), mm = String(t.getMonth() + 1).padStart(2, '0');
      return { top: lbl || DIAS[t.getDay()] + ' ' + (window.I18N.lang === 'en' ? mm + '/' + dd : dd + '/' + mm), big: String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0') };
    }
    if (L.type === 'cpu') return { top: lbl || 'CPU', big: d.cpu + '%', bar: d.cpu / 100 };
    if (L.type === 'ram') return { top: lbl || 'RAM', big: d.ram + '%', bar: d.ram / 100, sub: d.ramUsedGb ? d.ramUsedGb.toFixed(1) + ' / ' + Math.round(d.ramTotalGb) + ' GB' : '' };
    if (L.type === 'musica') {
      const m = d.music;
      if (!m || !m.title) return { top: lbl || '♪', mid: T('Nada tocando') };
      return { top: (m.playing ? '▶ ' : '❚❚ ') + (lbl || ''), mid: m.title, sub: m.artist || '' };
    }
    if (L.type === 'dado') {
      const v = liveState.dice.get(ci + ':' + s);
      return { top: lbl || 'd' + (L.sides || 20), big: v == null ? '?' : String(v), sub: v == null ? T('toque pra rolar') : 'd' + (L.sides || 20) };
    }
    return { big: '?' };
  }

  function fitText(g, text, maxW, size, weight = 'bold') {
    let sz = size;
    do { g.font = `${weight} ${sz}px "Segoe UI", sans-serif`; sz--; } while (g.measureText(text).width > maxW && sz > 8);
  }
  function wrap2(g, text, maxW) {
    const words = String(text).split(/\s+/);
    const lines = [''];
    for (const w of words) {
      const t = lines[lines.length - 1] ? lines[lines.length - 1] + ' ' + w : w;
      if (g.measureText(t).width <= maxW || !lines[lines.length - 1]) lines[lines.length - 1] = t;
      else if (lines.length < 2) lines.push(w);
      else { lines[1] = lines[1].replace(/.?$/, '…'); break; }
    }
    return lines;
  }

  function drawLiveCanvas(b, ci, s) {
    const { w: W, h: H } = cellDims();
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    const fg = fgFor(b.color);
    g.fillStyle = b.color;
    g.fillRect(0, 0, W, H);
    if (b.live.type === 'visualizador') { // 8 barras + pico; alturas em degraus de 4 px (comprime muito melhor)
      const N = 8, gap = 3, x0 = 8, top = b.label ? 24 : 10, bottom = H - 10;
      const bw = Math.floor((W - x0 * 2 - gap * (N - 1)) / N);
      const area = bottom - top;
      if (b.label) { g.fillStyle = fg; g.globalAlpha = 0.8; fitText(g, b.label, W - 12, 12, '600'); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(b.label, W / 2, 12); g.globalAlpha = 1; }
      const key = [];
      for (let i = 0; i < N; i++) {
        const h = Math.round((viz.bands[i] || 0) * area / 4) * 4;
        const ph = Math.round((viz.peaks[i] || 0) * area / 4) * 4;
        const x = x0 + i * (bw + gap);
        g.fillStyle = fg;
        g.fillRect(x, bottom - h, bw, h);
        if (ph > h + 3) { g.globalAlpha = 0.6; g.fillRect(x, bottom - ph - 2, bw, 2); g.globalAlpha = 1; }
        key.push(h, ph);
      }
      return { c, W, H, key: key.join(',') + b.color + W + (b.label || '') };
    }
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const k = liveContent(b, ci, s);
    if (k.top) { fitText(g, k.top, W - 12, 13, '600'); g.globalAlpha = 0.8; g.fillText(k.top, W / 2, 14); g.globalAlpha = 1; }
    if (k.big) { fitText(g, k.big, W - 10, k.big.length > 3 ? 30 : 40); g.fillText(k.big, W / 2, H / 2 + 2); }
    if (k.mid) {
      g.font = 'bold 14px "Segoe UI", sans-serif';
      const lines = wrap2(g, k.mid, W - 10);
      lines.forEach((ln, i) => g.fillText(ln, W / 2, H / 2 - (lines.length - 1) * 8 + i * 17));
    }
    if (k.sub) { fitText(g, k.sub, W - 10, 11, '500'); g.globalAlpha = 0.75; g.fillText(k.sub, W / 2, H - (k.bar != null ? 22 : 12)); g.globalAlpha = 1; }
    if (k.bar != null) {
      const bw = W - 20, by = H - 13;
      g.globalAlpha = 0.3;
      g.fillRect(10, by, bw, 6);
      g.globalAlpha = 1;
      g.fillStyle = k.bar > 0.85 ? '#ff4040' : fg;
      g.fillRect(10, by, Math.max(2, bw * Math.min(1, k.bar)), 6);
    }
    return { c, W, H, key: JSON.stringify(k) + b.color + W };
  }

  function canvasRle(c, W, H) {
    const d = c.getContext('2d').getImageData(0, 0, W, H).data;
    const px = new Uint16Array(W * H);
    const R = 10;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const cx = x < R ? R : x >= W - R ? W - R - 1 : x;
      const cy = y < R ? R : y >= H - R ? H - R - 1 : y;
      if ((x - cx) ** 2 + (y - cy) ** 2 > R * R) { px[i] = 0; continue; }
      px[i] = ((d[i * 4] >> 3) << 11) | ((d[i * 4 + 1] >> 2) << 5) | (d[i * 4 + 2] >> 3);
    }
    return rleB64(px);
  }

  async function updateLive(force) {
    const ci = liveState.deckCi;
    if (ci == null || !connected || !cfg.pages[ci]) return;
    for (const [s, b] of cfg.pages[ci].buttons.entries()) {
      if (!isLive(b) || b.live.type === 'visualizador') continue;
      const k = ci + ':' + s;
      const r = drawLiveCanvas(b, ci, s);
      if (!force && liveState.lastKey.get(k) === r.key) continue;
      liveState.lastKey.set(k, r.key);
      const ok = await deck.liveFrame({ ci, s, w: r.W, h: r.H, rle: canvasRle(r.c, r.W, r.H) });
      if (!ok) liveState.lastKey.delete(k); // descartado (deck ocupado): tenta de novo na próxima
    }
  }
  setInterval(() => { updateLive(false); if (cfg.pages[page] && cfg.pages[page].buttons.some(isLive)) renderDevice(); }, 1000);
  // visualizador: captura o som que está saindo do PC e calcula 8 faixas de frequência
  const viz = { stream: null, ctx: null, an: null, data: null, bands: new Array(8).fill(0), peaks: new Array(8).fill(0), starting: false, idleSince: 0, failed: false };
  window.__startViz = async () => {
    if (viz.stream || viz.starting) return;
    viz.starting = true;
    try {
      const st = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      st.getVideoTracks().forEach(t => t.stop()); // só o som interessa
      if (!st.getAudioTracks().length) throw new Error('o Windows não liberou o som');
      viz.stream = st;
      viz.ctx = new AudioContext();
      const src = viz.ctx.createMediaStreamSource(new MediaStream(st.getAudioTracks()));
      viz.an = viz.ctx.createAnalyser();
      viz.an.fftSize = 1024;
      viz.an.smoothingTimeConstant = 0.65;
      src.connect(viz.an);
      viz.data = new Uint8Array(viz.an.frequencyBinCount);
      viz.failed = false;
    } catch (e) {
      if (!viz.failed) toast('Visualizador: não consegui capturar o som do PC (' + (e.message || e) + ')', 'err');
      viz.failed = true;
    } finally { viz.starting = false; }
  };
  function stopViz() {
    if (viz.stream) viz.stream.getTracks().forEach(t => t.stop());
    if (viz.ctx) viz.ctx.close();
    viz.stream = viz.ctx = viz.an = null;
    viz.bands.fill(0);
    viz.peaks.fill(0);
  }
  function vizBands() {
    if (!viz.an) return;
    viz.an.getByteFrequencyData(viz.data);
    const ny = viz.ctx.sampleRate / 2, n = viz.data.length;
    const edges = [40, 90, 180, 350, 700, 1400, 2800, 5600, 12000];
    for (let b = 0; b < 8; b++) {
      const i0 = Math.max(1, Math.floor(edges[b] / ny * n)), i1 = Math.max(i0 + 1, Math.floor(edges[b + 1] / ny * n));
      let m = 0;
      for (let i = i0; i < i1 && i < n; i++) m = Math.max(m, viz.data[i]);
      const v = Math.min(1, Math.max(0, (m - 60) / 170)); // corta o chiado de fundo
      viz.bands[b] = v;
      viz.peaks[b] = Math.max(v, viz.peaks[b] - 0.025);
    }
  }
  let vizBusy = false;
  setInterval(async () => {
    const ci = liveState.deckCi;
    const onDeck = connected && ci != null && cfg.pages[ci] && cfg.pages[ci].buttons.some(b => isLive(b) && b.live.type === 'visualizador');
    const inApp = cfg.pages[page] && cfg.pages[page].buttons.some(b => isLive(b) && b.live.type === 'visualizador');
    if (!onDeck && !inApp) {
      if (viz.stream && Date.now() - viz.idleSince > 5000) stopViz();
      return;
    }
    viz.idleSince = Date.now();
    if (!viz.stream && !viz.starting && !viz.failed && Date.now() - (viz.askedAt || 0) > 4000) { viz.askedAt = Date.now(); deck.vizStart(); }
    vizBands();
    // prévia no app
    document.querySelectorAll('img[data-viz]').forEach(img => {
      const [pci, ps] = img.dataset.viz.split(':').map(Number);
      const b = cfg.pages[pci] && cfg.pages[pci].buttons[ps];
      if (b && isLive(b)) img.src = drawLiveCanvas(b, pci, ps).c.toDataURL();
    });
    if (!onDeck || vizBusy) return;
    vizBusy = true;
    try {
      for (const [s2, b] of cfg.pages[ci].buttons.entries()) {
        if (!isLive(b) || b.live.type !== 'visualizador') continue;
        const k = ci + ':' + s2;
        const r = drawLiveCanvas(b, ci, s2);
        if (liveState.lastKey.get(k) === r.key) continue;
        const ok = await deck.liveFrame({ ci, s: s2, w: r.W, h: r.H, rle: canvasRle(r.c, r.W, r.H) });
        if (ok) liveState.lastKey.set(k, r.key);
      }
    } finally { vizBusy = false; }
  }, 50);

  deck.onLiveData(d => { liveState.data = Object.assign(liveState.data, d); });
  deck.onLiveRefresh(ci => { liveState.deckCi = ci; liveState.lastKey.clear(); updateLive(true); });
  deck.onLiveRoll(async ({ ci, s, value, sides }) => {
    const k = ci + ':' + s;
    for (let n = 0; n < 5; n++) { // animação: números aleatórios antes do resultado
      liveState.dice.set(k, 1 + Math.floor(Math.random() * sides));
      await updateLive(false);
      if (ci === page) renderDevice();
      await new Promise(r => setTimeout(r, 70));
    }
    liveState.dice.set(k, value);
    await updateLive(false);
    if (ci === page) renderDevice();
  });
  deck.onAnimStats(st => {
    const el = $('#animStats');
    if (!el) return;
    el.textContent = st ? `GIF: ${st.fps} quadros/s · ${st.bytes} bytes/quadro${st.gifs > 1 ? ' · ' + st.gifs + ' GIFs' : ''}` : '';
  });

  // ---------------------------------------------------------- pré-visualização
  // ---------- mover / duplicar botões entre páginas ----------
  const isEmptyBtn = b => !b || (!b.label && !b.icon && !b.imgSrc && !isLive(b) && (!b.action || b.action.type === 'nada'));
  const firstEmpty = ci => cfg.pages[ci].buttons.findIndex(isEmptyBtn);
  const dragData = e => { try { return JSON.parse(e.dataTransfer.getData('text/plain')); } catch { return null; } };
  // copy = duplicar em vez de mover; devolve o espaço usado ou -1 se a página estiver cheia
  function sendTo(fromCi, fromS, toCi, toS = null, copy = false) {
    const src = cfg.pages[fromCi].buttons[fromS];
    const dest = cfg.pages[toCi].buttons;
    const slot = toS == null ? firstEmpty(toCi) : toS;
    if (slot < 0) return -1;
    if (copy) dest[slot] = JSON.parse(JSON.stringify(src));
    else if (fromCi === toCi) [dest[fromS], dest[slot]] = [dest[slot], dest[fromS]];
    else { const old = dest[slot]; dest[slot] = src; cfg.pages[fromCi].buttons[fromS] = isEmptyBtn(old) ? blankButtons()[0] : old; }
    return slot;
  }
  let tabHover = null;

  function renderPages() {
    const box = $('#pages');
    box.innerHTML = '';
    const tab = (ci, text) => {
      const b = document.createElement('button');
      b.textContent = text;
      if (ci === page) b.className = 'on';
      b.onclick = () => { page = ci; sel = 0; renderAll(); };
      // arrastar um botão até a aba: solta = vai pro primeiro espaço vazio; segura = abre a página
      b.ondragover = e => { e.preventDefault(); b.classList.add('drag-over'); };
      b.ondragenter = () => {
        clearTimeout(tabHover);
        if (ci !== page) tabHover = setTimeout(() => { page = ci; sel = 0; renderPages(); renderDevice(); renderPageCard(); renderEditor(); }, 650);
      };
      b.ondragleave = () => { b.classList.remove('drag-over'); clearTimeout(tabHover); };
      b.ondrop = e => {
        e.preventDefault();
        clearTimeout(tabHover);
        const d = dragData(e);
        if (!d || d.ci == null || d.ci === ci) return renderPages();
        const slot = sendTo(d.ci, d.s, ci);
        if (slot < 0) { toast(`${pageName(ci)} está cheia. Segure em cima da aba pra abrir e solte em cima de um botão pra trocar.`, 'err'); return renderPages(); }
        toast(`Movido para ${pageName(ci)}`);
        page = ci;
        sel = slot;
        save();
        renderAll();
      };
      box.append(b);
    };
    normalPages().forEach(([ci]) => tab(ci, pageName(ci)));
    folders().forEach(([ci, p]) => tab(ci, '📁 ' + (p.name || 'Pasta')));
    if (cfg.pages.length < MAX_PAGES) {
      for (const [kind, text] of [['pagina', '+ página'], ['pasta', '+ pasta']]) {
        const add = document.createElement('button');
        add.className = 'add';
        add.textContent = text;
        add.onclick = () => {
          const np = { buttons: blankButtons() };
          if (kind === 'pasta') { np.kind = 'pasta'; np.name = 'Pasta ' + (folders().length + 1); }
          cfg.pages.push(np);
          page = cfg.pages.length - 1;
          sel = 0;
          save();
          renderAll();
        };
        box.append(add);
      }
    }
    if (cfg.pages.length > 1 && !(normalPages().length === 1 && !isFolder(cfg.pages[page]))) {
      const del = document.createElement('button');
      del.className = 'del';
      del.textContent = isFolder(cfg.pages[page]) ? 'apagar pasta' : 'apagar página';
      del.onclick = () => {
        if (!confirm(`Apagar "${pageName(page)}" e os botões dela?`)) return;
        removePage(page);
        page = deckOrder().order[0];
        sel = 0;
        save();
        renderAll();
      };
      box.append(del);
    }
  }

  // apaga uma página e conserta os botões que apontavam pra páginas depois dela
  function removePage(ci) {
    cfg.pages.splice(ci, 1);
    const fix = a => {
      if (!a) return;
      if (a.type === 'pagina' && a.page) { if (a.page - 1 === ci) a.page = 1; else if (a.page - 1 > ci) a.page--; }
      if (a.type === 'pasta' && a.folder != null) { if (a.folder === ci) a.type = 'nada'; else if (a.folder > ci) a.folder--; }
      if (a.type === 'macro') (a.steps || []).forEach(fix);
    };
    cfg.pages.forEach(p => p.buttons.forEach(b => fix(b.action)));
  }

  // configurações da página: nome da pasta e "abrir sozinha com o programa"
  function renderPageCard() {
    const box = $('#pageCard');
    if (!box) return;
    const p = cfg.pages[page];
    box.innerHTML = `<div class="card-title">${esc(pageName(page))}</div>`;
    if (isFolder(p)) {
      box.append(field('Nome da pasta', input(p.name, v => { p.name = v; save(); renderPages(); }, { maxLength: 20 }),
        'Abra a pasta com um botão "Abrir pasta". No deck, a seta da esquerda volta.'));
    }
    const apps = input(p.apps, v => { p.apps = v; save(); }, { placeholder: 'obs64, Discord, Code', spellcheck: false });
    const now = document.createElement('button');
    now.className = 'btn';
    now.textContent = 'Pegar o programa em foco';
    now.onclick = async () => {
      if (!isWin) return toast('Só funciona no Windows por enquanto', 'err');
      for (let k = 3; k > 0; k--) { now.textContent = `Clique no programa… ${k}`; await new Promise(r => setTimeout(r, 1000)); }
      const name = await deck.foregroundApp();
      now.textContent = 'Pegar o programa em foco';
      if (!name || /^(deckfriend|electron)$/i.test(name)) return toast('Não deu tempo de trocar de programa. Tente de novo.', 'err');
      const list = String(p.apps || '').split(',').map(x => x.trim()).filter(Boolean);
      if (!list.some(x => x.toLowerCase() === name.toLowerCase())) list.push(name);
      p.apps = list.join(', ');
      apps.value = p.apps;
      save();
      toast(`"${name}" adicionado`);
    };
    const r = document.createElement('div');
    r.className = 'row';
    r.append(apps, now);
    box.append(field('Abrir sozinha quando eu estiver usando', r,
      'Nome do programa, como aparece no Gerenciador de Tarefas (sem .exe). Quando você sai dele, o deck volta pra onde estava.'));
  }

  function barText() {
    if (cfg.barMode === 'texto') return ascii(cfg.barText).slice(0, 23) || 'DeckFriend';
    if (cfg.barMode === 'relogio') { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
    return 'DeckFriend';
  }

  function renderDevice() {
    const dev = $('#device');
    const rot = (cfg.rotation | 0) & 3;
    dev.className = 'device ' + (rot & 1 ? 'land' : 'port');
    $('#barMsg').textContent = barText();
    $('#onlineDot').className = 'online' + (connected ? ' on' : '');
    const navs = normalPages().map(([i]) => i);
    const inFolder = isFolder(cfg.pages[page]);
    const pos = navs.indexOf(page);
    const multi = navs.length > 1;
    $('#prevPage').className = 'arrow' + (inFolder ? '' : !multi ? ' hide' : pos === 0 ? ' off' : '');
    $('#prevPage').textContent = inFolder ? '◀ voltar' : '◀';
    $('#nextPage').className = 'arrow' + (inFolder || !multi ? ' hide' : pos === navs.length - 1 ? ' off' : '');
    $('#dots').innerHTML = !inFolder && multi ? navs.map(i => `<i class="${i === page ? 'on' : ''}"></i>`).join('') : '';
    dev.style.filter = (cfg.brightness || 100) < 100 ? `brightness(${cfg.brightness}%)` : '';
    const grid = $('#grid');
    grid.innerHTML = '';
    cfg.pages[page].buttons.forEach((b, s) => {
      const gi = deckGi(page, s);
      const cell = document.createElement('div');
      const used = b.label || b.icon || b.imgSrc || isLive(b);
      cell.className = 'cell' + (used ? '' : ' empty') + (s === sel ? ' sel' : '') + (lit.get(gi) ? ' lit' : '');
      cell.draggable = true;
      if (used) {
        const fg = fgFor(b.color);
        cell.style.background = b.color;
        cell.style.color = fg;
        cell.style.setProperty('--bg', b.color);
        const label = ascii(b.label).slice(0, 11);
        if (isLive(b)) cell.innerHTML = `<img class="full" ${b.live.type === 'visualizador' ? `data-viz="${page}:${s}"` : ''} src="${drawLiveCanvas(b, page, s).c.toDataURL()}" alt="">`;
        else if (b.imgSrc && b.imgMode === 'full') cell.innerHTML = fullHtml(b, fg);
        else cell.innerHTML = iconHtml(b, fg) + (label ? `<div class="lbl${label.length > 7 ? ' small' : ''}">${esc(label)}</div>` : '');
      }
      cell.onclick = () => { sel = s; renderDevice(); renderEditor(); };
      cell.ondblclick = () => { if (used) deck.test(gi); };
      cell.ondragstart = e => { e.dataTransfer.setData('text/plain', JSON.stringify({ ci: page, s })); e.dataTransfer.effectAllowed = 'move'; };
      cell.ondragover = e => { e.preventDefault(); cell.classList.add('drag-over'); };
      cell.ondragleave = () => cell.classList.remove('drag-over');
      cell.ondrop = e => {
        e.preventDefault();
        cell.classList.remove('drag-over');
        const file = e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) { sel = s; setImage(b, file); return; }  // arrastou uma imagem do computador
        const d = dragData(e);
        if (!d || d.ci == null || (d.ci === page && d.s === s)) return renderDevice();
        sendTo(d.ci, d.s, page, s); // mesma página ou outra: troca de lugar
        sel = s;
        save();
        renderAll();
      };
      grid.append(cell);
    });
  }
  $('#prevPage').onclick = () => {
    const navs = normalPages().map(([i]) => i);
    const pos = navs.indexOf(page);
    if (isFolder(cfg.pages[page])) page = navs[0];
    else if (pos > 0) page = navs[pos - 1];
    else return;
    sel = 0;
    renderAll();
  };
  $('#nextPage').onclick = () => {
    const navs = normalPages().map(([i]) => i);
    const pos = navs.indexOf(page);
    if (pos >= 0 && pos < navs.length - 1) { page = navs[pos + 1]; sel = 0; renderAll(); }
  };

  // ---------------------------------------------------------- editor do botão
  const SWATCHES = ['#19c3b1', '#1db954', '#5865f2', '#9146ff', '#007acc', '#ff0000', '#c81421', '#f58d00', '#ffd400', '#ff4fa3', '#ffffff', '#3a4650', '#1a1a1a'];
  const ACTIONS = [
    ['nada', 'Nada'], ['midia', 'Mídia e volume'], ['atalho', 'Atalho de teclado'], ['texto', 'Digitar um texto'],
    ['abrir', 'Abrir programa ou arquivo'], ['site', 'Abrir site'], ['comando', 'Rodar comando'], ['obs', 'OBS Studio'], ['sharevision', 'ShareVision (tela na TV)'],
    ['pagina', 'Ir para página'], ['pasta', 'Abrir pasta'], ['macro', 'Macro (várias ações em sequência)'], ['tela', 'Apagar / acender a tela'], ['touchpad', 'Modo touchpad (a tela vira mouse)']
  ];
  const STEP_TYPES = ACTIONS.filter(([v]) => !['nada', 'macro'].includes(v)).concat([['esperar', 'Esperar um tempo']]);
  function newAction(v) {
    const a = { type: v };
    if (v === 'midia') a.key = 'playpause';
    if (v === 'obs') a.op = 'gravar';
    if (v === 'sharevision') a.op = 'alternar';
    if (v === 'pagina') a.page = (normalPages()[0] || [0])[0] + 1;
    if (v === 'pasta' && folders().length) a.folder = folders()[0][0];
    if (v === 'macro') a.steps = [];
    if (v === 'esperar') a.ms = 1000;
    return a;
  }
  const MEDIA = [['playpause', 'Play / Pause'], ['next', 'Próxima faixa'], ['prev', 'Faixa anterior'], ['stop', 'Parar'], ['volup', 'Volume +'], ['voldown', 'Volume -'], ['mute', 'Mudo']];
  const SV_OPS = [['alternar', 'Transmitir / parar (liga/desliga)'], ['transmitir', 'Transmitir pra TV'], ['parar', 'Parar a transmissão']];
  const OBS_OPS = [['gravar', 'Gravar (liga/desliga)'], ['live', 'Transmitir (liga/desliga)'], ['cena', 'Trocar de cena'], ['mutar', 'Mutar fonte de áudio'], ['replay', 'Salvar replay']];

  function field(label, input, hint) {
    const f = document.createElement('label');
    f.className = 'field';
    f.innerHTML = `<span>${esc(label)}</span>`;
    f.append(input);
    if (hint) { const h = document.createElement('span'); h.className = 'muted small'; h.textContent = hint; f.append(h); }
    return f;
  }
  function input(value, oninput, attrs = {}) {
    const i = document.createElement(attrs.tag || 'input');
    delete attrs.tag;
    Object.assign(i, attrs);
    i.value = value == null ? '' : value;
    i.oninput = () => oninput(i.value);
    return i;
  }
  function select(options, value, onchange) {
    const s = document.createElement('select');
    for (const [v, l] of options) { const o = document.createElement('option'); o.value = v; o.textContent = l; s.append(o); }
    s.value = value;
    s.onchange = () => onchange(s.value);
    return s;
  }

  // campos de cada tipo de ação (usado no botão e em cada passo de macro)
  function actionFields(ed, a, changed, b, inStep = false) {
    const winOnly = ['midia', 'atalho', 'texto'].includes(a.type) && !isWin;
    if (winOnly) ed.append(Object.assign(document.createElement('div'), { className: 'note warn', textContent: 'Essa ação por enquanto só funciona no Windows.' }));

    if (a.type === 'midia') ed.append(field('Tecla', select(MEDIA, a.key, v => { a.key = v; save(); })));
    if (a.type === 'atalho') {
      const inp = input(a.keys, v => { a.keys = v; save(); }, { placeholder: 'ctrl+shift+m', spellcheck: false });
      const rec = document.createElement('button');
      rec.className = 'btn';
      rec.textContent = 'Gravar';
      rec.onclick = e => {
        e.preventDefault();
        rec.textContent = 'Aperte o atalho…';
        rec.classList.add('recording');
        const onKey = ev => {
          ev.preventDefault();
          ev.stopPropagation();
          if (['Control', 'Shift', 'Alt', 'Meta'].includes(ev.key)) return;
          const parts = [];
          if (ev.ctrlKey) parts.push('ctrl');
          if (ev.shiftKey) parts.push('shift');
          if (ev.altKey) parts.push('alt');
          if (ev.metaKey) parts.push('win');
          let k = ev.key.toLowerCase();
          const map = { arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right', ' ': 'space', escape: 'esc' };
          if (map[k]) k = map[k];
          else if (/^Key[A-Z]$/.test(ev.code)) k = ev.code.slice(3).toLowerCase();
          else if (/^Digit\d$/.test(ev.code)) k = ev.code.slice(5);
          parts.push(k);
          a.keys = parts.join('+');
          inp.value = a.keys;
          save();
          window.removeEventListener('keydown', onKey, true);
          rec.textContent = 'Gravar';
          rec.classList.remove('recording');
        };
        window.addEventListener('keydown', onKey, true);
      };
      const r = document.createElement('div');
      r.className = 'row';
      r.append(inp, rec);
      ed.append(field('Atalho', r, 'Clique em Gravar e aperte a combinação. Ou escreva: ctrl, shift, alt, win, f1..f24, enter, esc, tab, space, up/down/left/right, letras e números.'));
    }
    if (a.type === 'texto') ed.append(field('Texto que vai ser digitado', input(a.text, v => { a.text = v; save(); }, { tag: 'textarea', rows: 4 }), 'Quebra de linha vira Enter.'));
    if (a.type === 'site') ed.append(field('Link', input(a.url, v => { a.url = v; save(); }, { placeholder: 'https://…', spellcheck: false })));
    if (a.type === 'comando') ed.append(field('Comando', input(a.cmd, v => { a.cmd = v; save(); }, { placeholder: 'code C:\\projetos\\rune', spellcheck: false }), 'Roda no terminal, escondido. Ex: "code", "start spotify:", "shutdown /s /t 60".'));
    if (a.type === 'abrir') {
      const p = input(a.path, v => { a.path = v; save(); }, { placeholder: 'C:\\Program Files\\…\\programa.exe', spellcheck: false });
      const pick = document.createElement('button');
      pick.className = 'btn';
      pick.textContent = 'Procurar';
      pick.onclick = async e => { e.preventDefault(); const f = await deck.pickFile(); if (f) { a.path = f; p.value = f; if (b && !b.label) { b.label = ascii(f.split(/[\\/]/).pop().replace(/\.[^.]+$/, '')).slice(0, 11); } changed(); } };
      const r = document.createElement('div');
      r.className = 'row';
      r.append(p, pick);
      ed.append(field('Programa, atalho (.lnk) ou arquivo', r));
      ed.append(field('Argumentos (opcional)', input(a.args, v => { a.args = v; save(); }, { spellcheck: false })));
    }
    if (a.type === 'obs') {
      ed.append(field('O que fazer no OBS', select(OBS_OPS, a.op, v => { a.op = v; changed(); })));
      if (a.op === 'cena') ed.append(field('Nome da cena (igual ao OBS)', obsNameInput(a, 'scene', 'scenes')));
      if (a.op === 'mutar') ed.append(field('Nome da fonte de áudio (igual ao OBS)', obsNameInput(a, 'input', 'inputs')));
      if (!cfg.obs.enabled) ed.append(Object.assign(document.createElement('div'), { className: 'note warn', textContent: 'Ative a conexão com o OBS na aba Configurações.' }));
      else ed.append(Object.assign(document.createElement('div'), { className: 'note', textContent: 'Botões do OBS acendem sozinhos quando está gravando, ao vivo, na cena certa ou mutado.' }));
    }
    if (a.type === 'sharevision') {
      ed.append(field('O que fazer', select(SV_OPS, a.op, v => { a.op = v; save(); })));
      ed.append(field('Nome da TV (opcional)', input(a.tv, v => { a.tv = v; save(); }, { spellcheck: false, placeholder: 'em branco = a última TV usada' })));
      ed.append(Object.assign(document.createElement('div'), { className: 'note', textContent: 'Precisa do ShareVision instalado no PC (github.com/CaioDamascenoLK/sharevision). Dica: use o ícone "TV".' }));
    }
    if (a.type === 'pagina') ed.append(field('Página', select(normalPages().map(([i]) => [String(i + 1), pageName(i)]), String(a.page || 1), v => { a.page = Number(v); save(); })));
    if (a.type === 'pasta') {
      if (!folders().length) {
        const mk = document.createElement('button');
        mk.className = 'btn';
        mk.textContent = 'Criar uma pasta';
        mk.onclick = e => { e.preventDefault(); cfg.pages.push({ kind: 'pasta', name: 'Pasta 1', buttons: blankButtons() }); a.folder = cfg.pages.length - 1; changed(); renderPages(); };
        ed.append(field('Pasta', mk, 'Ainda não tem pasta. Crie uma e depois coloque botões nela.'));
      } else {
        if (a.folder == null || !isFolder(cfg.pages[a.folder])) a.folder = folders()[0][0];
        ed.append(field('Pasta', select(folders().map(([i, p]) => [String(i), p.name || 'Pasta']), String(a.folder), v => { a.folder = Number(v); save(); })));
      }
    }
    if (a.type === 'touchpad') ed.append(Object.assign(document.createElement('div'), { className: 'note', textContent: 'A tela inteira vira touchpad: arraste pra mexer o mouse, toque rápido = clique, segurar = clique direito, faixa da direita = rolar. "sair" no canto de cima volta pros botões.' }));
    if (a.type === 'tela') ed.append(Object.assign(document.createElement('div'), { className: 'note', textContent: 'Apaga a tela do deck na hora. Toque em qualquer lugar pra acender de novo.' }));
    if (a.type === 'esperar') ed.append(field('Esperar (milissegundos)', input(a.ms, v => { a.ms = Math.max(0, Number(v) || 0); save(); }, { type: 'number', min: 0, step: 100 }), '1000 = 1 segundo'));
    if (a.type === 'macro' && !inStep) {
      a.steps = a.steps || [];
      const box = document.createElement('div');
      box.className = 'steps';
      a.steps.forEach((st, k) => {
        const card = document.createElement('div');
        card.className = 'step';
        const head = document.createElement('div');
        head.className = 'row';
        const mk = (t, title, fn) => { const x = document.createElement('button'); x.className = 'btn sm'; x.textContent = t; x.title = title; x.onclick = e => { e.preventDefault(); fn(); changed(); }; return x; };
        head.append(Object.assign(document.createElement('b'), { textContent: (k + 1) + '.' }),
          select(STEP_TYPES, st.type, v => { a.steps[k] = newAction(v); changed(); }),
          mk('↑', 'Subir', () => { if (k > 0) [a.steps[k - 1], a.steps[k]] = [a.steps[k], a.steps[k - 1]]; }),
          mk('↓', 'Descer', () => { if (k < a.steps.length - 1) [a.steps[k + 1], a.steps[k]] = [a.steps[k], a.steps[k + 1]]; }),
          mk('×', 'Tirar', () => a.steps.splice(k, 1)));
        card.append(head);
        actionFields(card, st, changed, null, true);
        box.append(card);
      });
      const add = document.createElement('button');
      add.className = 'btn';
      add.textContent = '+ Adicionar passo';
      add.onclick = e => { e.preventDefault(); a.steps.push(newAction(a.steps.length ? 'esperar' : 'atalho')); changed(); };
      box.append(add);
      ed.append(field('Passos (rodam em ordem)', box, 'Ex: abrir o OBS → esperar 3000 ms → OBS: trocar de cena → atalho ctrl+shift+m.'));
    }

  }

  function renderEditor() {
    const ed = $('#editor');
    const b = cur();
    const gi = deckGi(page, sel);
    ed.innerHTML = `<div class="card-title">Botão ${sel + 1} · ${esc(pageName(page))}</div>`;
    const changed = (redraw = true) => { save(); renderDevice(); if (redraw) renderEditor(); };

    ed.append(field('Nome (aparece na tela)', input(b.label, v => { b.label = v; changed(false); }, { maxLength: 11, placeholder: 'Ex: Play' }),
      'Até 11 letras, sem acento (a tela do UNO não tem acentos). Até 7 letras fica com letra grande.'));

    const color = input(b.color, v => { b.color = v; changed(false); }, { type: 'color' });
    const sw = document.createElement('div');
    sw.className = 'swatches';
    for (const c of SWATCHES) {
      const s = document.createElement('button');
      s.style.background = c;
      s.title = c;
      s.onclick = e => { e.preventDefault(); b.color = c; color.value = c; changed(false); };
      sw.append(s);
    }
    const crow = document.createElement('div');
    crow.className = 'row';
    crow.append(color, sw);
    ed.append(field('Cor', crow));

    // botão vivo
    const liveSel = select(LIVE_TYPES, (b.live && b.live.type) || '', v => {
      b.live = v ? { type: v, sides: (b.live && b.live.sides) || 20 } : null;
      if (v === 'musica' && (!b.action || b.action.type === 'nada')) b.action = { type: 'midia', key: 'playpause' };
      changed();
    });
    ed.append(field('Botão vivo (mostra informação na tela)', liveSel));
    if (isLive(b)) {
      if (b.live.type === 'dado') ed.append(field('Dado', select(DICE.map(n => [String(n), 'd' + n]), String(b.live.sides || 20), v => { b.live.sides = Number(v); changed(); }), 'Tocar no botão rola o dado (no lugar da ação).'));
      if (b.live.type === 'visualizador') ed.append(Object.assign(document.createElement('div'), { className: 'note', textContent: 'Escuta o som que está saindo do PC (qualquer programa) e desenha as barrinhas. Na primeira vez o Windows pode pedir permissão.' }));
      if (b.live.type === 'musica') ed.append(Object.assign(document.createElement('div'), { className: 'note', textContent: 'Mostra o que está tocando no Windows (Spotify, YouTube, etc). Dica: deixe a ação como Play/Pause.' }));
      ed.append(Object.assign(document.createElement('div'), { className: 'muted small', textContent: 'O nome do botão (se tiver) aparece pequeno em cima. Atualiza sozinho uma vez por segundo.' }));
    }

    const icons = document.createElement('div');
    icons.className = 'icons';
    for (const [id, name] of window.DECK_ICONS) {
      const ib = document.createElement('button');
      ib.title = name;
      ib.className = (!b.imgSrc && b.icon === id ? 'on' : '') + (id === 0 ? ' none' : '');
      ib.innerHTML = id === 0 ? 'nada' : window.deckIconSvg(id, 22);
      ib.onclick = e => { e.preventDefault(); b.icon = id; b.imgSrc = null; changed(); };
      icons.append(ib);
    }
    if (!isLive(b)) ed.append(field('Ícone', icons));

    // imagem própria
    const imgBox = document.createElement('div');
    imgBox.className = 'imgbox';
    const fileIn = document.createElement('input');
    fileIn.type = 'file';
    fileIn.accept = 'image/*';
    fileIn.style.display = 'none';
    fileIn.onchange = () => { if (fileIn.files[0]) setImage(b, fileIn.files[0]); };
    const pickImg = document.createElement('button');
    pickImg.className = 'btn';
    pickImg.textContent = b.imgSrc ? 'Trocar imagem' : 'Escolher imagem ou GIF…';
    pickImg.onclick = e => { e.preventDefault(); fileIn.click(); };
    const imgRow = document.createElement('div');
    imgRow.className = 'row';
    imgRow.append(pickImg, fileIn);
    if (b.imgSrc) {
      const rm = document.createElement('button');
      rm.className = 'btn danger';
      rm.textContent = 'Remover';
      rm.onclick = e => { e.preventDefault(); b.imgSrc = null; changed(); };
      imgRow.append(rm);
      if (isGif(b.imgSrc)) imgRow.append(Object.assign(document.createElement('span'), { className: 'tag ok', textContent: 'GIF animado' }));
    }
    imgBox.append(imgRow);
    if (b.imgSrc) {
      const mode = b.imgMode || 'icon';
      const seg = document.createElement('div');
      seg.className = 'seg';
      for (const [v, l] of [['icon', 'Ícone'], ['full', 'Botão inteiro']]) {
        const sb = document.createElement('button');
        sb.textContent = l;
        if (mode === v) sb.className = 'on';
        sb.onclick = e => { e.preventDefault(); b.imgMode = v; changed(); };
        seg.append(sb);
      }
      imgBox.append(seg);
      if (mode === 'icon') {
        const val = document.createElement('span');
        val.className = 'muted small';
        val.textContent = (b.imgScale || 75) + '%';
        const rng = document.createElement('input');
        rng.type = 'range';
        rng.min = 30;
        rng.max = 100;
        rng.step = 5;
        rng.value = b.imgScale || 75;
        rng.oninput = () => { b.imgScale = Number(rng.value); val.textContent = rng.value + '%'; renderDevice(); };
        rng.onchange = () => save();
        const r = document.createElement('div');
        r.className = 'row';
        r.append('Tamanho', rng, val);
        imgBox.append(r);
      } else {
        imgBox.append(field('Encaixe', select([['cobrir', 'Preencher o botão (corta as bordas)'], ['caber', 'Imagem inteira (sobra cor nas bordas)']], b.imgFit || 'cobrir', v => { b.imgFit = v; changed(); })));
        imgBox.append(Object.assign(document.createElement('div'), { className: 'muted small', textContent: 'O nome aparece desenhado em cima da imagem, e aqui acento funciona.' }));
      }
      const tl = document.createElement('label');
      tl.className = 'check';
      const tc = document.createElement('input');
      tc.type = 'checkbox';
      tc.checked = !!b.imgTint;
      tc.onchange = () => { b.imgTint = tc.checked; changed(); };
      tl.append(tc, ' Pintar só o formato (branco ou preto, no estilo dos ícones)');
      imgBox.append(tl);
      if (isGif(b.imgSrc)) imgBox.append(Object.assign(document.createElement('div'), { className: 'note', textContent: mode === 'full' ? 'GIF no botão inteiro anima mais devagar (é muito pixel pra serial). Como ícone fica bem mais fluido.' : 'Só a parte que muda de um quadro pro outro vai pro deck, então GIF com fundo parado anima bem.' }));
    }
    if (!isLive(b)) ed.append(field('Ou uma imagem / GIF seu', imgBox, 'PNG com fundo transparente fica melhor. Dica: dá pra arrastar o arquivo direto em cima do botão.'));

    const a = b.action = b.action || { type: 'nada' };
    if (!(isLive(b) && b.live.type === 'dado')) {
      ed.append(field('Quando apertar', select(ACTIONS, a.type, v => { b.action = newAction(v); changed(); })));
      actionFields(ed, a, changed, b);
    }

    if (!['obs', 'sharevision', 'nada', 'pagina', 'pasta', 'macro', 'tela', 'touchpad'].includes(a.type)) {
      const rl = document.createElement('label');
      rl.className = 'check';
      const rc = document.createElement('input');
      rc.type = 'checkbox';
      rc.checked = !!b.repeat;
      rc.onchange = () => { b.repeat = rc.checked; changed(); };
      rl.append(rc, ' Segurar repete (bom pra volume: segura e vai baixando)');
      ed.append(rl);
    }
    if (!['obs', 'sharevision', 'nada', 'pagina', 'pasta', 'tela', 'touchpad'].includes(a.type) && !b.repeat) {
      const lbl = document.createElement('label');
      lbl.className = 'check';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!b.toggle;
      cb.onchange = () => { b.toggle = cb.checked; save(); };
      lbl.append(cb, ' Acende/apaga a cada toque (bom pra mudo, mic...)');
      ed.append(lbl);
    }

    const row = document.createElement('div');
    row.className = 'row';
    const test = document.createElement('button');
    test.className = 'btn primary';
    test.textContent = 'Testar';
    test.onclick = () => deck.test(gi);
    const clear = document.createElement('button');
    clear.className = 'btn danger';
    clear.textContent = 'Limpar botão';
    clear.onclick = () => { cfg.pages[page].buttons[sel] = blankButtons()[0]; changed(); };
    row.append(test, clear);

    // mover / duplicar pra outra página
    const others = deckOrder().order.filter(ci => ci !== page);
    if (others.length && !isEmptyBtn(b)) {
      const dest = select(others.map(ci => [String(ci), pageName(ci) + (firstEmpty(ci) < 0 ? ' (cheia)' : '')]), String(others[0]), () => {});
      const go = copy => {
        const to = Number(dest.value);
        const slot = sendTo(page, sel, to, null, copy);
        if (slot < 0) return toast(`${pageName(to)} está cheia`, 'err');
        toast(`${copy ? 'Duplicado' : 'Movido'} para ${pageName(to)}`);
        if (!copy) { page = to; sel = slot; }
        save();
        renderAll();
      };
      const mv = document.createElement('button');
      mv.className = 'btn';
      mv.textContent = 'Mover';
      mv.onclick = () => go(false);
      const dup = document.createElement('button');
      dup.className = 'btn';
      dup.textContent = 'Duplicar';
      dup.onclick = () => go(true);
      const r2 = document.createElement('div');
      r2.className = 'row';
      r2.append(dest, mv, dup);
      ed.append(field('Levar pra outra página', r2, 'Ou arraste o botão até a aba da página (segure em cima da aba pra abrir e escolher o lugar).'));
    }
    ed.append(row);
  }

  function obsNameInput(a, key, listKey) {
    const id = 'dl_' + listKey;
    const inp = input(a[key], v => { a[key] = v; save(); }, { spellcheck: false });
    inp.setAttribute('list', id);
    let dl = document.getElementById(id);
    if (!dl) { dl = document.createElement('datalist'); dl.id = id; document.body.append(dl); }
    dl.innerHTML = (OBS[listKey] || []).map(n => `<option value="${esc(n)}">`).join('');
    return inp;
  }

  // ---------------------------------------------------------- configurações
  function renderSettings() {
    $('#rotation').value = String((cfg.rotation | 0) & 3);
    $('#barMode').value = cfg.barMode;
    $('#barText').value = cfg.barText || '';
    $('#barTextField').style.display = cfg.barMode === 'texto' ? '' : 'none';
    $('#obsEnabled').checked = !!cfg.obs.enabled;
    $('#obsUrl').value = cfg.obs.url;
    $('#obsPass').value = cfg.obs.password;
    $('#startHidden').checked = !!cfg.startHidden;
    $('#brightness').value = cfg.brightness || 100;
    $('#brightVal').textContent = (cfg.brightness || 100) + '%';
    $('#sleepMin').value = String(cfg.sleepMin || 0);
    cfg.notif = cfg.notif || { enabled: false, apps: 'Discord, WhatsApp' };
    $('#notifOn').checked = !!cfg.notif.enabled;
    $('#notifApps').value = cfg.notif.apps || '';
    $('#padSpeed').value = cfg.padSpeed || 3;
  }
  $('#lang').value = window.I18N.lang;
  $('#lang').onchange = async e => { cfg.lang = e.target.value; await deck.setCfg(cfg); location.reload(); };
  $('#rotation').onchange = e => { cfg.rotation = Number(e.target.value); save(); renderDevice(); };
  $('#barMode').onchange = e => { cfg.barMode = e.target.value; save(); renderSettings(); renderDevice(); };
  $('#barText').oninput = e => { cfg.barText = e.target.value; save(); renderDevice(); };
  $('#obsEnabled').onchange = e => { cfg.obs.enabled = e.target.checked; save(); obsConnect(); renderEditor(); };
  $('#obsUrl').onchange = e => { cfg.obs.url = e.target.value.trim(); save(); obsConnect(); };
  $('#obsPass').onchange = e => { cfg.obs.password = e.target.value; save(); obsConnect(); };
  $('#startHidden').onchange = e => { cfg.startHidden = e.target.checked; save(); };
  $('#brightness').oninput = e => { cfg.brightness = Number(e.target.value); $('#brightVal').textContent = e.target.value + '%'; renderDevice(); };
  $('#brightness').onchange = () => save();
  $('#sleepMin').onchange = e => { cfg.sleepMin = Number(e.target.value); save(); };
  $('#notifOn').onchange = e => { cfg.notif.enabled = e.target.checked; save(); if (e.target.checked && !isWin) toast('Notificações no deck só funcionam no Windows', 'err'); };
  $('#notifApps').onchange = e => { cfg.notif.apps = e.target.value; save(); };
  $('#padSpeed').onchange = e => { cfg.padSpeed = Number(e.target.value); save(); };
  deck.onNotif(n => toast(`🔔 ${n.app}: ${n.title}${n.body ? ' · ' + n.body : ''}`));
  $('#login').checked = await deck.loginGet();
  $('#login').onchange = e => deck.loginSet(e.target.checked);
  $('#fwSave').onclick = async () => { if (await deck.saveFirmware()) toast('Firmware salvo!'); };
  $('#fwCopy').onclick = async () => { await navigator.clipboard.writeText(await deck.firmware()); toast('Código copiado. Cole na IDE e grave no UNO.'); };
  document.querySelectorAll('.tabs button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
      document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.dataset.tab === b.dataset.tab));
    };
  });

  // ---------------------------------------------------------- porta e status
  async function renderPorts() {
    const s = $('#port');
    const ports = await deck.ports();
    s.innerHTML = '<option value="auto">Automático</option>' + ports.map(p => `<option value="${esc(p.path)}">${esc(p.path)}${p.name ? ' · ' + esc(p.name) : ''}</option>`).join('');
    s.value = ports.some(p => p.path === cfg.port) ? cfg.port : 'auto';
  }
  $('#port').onfocus = renderPorts;
  $('#port').onchange = e => { cfg.port = e.target.value; deck.setCfg(cfg).then(() => deck.reconnect()); };
  $('#reconnect').onclick = () => deck.reconnect();

  let fwInfo = { fw: null, fwApp: null, flashing: false };
  let upd = await deck.updateGet();
  function renderBanner() {
    const b = $('#banner');
    const btn = $('#bannerBtn');
    if (upd.state === 'pronto') {
      $('#bannerText').textContent = `A versão ${upd.version} do DeckFriend está pronta.`;
      btn.textContent = 'Reiniciar e atualizar';
      btn.onclick = () => deck.updateInstall();
      b.classList.remove('hidden');
    } else if (connected && fwInfo.fw && fwInfo.fwApp && fwInfo.fw < fwInfo.fwApp && !fwInfo.flashing) {
      $('#bannerText').textContent = `Tem firmware novo pro deck (versão ${fwInfo.fwApp}; o UNO está com a ${fwInfo.fw}).`;
      btn.textContent = 'Atualizar o deck';
      btn.onclick = flashFw;
      b.classList.remove('hidden');
    } else b.classList.add('hidden');
  }
  function renderFw() {
    const tag = $('#fwTag');
    if (fwInfo.flashing) { tag.textContent = 'gravando…'; tag.className = 'tag'; }
    else if (!connected || !fwInfo.fw) { tag.textContent = `app tem a v${fwInfo.fwApp || '?'}`; tag.className = 'tag'; }
    else if (fwInfo.fw < fwInfo.fwApp) { tag.textContent = `deck v${fwInfo.fw}, tem v${fwInfo.fwApp}`; tag.className = 'tag err'; }
    else { tag.textContent = `v${fwInfo.fw} em dia`; tag.className = 'tag ok'; }
    $('#fwFlash').disabled = !!fwInfo.flashing;
    $('#fwFlash').textContent = fwInfo.flashing ? 'Gravando…' : 'Gravar firmware no UNO';
  }
  async function flashFw() {
    const log = $('#fwLog');
    log.textContent = '';
    log.classList.remove('hidden');
    document.querySelector('.tabs [data-tab="settings"]').click();
    try { await deck.flashFirmware(); toast('Firmware gravado!'); } catch (e) { toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''), 'err'); }
  }
  $('#fwFlash').onclick = flashFw;
  deck.onFwLog(t => { const l = $('#fwLog'); l.classList.remove('hidden'); l.textContent += t; l.scrollTop = l.scrollHeight; });
  function renderUpd() {
    $('#appVer').textContent = 'v' + upd.current;
    const txt = {
      procurando: 'Procurando versão nova…', 'em-dia': 'Você está na versão mais nova.',
      baixando: `Baixando a versão ${upd.version || ''}… ${upd.percent || 0}%`, pronto: `A versão ${upd.version} está pronta pra instalar.`,
      erro: 'Não consegui procurar atualização agora (sem internet?).'
    }[upd.state];
    $('#updText').textContent = !upd.packaged ? 'Atualização automática só funciona no app instalado (não no npm start).' : (txt || 'O DeckFriend procura versão nova sozinho e baixa em segundo plano.');
    $('#updInstall').classList.toggle('hidden', upd.state !== 'pronto');
    renderBanner();
  }
  $('#updCheck').onclick = () => deck.updateCheck();
  $('#updInstall').onclick = () => deck.updateInstall();
  deck.onUpdate(u => { upd = Object.assign(upd, u); renderUpd(); });

  function setStatus(s) {
    connected = s.connected;
    fwInfo = { fw: s.fw, fwApp: s.fwApp, flashing: s.flashing };
    renderFw();
    renderBanner();
    const el = $('#status');
    el.classList.toggle('on', s.connected);
    el.querySelector('span').textContent = s.connected ? `Conectado em ${s.port}${s.screen ? ' · tela ' + s.screen : ''}` : 'Procurando o UNO…';
    renderDevice();
  }
  deck.onStatus(setStatus);
  setStatus(await deck.serialStatus());
  deck.onLit(entries => { lit = new Map(entries); renderDevice(); });
  deck.onDeckPage(ci => { liveState.deckCi = ci; if (ci < cfg.pages.length) { page = ci; sel = 0; renderAll(); } });
  deck.onRotation(r => { cfg.rotation = r; renderSettings(); renderDevice(); save(); }); // tamanho dos botões muda: refaz as imagens
  deck.onLog(({ text, kind, t }) => {
    const box = $('#log');
    const d = new Date(t);
    const line = document.createElement('div');
    line.className = kind;
    line.innerHTML = `<span>${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}</span>${esc(text)}`;
    box.prepend(line);
    while (box.children.length > 60) box.lastChild.remove();
    if (kind === 'err') toast(text, 'err');
  });
  setInterval(() => { if (cfg.barMode === 'relogio') $('#barMsg').textContent = barText(); }, 10000);

  // ---------------------------------------------------------- OBS (WebSocket v5)
  const OBS = { ws: null, ok: false, id: 0, pending: new Map(), retry: null, record: false, stream: false, scene: '', mutes: {}, scenes: [], inputs: [] };
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const sha = async s => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  function obsTag(text, cls) { const t = $('#obsStatus'); t.textContent = text; t.className = 'tag ' + (cls || ''); }
  function pushObs() { deck.obsState({ connected: OBS.ok, record: OBS.record, stream: OBS.stream, scene: OBS.scene, mutes: OBS.mutes }); }
  function req(type, data) {
    return new Promise((res, rej) => {
      if (!OBS.ok) return rej(new Error('OBS desconectado'));
      const id = 'r' + (++OBS.id);
      OBS.pending.set(id, { res, rej });
      OBS.ws.send(JSON.stringify({ op: 6, d: { requestType: type, requestId: id, requestData: data || {} } }));
      setTimeout(() => { if (OBS.pending.has(id)) { OBS.pending.delete(id); rej(new Error('OBS não respondeu')); } }, 4000);
    });
  }
  async function obsSync() {
    try {
      OBS.record = (await req('GetRecordStatus')).outputActive;
      OBS.stream = (await req('GetStreamStatus')).outputActive;
      const sc = await req('GetSceneList');
      OBS.scene = sc.currentProgramSceneName;
      OBS.scenes = (sc.scenes || []).map(s => s.sceneName).reverse();
      const inp = await req('GetInputList');
      OBS.inputs = (inp.inputs || []).map(i => i.inputName);
      for (const b of cfg.pages.flatMap(p => p.buttons)) {
        if (b.action && b.action.type === 'obs' && b.action.op === 'mutar' && b.action.input) {
          try { OBS.mutes[b.action.input] = (await req('GetInputMute', { inputName: b.action.input })).inputMuted; } catch { /* fonte não existe */ }
        }
      }
    } catch (e) { console.warn(e); }
    pushObs();
    renderEditor();
  }
  function obsConnect() {
    clearTimeout(OBS.retry);
    if (OBS.ws) { OBS.ws.onclose = null; try { OBS.ws.close(); } catch { /* ok */ } OBS.ws = null; }
    OBS.ok = false;
    pushObs();
    if (!cfg.obs.enabled) { obsTag('desligado'); return; }
    obsTag('conectando…');
    let ws;
    try { ws = new WebSocket(cfg.obs.url); } catch { obsTag('endereço inválido', 'err'); return; }
    OBS.ws = ws;
    ws.onmessage = async e => {
      const m = JSON.parse(e.data);
      if (m.op === 0) {
        const ident = { rpcVersion: 1, eventSubscriptions: 4 | 8 | 64 };
        if (m.d.authentication) {
          const secret = await sha(cfg.obs.password + m.d.authentication.salt);
          ident.authentication = await sha(secret + m.d.authentication.challenge);
        }
        ws.send(JSON.stringify({ op: 1, d: ident }));
      } else if (m.op === 2) {
        OBS.ok = true;
        obsTag('conectado', 'ok');
        obsSync();
      } else if (m.op === 5) {
        const { eventType: t, eventData: d } = m.d;
        if (t === 'RecordStateChanged') OBS.record = d.outputActive;
        else if (t === 'StreamStateChanged') OBS.stream = d.outputActive;
        else if (t === 'CurrentProgramSceneChanged') OBS.scene = d.sceneName;
        else if (t === 'InputMuteStateChanged') OBS.mutes[d.inputName] = d.inputMuted;
        else if (t === 'SceneListChanged') { obsSync(); return; }
        else return;
        pushObs();
      } else if (m.op === 7) {
        const p = OBS.pending.get(m.d.requestId);
        if (!p) return;
        OBS.pending.delete(m.d.requestId);
        if (m.d.requestStatus.result) p.res(m.d.responseData || {});
        else p.rej(new Error(m.d.requestStatus.comment || 'erro ' + m.d.requestStatus.code));
      }
    };
    ws.onclose = e => {
      const wasOk = OBS.ok;
      OBS.ok = false;
      pushObs();
      if (e.code === 4009) { obsTag('senha errada', 'err'); return; }
      obsTag(wasOk ? 'caiu, tentando de novo…' : 'OBS fechado?', 'err');
      OBS.retry = setTimeout(obsConnect, 5000);
    };
  }
  deck.onObsDo(async a => {
    try {
      if (!OBS.ok) throw new Error('OBS não está conectado');
      if (a.op === 'gravar') await req('ToggleRecord');
      else if (a.op === 'live') await req('ToggleStream');
      else if (a.op === 'cena') await req('SetCurrentProgramScene', { sceneName: a.scene });
      else if (a.op === 'mutar') await req('ToggleInputMute', { inputName: a.input });
      else if (a.op === 'replay') await req('SaveReplayBuffer');
    } catch (e) { toast('OBS: ' + e.message, 'err'); }
  });

  // ---------------------------------------------------------- início
  function renderAll() { renderPages(); renderDevice(); renderEditor(); renderPageCard(); }
  // prepara o que faltar: imagens antigas, ícones embutidos que ainda não viraram imagem (firmware 13+)
  renderSettings();
  renderPorts();
  renderAll();
  renderUpd();
  obsConnect();
  // prepara em segundo plano o que faltar (a tela não espera por isso)
  if (cfg.pages.some(p => p.buttons.some(b => b.img || ((b.imgSrc || b.icon) && !b.imgFrames) || (b.imgFrames && b.imgFull === undefined)))) {
    buildImages().then(() => deck.setCfg(cfg));
  }
})();
