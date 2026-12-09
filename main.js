'use strict';
// DeckFriend: processo principal
// Conversa com o UNO pela serial, executa as ações e guarda a configuração.

const { app, BrowserWindow, ipcMain, shell, Tray, Menu, nativeImage, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { SerialPort, ReadlineParser } = require('serialport');
const fw = require('./firmware');
let autoUpdater = null;
try { autoUpdater = require('electron-updater').autoUpdater; } catch { /* rodando sem o pacote */ }

const PER_PAGE = 6;
const MAX_PAGES = 4;
const KNOWN_VIDS = ['2341', '2a03', '1a86', '0403', '10c4', '239a'];

let win = null;
let tray = null;
let quitting = false;

// ---------------------------------------------------------------- configuração
const cfgFile = () => path.join(app.getPath('userData'), 'deckfriend.json');
const btn = (label, color, icon, action, toggle = false, repeat = false) => ({ label, color, icon, action, toggle, repeat });
const empty = () => btn('', '#19c3b1', 0, { type: 'nada' });
function defaultCfg() {
  return {
    port: 'auto',
    rotation: 1,
    barMode: 'relogio',
    barText: '',
    startHidden: false,
    obs: { url: 'ws://127.0.0.1:4455', password: '', enabled: false },
    pages: [
      { buttons: [
        btn('Play', '#19c3b1', 1, { type: 'midia', key: 'playpause' }),
        btn('Proxima', '#19c3b1', 2, { type: 'midia', key: 'next' }),
        btn('Vol +', '#f58d00', 4, { type: 'midia', key: 'volup' }, false, true),
        btn('Vol -', '#f58d00', 5, { type: 'midia', key: 'voldown' }, false, true),
        btn('Mudo', '#c81421', 6, { type: 'midia', key: 'mute' }, true),
        btn('Mic', '#5865f2', 7, { type: 'atalho', keys: 'ctrl+shift+m' }, true)
      ] },
      { buttons: [
        btn('Gravar', '#c81421', 9, { type: 'obs', op: 'gravar' }),
        btn('Live', '#9146ff', 10, { type: 'obs', op: 'live' }),
        btn('Cena 1', '#3a4650', 11, { type: 'obs', op: 'cena', scene: 'Cena' }),
        btn('VS Code', '#007acc', 15, { type: 'comando', cmd: 'code' }),
        btn('YouTube', '#ff0000', 12, { type: 'site', url: 'https://youtube.com' }),
        btn('Print', '#ffffff', 21, { type: 'atalho', keys: 'win+shift+s' })
      ] }
    ]
  };
}
let cfg;
function loadCfg() {
  try { cfg = JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); } catch { cfg = defaultCfg(); }
  cfg = Object.assign(defaultCfg(), cfg);
  cfg.pages = (cfg.pages || []).slice(0, MAX_PAGES);
  if (!cfg.pages.length) cfg.pages = [{ buttons: [] }];
  for (const p of cfg.pages) {
    p.buttons = (p.buttons || []).slice(0, PER_PAGE);
    while (p.buttons.length < PER_PAGE) p.buttons.push(empty());
  }
}
function saveCfg() {
  fs.mkdirSync(path.dirname(cfgFile()), { recursive: true });
  fs.writeFileSync(cfgFile(), JSON.stringify(cfg, null, 2));
}
const buttonAt = i => { const p = cfg.pages[Math.floor(i / PER_PAGE)]; return p && p.buttons[i % PER_PAGE]; };

function send(ch, data) { if (win && !win.isDestroyed()) win.webContents.send(ch, data); }
const log = (text, kind = 'info') => send('log', { text, kind, t: Date.now() });

// ---------------------------------------------------------------- teclado (Windows, via PowerShell)
const PS_HELPER = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DeckKeys {
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  static bool Ext(byte k) { return (k >= 0x21 && k <= 0x2E) || k == 0x5B || k == 0x5C || (k >= 0xA6 && k <= 0xB7); }
  public static void Press(byte[] keys) {
    foreach (byte k in keys) keybd_event(k, 0, Ext(k) ? 1u : 0u, UIntPtr.Zero);
    for (int i = keys.Length - 1; i >= 0; i--) keybd_event(keys[i], 0, (Ext(keys[i]) ? 1u : 0u) | 2u, UIntPtr.Zero);
  }
}
'@
[Console]::Out.WriteLine('PRONTO')
while ($true) {
  $l = [Console]::In.ReadLine()
  if ($l -eq $null) { break }
  try {
    if ($l.StartsWith('K ')) {
      [byte[]]$ks = @($l.Substring(2).Split(',') | ForEach-Object { [byte][int]$_ })
      [DeckKeys]::Press($ks)
    } elseif ($l.StartsWith('T ')) {
      $t = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($l.Substring(2)))
      [System.Windows.Forms.SendKeys]::SendWait($t)
    }
  } catch { [Console]::Out.WriteLine('ERRO ' + $_) }
}
`;
let ps = null;
function keyHelper() {
  if (process.platform !== 'win32') return null;
  if (ps && !ps.killed && ps.exitCode === null) return ps;
  const file = path.join(os.tmpdir(), 'deckfriend_teclas.ps1');
  fs.writeFileSync(file, PS_HELPER);
  ps = spawn('powershell.exe', ['-NoProfile', '-NoLogo', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true });
  ps.stdout.on('data', d => { const s = d.toString().trim(); if (s.startsWith('ERRO')) log('Teclado: ' + s, 'err'); });
  ps.on('exit', () => { ps = null; });
  return ps;
}

const VK = {
  ctrl: 0x11, control: 0x11, shift: 0x10, alt: 0x12, win: 0x5B, windows: 0x5B, cmd: 0x5B,
  enter: 0x0D, esc: 0x1B, escape: 0x1B, tab: 0x09, space: 0x20, espaco: 0x20, backspace: 0x08, delete: 0x2E, del: 0x2E, insert: 0x2D,
  home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, up: 0x26, down: 0x28, left: 0x25, right: 0x27,
  cima: 0x26, baixo: 0x28, esquerda: 0x25, direita: 0x27, printscreen: 0x2C, print: 0x2C, capslock: 0x14, pause: 0x13,
  playpause: 0xB3, next: 0xB0, prev: 0xB1, stop: 0xB2, volup: 0xAF, voldown: 0xAE, mute: 0xAD,
  ';': 0xBA, '=': 0xBB, ',': 0xBC, '-': 0xBD, '.': 0xBE, '/': 0xBF, '`': 0xC0, '[': 0xDB, '\\': 0xDC, ']': 0xDD, "'": 0xDE
};
function parseCombo(str) {
  const out = [];
  for (let part of String(str).toLowerCase().split('+').map(s => s.trim()).filter(Boolean)) {
    if (VK[part] != null) out.push(VK[part]);
    else if (/^f([1-9]|1\d|2[0-4])$/.test(part)) out.push(0x6F + Number(part.slice(1)));
    else if (/^[a-z0-9]$/.test(part)) out.push(part.toUpperCase().charCodeAt(0));
    else if (/^numpad\d$/.test(part)) out.push(0x60 + Number(part.slice(6)));
    else throw new Error(`Tecla desconhecida: "${part}"`);
  }
  if (!out.length) throw new Error('Atalho vazio');
  return out;
}
function pressKeys(codes) {
  const p = keyHelper();
  if (!p) throw new Error('Atalhos de teclado só funcionam no Windows por enquanto');
  p.stdin.write('K ' + codes.join(',') + '\n');
}
function typeText(text) {
  const p = keyHelper();
  if (!p) throw new Error('Digitar texto só funciona no Windows por enquanto');
  const esc = String(text).replace(/[+^%~(){}[\]]/g, '{$&}').replace(/\r?\n/g, '{ENTER}');
  p.stdin.write('T ' + Buffer.from(esc, 'utf8').toString('base64') + '\n');
}

// ---------------------------------------------------------------- ações
const lit = new Map();
const lastLog = new Map();
let obsState = { connected: false, record: false, stream: false, scene: '', mutes: {} };

async function runAction(i, fromDeck) {
  const b = buttonAt(i);
  if (!b) return;
  const a = b.action || { type: 'nada' };
  try {
    switch (a.type) {
      case 'nada': break;
      case 'midia': pressKeys([VK[a.key]]); break;
      case 'atalho': pressKeys(parseCombo(a.keys)); break;
      case 'texto': typeText(a.text || ''); break;
      case 'site': if (!/^[a-z]+:\/\//i.test(a.url || '')) throw new Error('O link precisa começar com http:// ou https://'); await shell.openExternal(a.url); break;
      case 'abrir': {
        if (!a.path) throw new Error('Escolha o programa ou arquivo');
        if (a.args && a.args.trim()) spawn(a.path, a.args.match(/"[^"]*"|\S+/g).map(s => s.replace(/^"|"$/g, '')), { detached: true, stdio: 'ignore', cwd: path.dirname(a.path) }).unref();
        else { const err = await shell.openPath(a.path); if (err) throw new Error(err); }
        break;
      }
      case 'comando': {
        if (!a.cmd) throw new Error('Comando vazio');
        const p = spawn(a.cmd, { shell: true, detached: true, stdio: 'ignore', windowsHide: true });
        p.on('error', e => log('Comando falhou: ' + e.message, 'err'));
        p.unref();
        break;
      }
      case 'pagina': if (serial.ready) queueLine('G,' + Math.max(0, Math.min(cfg.pages.length - 1, (Number(a.page) || 1) - 1))); break;
      case 'obs': send('obs:do', a); break;
    }
    if (b.toggle && a.type !== 'obs' && !b.repeat) setLit(i, !lit.get(i));
    const now = Date.now();
    if (!b.repeat || now - (lastLog.get(i) || 0) > 1500) log(`${fromDeck ? 'Apertou' : 'Testou'}: ${b.label || 'botão ' + (i + 1)}${b.repeat && fromDeck ? ' (segurando repete)' : ''}`, 'press');
    lastLog.set(i, now);
  } catch (e) {
    log(`${b.label || 'Botão'}: ${e.message}`, 'err');
  }
}

function setLit(i, v) {
  v = !!v;
  if (lit.get(i) === v) return;
  lit.set(i, v);
  if (serial.ready) queueLine(`S,${i},${v ? 1 : 0}`);
  send('lit', [...lit.entries()]);
}
function applyObsLit() {
  cfg.pages.forEach((p, pi) => p.buttons.forEach((b, s) => {
    const a = b.action || {};
    if (a.type !== 'obs') return;
    const i = pi * PER_PAGE + s;
    let v = false;
    if (obsState.connected) {
      if (a.op === 'gravar') v = obsState.record;
      else if (a.op === 'live') v = obsState.stream;
      else if (a.op === 'cena') v = obsState.scene === a.scene;
      else if (a.op === 'mutar') v = !!obsState.mutes[a.input];
    }
    setLit(i, v);
  }));
}

// ---------------------------------------------------------------- serial
const serial = { port: null, path: null, ready: false, queue: [], waiting: null, timer: null, fwVersion: null, flashing: false };

function hex565(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = m ? parseInt(m[1], 16) : 0x19c3b1;
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)).toString(16).toUpperCase();
}
const ascii = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7E]/g, '').replace(/,/g, ' ');

function queueLine(l, img) {
  serial.queue.push({ line: l, img });
  pump();
}
function pump() {
  if (!serial.port || serial.waiting || !serial.queue.length) return;
  const it = serial.queue.shift();
  serial.waiting = setTimeout(() => { serial.waiting = null; pump(); }, 600);
  if (it.img && it.line) serial.imgActive = it.img;
  serial.port.write(it.bin ? it.bin : it.line + '\n');
}

// Imagens: o UNO não tem memória pra guardar, então o PC manda toda vez que a página aparece.
// Formato: linha X,i,w,h,bytes,modo e depois o RLE em pedaços de 60 bytes (o UNO responde "a" a cada pedaço).
// RLE: [qtd, cor alta, cor baixa]; qtd 0 = pular N pixels (usado nos quadros de GIF: só manda o que mudou).
let imgSeq = 0;
const anims = new Map();      // gi -> { timer }
const frameCache = new Map(); // chave -> Uint16Array[] (quadros decodificados)

function framesOf(b) {
  if (!b.imgFrames || !b.imgFrames.length || !b.imgW || !b.imgH) return null;
  const key = b.imgKey + '|' + b.imgFrames.length;
  if (frameCache.has(key)) return frameCache.get(key);
  const n = b.imgW * b.imgH;
  const list = b.imgFrames.map(f => {
    const buf = Buffer.from(f.rle, 'base64');
    const out = new Uint16Array(n);
    let p = 0;
    for (let i = 0; i + 2 < buf.length && p < n; i += 3) {
      const c = (buf[i + 1] << 8) | buf[i + 2];
      for (let k = 0; k < buf[i] && p < n; k++) out[p++] = c;
    }
    return out;
  });
  if (frameCache.size > 40) frameCache.clear();
  frameCache.set(key, list);
  return list;
}

// Codifica um quadro em RLE. Com "prev" (o que já está na tela), pixels iguais viram pulo.
// tol > 0 deixa "quase igual" contar como igual: GIF com pontilhado fica muito mais leve,
// e a diferença na telinha de 2.4" não aparece. Devolve também o que vai ficar na tela.
function near(a, b, t) {
  if (a === b) return true;
  if (!t) return false;
  const dr = Math.abs((a >> 11) - (b >> 11));
  const dg = Math.abs(((a >> 5) & 63) - ((b >> 5) & 63));
  const db = Math.abs((a & 31) - (b & 31));
  return dr <= t && dg <= t * 2 && db <= t;
}
function encodeFrame(cur, prev, tol = 0) {
  const n = cur.length;
  const shown = prev ? Uint16Array.from(prev) : new Uint16Array(n);
  const out = [];
  let i = 0;
  while (i < n) {
    if (prev && near(cur[i], prev[i], tol)) {
      let k = i;
      while (k < n && near(cur[k], prev[k], tol) && k - i < 65535) k++;
      if (k >= n) break; // pulo até o fim: não precisa mandar
      const len = k - i;
      out.push(0, len >> 8, len & 255);
      i = k;
    } else {
      const c = cur[i];
      let k = i;
      while (k < n && k - i < 255 && near(cur[k], c, tol) && !(prev && k > i && near(cur[k], prev[k], tol))) { shown[k] = c; k++; }
      out.push(k - i, c >> 8, c & 255);
      i = k;
    }
  }
  return { buf: Buffer.from(out), shown };
}

function queueImage(gi, b, data) {
  if (!data.length) return; // nada mudou nesse quadro
  const id = ++imgSeq;
  const chunk = serial.chunk || 60;
  queueLine(`X,${gi},${b.imgW},${b.imgH},${data.length},${b.imgMode === 'full' ? 1 : 0}`, id);
  for (let o = 0; o < data.length; o += chunk) serial.queue.push({ bin: data.subarray(o, o + chunk), img: id, gi });
  pump();
}
const imgPending = gi => serial.queue.some(it => it.gi === gi && it.bin);

function stopAnims() {
  for (const a of anims.values()) clearTimeout(a.timer);
  anims.clear();
}

function sendImages(pg) {
  stopAnims();
  // descarta imagens que ainda nem começaram (a página mudou de novo)
  serial.queue = serial.queue.filter(it => !it.img || it.img === serial.imgActive);
  const p = cfg.pages[pg];
  if (!p) return;
  p.buttons.forEach((b, s) => {
    const frames = framesOf(b);
    if (!frames) return;
    const gi = pg * PER_PAGE + s;
    const multi = frames.length > 1;
    const first = encodeFrame(frames[0], null, multi ? 1 : 0);
    queueImage(gi, b, first.buf);
    if (!multi) return;
    // GIF: manda só o que muda; se o quadro anterior ainda está indo, tenta de novo em 8 ms
    const a = { idx: 0, shown: first.shown, timer: null, due: Date.now() + Math.max(40, b.imgFrames[0].d || 100) };
    anims.set(gi, a);
    const tick = () => {
      if (!serial.ready || anims.get(gi) !== a) return;
      const now = Date.now();
      if (imgPending(gi) || now < a.due) { a.timer = setTimeout(tick, imgPending(gi) ? 8 : Math.max(1, a.due - now)); return; }
      a.idx = (a.idx + 1) % frames.length;
      const r = encodeFrame(frames[a.idx], a.shown, 2);
      queueImage(gi, b, r.buf);
      a.shown = r.shown;
      a.due = now + Math.max(40, (b.imgFrames[a.idx] && b.imgFrames[a.idx].d) || 100);
      a.timer = setTimeout(tick, 8);
    };
    a.timer = setTimeout(tick, 8);
  });
  pump();
}
function gotAck() {
  if (serial.waiting) { clearTimeout(serial.waiting); serial.waiting = null; }
  pump();
}

function sendConfig() {
  queueLine('N,' + cfg.pages.length);
  cfg.pages.forEach((p, pi) => p.buttons.forEach((b, s) => {
    const hasImg = !!(b.imgSrc && b.imgFrames && b.imgFrames.length);
    const used = b.label || b.icon || hasImg;
    const icon = hasImg ? 255 : (b.icon | 0);
    const flags = (b.repeat ? 1 : 0) | (hasImg && b.imgMode === 'full' ? 2 : 0);
    queueLine(`B,${pi * PER_PAGE + s},${used ? hex565(b.color) : '0'},${used ? icon : 0},${flags},${ascii(b.label).slice(0, 11)}`);
  }));
  for (let i = cfg.pages.length * PER_PAGE; i < MAX_PAGES * PER_PAGE; i++) queueLine(`B,${i},0,0,0,`);
  for (const [i, v] of lit) queueLine(`S,${i},${v ? 1 : 0}`);
  queueLine('O,' + ((cfg.rotation | 0) & 3));
  queueLine('D');
  sendBar();
}
function barText() {
  if (cfg.barMode === 'texto') return ascii(cfg.barText).slice(0, 23);
  if (cfg.barMode === 'relogio') {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return '';
}
let lastBar = null;
function sendBar(force = true) {
  const t = barText();
  if (!force && t === lastBar) return;
  lastBar = t;
  if (serial.ready) queueLine('M,' + t);
}

function status() {
  send('status', { connected: serial.ready, port: serial.path, fw: serial.fwVersion, fwApp: fw.bundledVersion(), flashing: serial.flashing });
  if (tray) tray.setToolTip(serial.ready ? `DeckFriend: conectado em ${serial.path}` : 'DeckFriend: procurando o UNO…');
}

async function pickPort() {
  const ports = await SerialPort.list();
  if (cfg.port && cfg.port !== 'auto') return ports.find(p => p.path === cfg.port) ? cfg.port : null;
  const known = ports.find(p => p.vendorId && KNOWN_VIDS.includes(p.vendorId.toLowerCase()));
  return known ? known.path : null;
}

// o firmware 4+ usa 500000; o antigo usa 115200 (pra conseguir conversar e oferecer a atualização)
const BAUDS = [500000, 115200];
let baudIdx = 0;
let connecting = false;
async function connect() {
  if (serial.port || connecting || serial.flashing) return;
  connecting = true;
  try {
    const p = await pickPort();
    if (!p) return;
    const baud = BAUDS[baudIdx];
    const port = new SerialPort({ path: p, baudRate: baud, autoOpen: false });
    await new Promise((res, rej) => port.open(e => (e ? rej(e) : res())));
    serial.port = port;
    serial.path = p;
    serial.ready = false;
    serial.needConfig = true;
    serial.queue = [];
    const parser = port.pipe(new ReadlineParser({ delimiter: '\n' }));
    parser.on('data', onLine);
    port.on('close', onClose);
    port.on('error', e => log('Serial: ' + e.message, 'err'));
    if (!serial.quiet) log(`Abrindo ${p}… (o UNO reinicia quando a porta abre)`);
    // o UNO reinicia ao abrir a porta; manda o H depois do boot
    setTimeout(() => { if (serial.port === port) port.write('H\n'); }, 2200);
    // sem resposta? tenta a outra velocidade (firmware antigo ou novo)
    setTimeout(() => {
      if (serial.port === port && !serial.ready) {
        baudIdx = (baudIdx + 1) % BAUDS.length;
        serial.quiet = true;
        port.close(() => {});
      }
    }, 4500);
  } catch (e) {
    if (!/Access denied|Permission|busy/i.test(e.message)) log('Não consegui abrir a porta: ' + e.message, 'err');
    else log('Porta ocupada. Feche o monitor serial da Arduino IDE/unoFriend.', 'err');
  } finally { connecting = false; }
}
function onClose() {
  if (serial.waiting) clearTimeout(serial.waiting);
  stopAnims();
  const wasReady = serial.ready;
  serial.port = null;
  serial.ready = false;
  serial.waiting = null;
  serial.queue = [];
  if (wasReady && !serial.flashing) log('UNO desconectado', 'err');
  status();
  if (serial.quiet) setTimeout(connect, 300);
}
function disconnect() {
  if (serial.port) { try { serial.port.close(); } catch { /* ok */ } }
}

function onLine(raw) {
  const l = raw.trim();
  if (!l) return;
  if (l === 'A' || l === 'a') return gotAck();
  if (l.startsWith('W,')) { sendImages(Number(l.slice(2))); return; }
  if (l === 'R') { // reiniciou: precisa mandar a configuração de novo
    serial.needConfig = true;
    if (serial.port) setTimeout(() => serial.port && serial.port.write('H\n'), 300);
    return;
  }
  if (l.startsWith('DECK,')) {
    const wasReady = serial.ready;
    serial.ready = true;
    serial.fwVersion = Number(l.split(',')[4]) || 2;  // a v0.2 não mandava a versão
    serial.chunk = Number(l.split(',')[5]) || 60;     // tamanho do pedaço que o UNO aguenta
    serial.quiet = false;
    if (serial.fwVersion < fw.bundledVersion()) log(`O deck está com o firmware ${serial.fwVersion}; tem o ${fw.bundledVersion()} pra gravar.`, 'warn');
    status();
    if (!wasReady) log(`Conectado ao UNO em ${serial.path}`, 'ok');
    if (serial.needConfig) { serial.needConfig = false; sendConfig(); }
    return;
  }
  if (l.startsWith('P,')) { const i = Number(l.slice(2)); if (!Number.isNaN(i)) runAction(i, true); return; }
  if (l.startsWith('G,')) { send('deckPage', Number(l.slice(2))); return; }
  if (l.startsWith('O,')) { // girou pela própria tela
    const r = Number(l.slice(2)) & 3;
    if (cfg.rotation !== r) { cfg.rotation = r; saveCfg(); send('rotation', r); }
    return;
  }
}

setInterval(() => {
  if (serial.flashing) return;
  if (!serial.port) { connect(); return; }
  if (serial.ready) { queueLine('K'); sendBar(false); }
}, 2000);

// ---------------------------------------------------------------- IPC
ipcMain.handle('cfg:get', () => cfg);
ipcMain.handle('cfg:set', (e, c) => {
  cfg = c;
  stopAnims();
  saveCfg();
  applyObsLit();
  if (serial.ready) sendConfig();
  return true;
});
ipcMain.handle('ports:list', async () => (await SerialPort.list()).map(p => ({ path: p.path, name: p.friendlyName || p.manufacturer || '', vid: p.vendorId })));
ipcMain.handle('serial:reconnect', async () => { disconnect(); await new Promise(r => setTimeout(r, 500)); connect(); });
ipcMain.handle('serial:status', () => ({ connected: serial.ready, port: serial.path, fw: serial.fwVersion, fwApp: fw.bundledVersion(), flashing: serial.flashing }));

// ---------------------------------------------------------------- gravar firmware
ipcMain.handle('fw:flash', async () => {
  if (serial.flashing) return false;
  const port = serial.path || (await pickPort());
  if (!port) throw new Error('Não achei o UNO. Conecte no USB (ou escolha a porta lá em cima) e tente de novo.');
  serial.flashing = true;
  status();
  const say = text => send('fw:log', text);
  say('O deck vai sumir e voltar algumas vezes enquanto grava. É normal!\n\n');
  try {
    if (serial.port) {
      await new Promise(r => { serial.port.close(() => r()); setTimeout(r, 1500); });
      await new Promise(r => setTimeout(r, 400));
    }
    await fw.flash(port, say);
    baudIdx = 0; // firmware novo fala na velocidade nova
    say('\n✔ Pronto! O deck vai reiniciar e reconectar.\n');
    log('Firmware gravado no deck', 'ok');
    return true;
  } catch (e) {
    say('\n✖ ' + e.message + '\n');
    log('Gravar firmware: ' + e.message, 'err');
    throw e;
  } finally {
    serial.flashing = false;
    status();
    setTimeout(connect, 1500);
  }
});

// ---------------------------------------------------------------- atualização do app (GitHub Releases)
let updateState = { state: 'nada', version: null, percent: 0 };
function setUpdate(u) { updateState = Object.assign(updateState, u); send('update', updateState); }
function setupUpdater() {
  if (!autoUpdater || !app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => setUpdate({ state: 'procurando' }));
  autoUpdater.on('update-not-available', () => setUpdate({ state: 'em-dia' }));
  autoUpdater.on('update-available', i => { setUpdate({ state: 'baixando', version: i.version, percent: 0 }); log(`Baixando o DeckFriend ${i.version}…`); });
  autoUpdater.on('download-progress', p => setUpdate({ state: 'baixando', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', i => {
    setUpdate({ state: 'pronto', version: i.version });
    log(`DeckFriend ${i.version} pronto. Reinicie pra usar.`, 'ok');
    if (tray) tray.displayBalloon && tray.displayBalloon({ title: 'DeckFriend', content: `A versão ${i.version} está pronta. Abra o app pra reiniciar.` });
  });
  autoUpdater.on('error', e => { setUpdate({ state: 'erro' }); console.warn('update', e.message); });
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 5000);
  setInterval(check, 6 * 3600 * 1000);
}
ipcMain.handle('update:get', () => ({ ...updateState, current: app.getVersion(), packaged: app.isPackaged }));
ipcMain.handle('update:check', () => { if (autoUpdater && app.isPackaged) autoUpdater.checkForUpdates().catch(() => {}); return app.isPackaged; });
ipcMain.handle('update:install', () => { quitting = true; if (ps) ps.kill(); autoUpdater.quitAndInstall(false, true); });
ipcMain.handle('action:test', (e, i) => runAction(i, false));
ipcMain.handle('lit:get', () => [...lit.entries()]);
ipcMain.handle('obs:state', (e, s) => { obsState = s; applyObsLit(); });
ipcMain.handle('firmware:get', () => fs.readFileSync(path.join(__dirname, 'firmware', 'DeckFriend_UNO.ino'), 'utf8'));
ipcMain.handle('firmware:save', async () => {
  const r = await dialog.showSaveDialog(win, { defaultPath: 'DeckFriend_UNO.txt', filters: [{ name: 'Texto', extensions: ['txt'] }] });
  if (r.canceled) return false;
  fs.copyFileSync(path.join(__dirname, 'firmware', 'DeckFriend_UNO.ino'), r.filePath);
  return true;
});
ipcMain.handle('pick:file', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Programas', extensions: ['exe', 'lnk', 'bat', 'cmd', 'url'] }, { name: 'Tudo', extensions: ['*'] }] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('login:get', () => app.getLoginItemSettings().openAtLogin);
ipcMain.handle('login:set', (e, on) => { app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] }); return true; });
ipcMain.handle('platform', () => process.platform);

// ---------------------------------------------------------------- janela e bandeja
function showWindow() {
  if (!win) createWindow();
  win.show();
  win.focus();
}
function createWindow(hidden) {
  win = new BrowserWindow({
    width: 1180, height: 760, minWidth: 960, minHeight: 620, show: !hidden,
    backgroundColor: '#0f1316', title: 'DeckFriend',
    icon: path.join(__dirname, 'src', 'icon256.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, backgroundThrottling: false }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.on('close', e => {
    if (!quitting) { e.preventDefault(); win.hide(); }
  });
  win.on('closed', () => { win = null; });
  win.webContents.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools(); });
}
function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'src', 'icon32.png')));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir DeckFriend', click: showWindow },
    { label: 'Reconectar o UNO', click: () => { disconnect(); setTimeout(connect, 500); } },
    { type: 'separator' },
    { label: 'Sair', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.on('click', showWindow);
  status();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showWindow);
  app.whenReady().then(() => {
    loadCfg();
    const hidden = process.argv.includes('--hidden') || cfg.startHidden;
    createWindow(hidden);
    createTray();
    connect();
    setupUpdater();
  });
}
app.on('before-quit', () => { quitting = true; if (ps) ps.kill(); disconnect(); });
app.on('window-all-closed', e => { /* continua na bandeja */ });
