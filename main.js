'use strict';
// DeckFriend: processo principal
// Conversa com o UNO pela serial, executa as ações e guarda a configuração.

const { app, BrowserWindow, ipcMain, shell, Tray, Menu, nativeImage, dialog, session, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { SerialPort, ReadlineParser } = require('serialport');
const fw = require('./firmware');
let autoUpdater = null;
try { autoUpdater = require('electron-updater').autoUpdater; } catch { /* rodando sem o pacote */ }

const PER_PAGE = 6;
const MAX_PAGES = 8; // páginas + pastas (o firmware 7 guarda até 8)
const KNOWN_VIDS = ['2341', '2a03', '1a86', '0403', '10c4', '239a'];

let win = null;
let tray = null;
let quitting = false;

// ---------------------------------------------------------------- configuração
const cfgFile = () => path.join(app.getPath('userData'), 'deckfriend.json');
const btn = (label, color, icon, action, toggle = false, repeat = false) => ({ label, color, icon, action, toggle, repeat });
const empty = () => btn('', '#19c3b1', 0, { type: 'nada' });
const sysEn = () => !String(app.getLocale() || '').toLowerCase().startsWith('pt');
function defaultCfg() {
  const en = sysEn();
  const L = (pt, eng) => (en ? eng : pt);
  return {
    lang: undefined,
    port: 'auto',
    rotation: 1,
    barMode: 'relogio',
    barText: '',
    startHidden: false,
    brightness: 100,
    sleepMin: 0,
    padSpeed: 3,
    notif: { enabled: false, apps: 'Discord, WhatsApp' },
    obs: { url: 'ws://127.0.0.1:4455', password: '', enabled: false },
    pages: [
      { buttons: [
        btn('Play', '#19c3b1', 1, { type: 'midia', key: 'playpause' }),
        btn(L('Proxima', 'Next'), '#19c3b1', 2, { type: 'midia', key: 'next' }),
        btn('Vol +', '#f58d00', 4, { type: 'midia', key: 'volup' }, false, true),
        btn('Vol -', '#f58d00', 5, { type: 'midia', key: 'voldown' }, false, true),
        btn(L('Mudo', 'Mute'), '#c81421', 6, { type: 'midia', key: 'mute' }, true),
        btn('Mic', '#5865f2', 7, { type: 'atalho', keys: 'ctrl+shift+m' }, true)
      ] },
      { buttons: [
        btn(L('Gravar', 'Record'), '#c81421', 9, { type: 'obs', op: 'gravar' }),
        btn('Live', '#9146ff', 10, { type: 'obs', op: 'live' }),
        btn(L('Cena 1', 'Scene 1'), '#3a4650', 11, { type: 'obs', op: 'cena', scene: 'Cena' }),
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
  if (!cfg.pages.some(p => !isFolder(p))) cfg.pages.unshift({ buttons: [] }); // sempre pelo menos 1 página normal
  for (const p of cfg.pages) {
    p.buttons = (p.buttons || []).slice(0, PER_PAGE);
    while (p.buttons.length < PER_PAGE) p.buttons.push(empty());
  }
}
function saveCfg() {
  fs.mkdirSync(path.dirname(cfgFile()), { recursive: true });
  fs.writeFileSync(cfgFile(), JSON.stringify(cfg, null, 2));
}
// No deck, as páginas normais vêm primeiro e as pastas depois (as setas só andam nas normais).
const isFolder = p => !!p && p.kind === 'pasta';
function deckOrder() {
  const nav = [], fol = [];
  cfg.pages.forEach((p, i) => (isFolder(p) ? fol : nav).push(i));
  return { order: nav.concat(fol).slice(0, MAX_PAGES), nav: Math.max(1, nav.length) };
}
const deckPageOf = cfgIdx => deckOrder().order.indexOf(cfgIdx);
const buttonAt = gi => { const o = deckOrder().order; const p = cfg.pages[o[Math.floor(gi / PER_PAGE)]]; return p && p.buttons[gi % PER_PAGE]; };

const langOf = () => cfg && cfg.lang ? cfg.lang : (sysEn() ? 'en' : 'pt');
const TT = (pt, en) => (langOf() === 'en' ? en : pt);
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
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  public static uint ForegroundPid() { uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid); return pid; }
  [DllImport("user32.dll")] static extern void mouse_event(uint flags, int dx, int dy, int data, UIntPtr extra);
  public static void Move(int dx, int dy) { mouse_event(1, dx, dy, 0, UIntPtr.Zero); }
  public static void Click(bool right) { if (right) { mouse_event(8, 0, 0, 0, UIntPtr.Zero); mouse_event(16, 0, 0, 0, UIntPtr.Zero); } else { mouse_event(2, 0, 0, 0, UIntPtr.Zero); mouse_event(4, 0, 0, 0, UIntPtr.Zero); } }
  public static void Wheel(int d) { mouse_event(0x800, 0, 0, d, UIntPtr.Zero); }
  static bool Ext(byte k) { return (k >= 0x21 && k <= 0x2E) || k == 0x5B || k == 0x5C || (k >= 0xA6 && k <= 0xB7); }
  public static void Press(byte[] keys) {
    foreach (byte k in keys) keybd_event(k, 0, Ext(k) ? 1u : 0u, UIntPtr.Zero);
    for (int i = keys.Length - 1; i >= 0; i--) keybd_event(keys[i], 0, (Ext(keys[i]) ? 1u : 0u) | 2u, UIntPtr.Zero);
  }
}
public static class Sq {
  [DllImport("winsqlite3.dll", EntryPoint = "sqlite3_open_v2")] public static extern int Open(byte[] f, out IntPtr db, int flags, IntPtr vfs);
  [DllImport("winsqlite3.dll", EntryPoint = "sqlite3_prepare_v2")] public static extern int Prepare(IntPtr db, byte[] sql, int n, out IntPtr st, IntPtr tail);
  [DllImport("winsqlite3.dll", EntryPoint = "sqlite3_step")] public static extern int Step(IntPtr st);
  [DllImport("winsqlite3.dll", EntryPoint = "sqlite3_column_int64")] public static extern long ColInt(IntPtr st, int i);
  [DllImport("winsqlite3.dll", EntryPoint = "sqlite3_column_bytes")] public static extern int ColBytes(IntPtr st, int i);
  [DllImport("winsqlite3.dll", EntryPoint = "sqlite3_column_blob")] public static extern IntPtr ColBlob(IntPtr st, int i);
  [DllImport("winsqlite3.dll", EntryPoint = "sqlite3_finalize")] public static extern int Finalize(IntPtr st);
  [DllImport("winsqlite3.dll", EntryPoint = "sqlite3_close")] public static extern int Close(IntPtr db);
  static byte[] Z(string s) { return System.Text.Encoding.UTF8.GetBytes(s + "\0"); }
  public static string Text(IntPtr st, int i) {
    IntPtr p = ColBlob(st, i); int n = ColBytes(st, i);
    if (p == IntPtr.Zero || n <= 0) return "";
    byte[] b = new byte[n]; Marshal.Copy(p, b, 0, n);
    return System.Text.Encoding.UTF8.GetString(b);
  }
  // lê as notificações novas (Id > last) de uma cópia do banco de notificações do Windows
  public static string Query(string file, long last) {
    IntPtr db;
    if (Open(Z(file), out db, 2, IntPtr.Zero) != 0) return "ERRO abrir";
    var sb = new System.Text.StringBuilder();
    try {
      string sql = last < 0
        ? "SELECT MAX(Id), '', '' FROM Notification"
        : "SELECT n.Id, h.PrimaryId, n.Payload FROM Notification n JOIN NotificationHandler h ON h.RecordId = n.HandlerId WHERE n.Id > " + last + " AND n.Type = 'toast' ORDER BY n.Id LIMIT 20";
      IntPtr st;
      if (Prepare(db, Z(sql), -1, out st, IntPtr.Zero) != 0) return "ERRO consulta";
      while (Step(st) == 100) {
        string row = ColInt(st, 0) + "\t" + Text(st, 1) + "\t" + Text(st, 2);
        sb.Append(Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(row))).Append(" ");
      }
      Finalize(st);
    } finally { Close(db); }
    return sb.ToString();
  }
}
'@
$script:asTask = $null
$script:mm = $null
function Get-Music {
  try {
    if (-not $script:asTask) {
      Add-Type -AssemblyName System.Runtime.WindowsRuntime
      $gen = 'IAsyncOperation' + [char]96 + '1'
      $script:asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq $gen })[0]
      [void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
    }
    $T = { param($op, $type) $t = $script:asTask.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(2000); $t.Result }
    if (-not $script:mm) { $script:mm = & $T ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]) }
    $s = $script:mm.GetCurrentSession()
    if (-not $s) { return 'MUSIC ' }
    $p = & $T ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    $st = [string]$s.GetPlaybackInfo().PlaybackStatus
    $txt = [string]$p.Artist + [char]9 + [string]$p.Title + [char]9 + $st
    return 'MUSIC ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($txt))
  } catch { return 'MUSIC ' }
}
[Console]::Out.WriteLine('PRONTO')
while ($true) {
  $l = [Console]::In.ReadLine()
  if ($l -eq $null) { break }
  try {
    if ($l.StartsWith('K ')) {
      [byte[]]$ks = @($l.Substring(2).Split(',') | ForEach-Object { [byte][int]$_ })
      [DeckKeys]::Press($ks)
    } elseif ($l -eq 'F') {
      $n = ''
      try { $n = (Get-Process -Id ([DeckKeys]::ForegroundPid())).ProcessName } catch { }
      [Console]::Out.WriteLine('FG ' + $n)
    } elseif ($l.StartsWith('MM ')) {
      $d = $l.Substring(3).Split(',')
      [DeckKeys]::Move([int]$d[0], [int]$d[1])
    } elseif ($l -eq 'MCL') { [DeckKeys]::Click($false)
    } elseif ($l -eq 'MCR') { [DeckKeys]::Click($true)
    } elseif ($l.StartsWith('MW ')) { [DeckKeys]::Wheel([int]$l.Substring(3))
    } elseif ($l.StartsWith('N ')) {
      $out = ''
      try {
        $src = Join-Path $env:LOCALAPPDATA 'Microsoft\Windows\Notifications'
        $tmp = Join-Path $env:TEMP 'deckfriend_wpn'
        [void](New-Item -ItemType Directory -Force -Path $tmp)
        Copy-Item -Force (Join-Path $src 'wpndatabase.db') (Join-Path $tmp 'w.db')
        if (Test-Path (Join-Path $src 'wpndatabase.db-wal')) { Copy-Item -Force (Join-Path $src 'wpndatabase.db-wal') (Join-Path $tmp 'w.db-wal') } else { Remove-Item -ErrorAction SilentlyContinue (Join-Path $tmp 'w.db-wal') }
        Remove-Item -ErrorAction SilentlyContinue (Join-Path $tmp 'w.db-shm')
        $out = [Sq]::Query((Join-Path $tmp 'w.db'), [long]$l.Substring(2))
      } catch { $out = 'ERRO ' + $_.Exception.Message }
      [Console]::Out.WriteLine('NOTIFS ' + $out)
    } elseif ($l -eq 'M') {
      [Console]::Out.WriteLine((Get-Music))
    } elseif ($l -eq 'L') {
      $n = (Get-Process | Where-Object { $_.MainWindowTitle } | Select-Object -ExpandProperty ProcessName -Unique) -join '|'
      [Console]::Out.WriteLine('APPS ' + $n)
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
  let buf = '';
  ps.stdout.on('data', d => {
    buf += d.toString();
    let k;
    while ((k = buf.indexOf('\n')) >= 0) {
      const s = buf.slice(0, k).trim();
      buf = buf.slice(k + 1);
      if (s.startsWith('ERRO')) log('Teclado: ' + s, 'err');
      else if (s.startsWith('FG ')) resolveAsk('FG', s.slice(3).trim());
      else if (s.startsWith('APPS ')) resolveAsk('APPS', s.slice(5).split('|').filter(Boolean));
      else if (s.startsWith('NOTIFS')) resolveAsk('NOTIFS', s.slice(6).trim());
      else if (s.startsWith('MUSIC')) {
        let m = null;
        try {
          const raw = s.slice(5).trim();
          if (raw) { const [artist, title, st] = Buffer.from(raw, 'base64').toString('utf8').split('\t'); m = { artist, title, playing: st === 'Playing' }; }
        } catch { /* sem música */ }
        resolveAsk('MUSIC', m);
      }
    }
  });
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
// perguntas ao PowerShell (programa em foco, janelas abertas)
const asks = { FG: [], APPS: [], MUSIC: [], NOTIFS: [] };
function resolveAsk(kind, val) { const list = asks[kind]; asks[kind] = []; list.forEach(r => r(val)); }
function ask(kind, cmd) {
  const p = keyHelper();
  const empty = kind === 'APPS' ? [] : kind === 'MUSIC' ? null : kind === 'NOTIFS' ? 'ERRO tempo' : '';
  if (!p) return Promise.resolve(empty);
  return new Promise(res => {
    asks[kind].push(res);
    if (asks[kind].length === 1) p.stdin.write(cmd + '\n');
    setTimeout(() => res(empty), 3000);
  });
}
const foregroundApp = () => ask('FG', 'F');
const openApps = () => ask('APPS', 'L');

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

const sleep = ms => new Promise(r => setTimeout(r, ms));
const runningMacros = new Set();

// executa UMA ação (também usada pelos passos de macro)
async function doAction(a) {
  switch (a.type) {
    case 'nada': break;
    case 'midia': pressKeys([VK[a.key]]); break;
    case 'atalho': pressKeys(parseCombo(a.keys)); break;
    case 'texto': typeText(a.text || ''); break;
    case 'site': if (!/^[a-z]+:\/\//i.test(a.url || '')) throw new Error('O link precisa começar com http:// ou https://'); await shell.openExternal(a.url); break;
    case 'abrir': {
      if (!a.path) throw new Error('Escolha o programa ou arquivo');
      if (a.args && a.args.trim()) spawn(a.path, a.args.match(/"[^"]*"|\S+/g).map(x => x.replace(/^"|"$/g, '')), { detached: true, stdio: 'ignore', cwd: path.dirname(a.path) }).unref();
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
    case 'pagina':
    case 'pasta': {
      const di = deckPageOf(Number(a.type === 'pasta' ? a.folder : (Number(a.page) || 1) - 1));
      if (di < 0) throw new Error(a.type === 'pasta' ? 'Essa pasta não existe mais' : 'Essa página não existe mais');
      if (serial.ready) { autoSwitch.active = null; queueLine('G,' + di); }
      break;
    }
    case 'tela': if (serial.ready) queueLine('Q'); break;
    case 'touchpad':
      if (!serial.ready) break;
      if (process.platform !== 'win32') throw new Error('O touchpad por enquanto só funciona no Windows');
      stopAnims();
      serial.queue = serial.queue.filter(it => !it.img || it.img === serial.imgActive);
      serial.padMode = true;
      queueLine('J,1');
      break;
    case 'esperar': await sleep(Math.max(0, Math.min(60000, Number(a.ms) || 0))); break;
    case 'obs': send('obs:do', a); await sleep(120); break;
    case 'sharevision': {
      const op = ['alternar', 'transmitir', 'parar'].includes(a.op) ? a.op : 'alternar';
      await shell.openExternal('sharevision://' + op + (a.tv ? '?tv=' + encodeURIComponent(a.tv) : ''));
      break;
    }
    case 'macro': {
      for (const step of a.steps || []) {
        if (step.type === 'macro') continue; // macro dentro de macro, não
        await doAction(step);
        await sleep(40); // um respiro entre os passos (atalhos seguidos às vezes se atropelam)
      }
      break;
    }
  }
}

async function runAction(i, fromDeck) {
  const b = buttonAt(i);
  if (!b) return;
  if (isLive(b) && b.live.type === 'dado') {
    const sides = Math.max(2, Math.min(1000, Number(b.live.sides) || 20));
    const value = 1 + Math.floor(Math.random() * sides);
    const ci = deckOrder().order[Math.floor(i / PER_PAGE)];
    send('live:roll', { ci, s: i % PER_PAGE, value, sides });
    log(`${fromDeck ? 'Rolou' : 'Testou'} d${sides}: ${value}`, 'press');
    return;
  }
  const a = b.action || { type: 'nada' };
  if (a.type === 'macro') {
    if (runningMacros.has(i)) return; // já está rodando: ignora o toque repetido
    runningMacros.add(i);
  }
  try {
    await doAction(a);
    if (b.toggle && a.type !== 'obs' && !b.repeat) setLit(i, !lit.get(i));
    const now = Date.now();
    if (!b.repeat || now - (lastLog.get(i) || 0) > 1500) log(`${fromDeck ? 'Apertou' : 'Testou'}: ${b.label || 'botão ' + (i + 1)}${b.repeat && fromDeck ? ' (segurando repete)' : ''}`, 'press');
    lastLog.set(i, now);
  } catch (e) {
    log(`${b.label || 'Botão'}: ${e.message}`, 'err');
  } finally { runningMacros.delete(i); }
}

function setLit(i, v) {
  v = !!v;
  if (lit.get(i) === v) return;
  lit.set(i, v);
  if (serial.ready) queueLine(`S,${i},${v ? 1 : 0}`);
  send('lit', [...lit.entries()]);
}
function applyObsLit() {
  deckOrder().order.forEach((ci, di) => cfg.pages[ci].buttons.forEach((b, s) => {
    const a = b.action || {};
    if (a.type !== 'obs') return;
    const i = di * PER_PAGE + s;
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
const serial = { port: null, path: null, ready: false, queue: [], timer: null, waitLine: false, inflight: 0, window: 1, chunk: 60, fwVersion: null, flashing: false, deckPage: 0 };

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
// Fila de envio. Linha de texto: manda e espera "A". Pedaços de imagem: podem ir até
// "janela" pedaços sem esperar (o UNO tem caixa pra isso), e cada um volta como "a" (ou "A" no último).
function armTimer() {
  clearTimeout(serial.timer);
  // O UNO desiste de uma imagem travada em 1,5 s. Então o PC espera mais que isso (2,5 s) e,
  // se nada respondeu, assume que perdeu a sincronia: limpa a fila e manda tudo de novo.
  if (serial.inflight) serial.timer = setTimeout(resync, 2500);   // imagem travada no meio: ressincroniza
  else if (serial.waitLine) serial.timer = setTimeout(() => { serial.waitLine = false; pump(); }, 1500); // linha sem resposta: só segue
}
function resync() {
  serial.waitLine = false;
  serial.inflight = 0;
  serial.queue = [];
  stopAnims();
  if (!serial.port) return;
  log('O deck parou de responder; reenviando a configuração…', 'warn');
  serial.needConfig = true;
  serial.port.write('\nH\n'); // \n limpa qualquer linha pela metade; o DECK de volta dispara o sendConfig
}
function pump() {
  if (!serial.port) return;
  while (serial.queue.length) {
    const it = serial.queue[0];
    if (it.bin) {
      if (serial.waitLine || serial.inflight >= serial.window) break;
      serial.queue.shift();
      serial.inflight++;
      serial.port.write(it.bin);
      continue;
    }
    if (serial.waitLine || serial.inflight) break;
    serial.queue.shift();
    if (it.img) serial.imgActive = it.img;
    serial.port.write(it.line + '\n');
    if (it.noAck) continue;
    serial.waitLine = true;
    break;
  }
  armTimer();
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
  queueLine(`X,${gi},${b.imgW},${b.imgH},${data.length},${b.imgFull ? 1 : 0}`, id);
  for (let o = 0; o < data.length; o += chunk) serial.queue.push({ bin: data.subarray(o, o + chunk), img: id, gi });
  pump();
}
const imgPending = gi => serial.queue.some(it => it.gi === gi && it.bin);

// ---------- animação (GIF) guiada pelos "ok" do UNO ----------
// Em vez de depender do timer do Windows (que acorda de 15 em 15 ms), cada "a"/"A" que chega
// já tenta mandar o próximo quadro que estiver na hora.
let animTimer = null;
const stats = new Map(); // gi -> { frames, bytes }
function stopAnims() {
  anims.clear();
  clearTimeout(animTimer);
  animTimer = null;
}
function animStep() {
  clearTimeout(animTimer);
  animTimer = null;
  if (!serial.ready || serial.sleeping || !anims.size) return;
  const now = Date.now();
  let next = Infinity;
  for (const [gi, a] of anims) {
    if (!imgPending(gi) && now >= a.due) {
      a.idx = (a.idx + 1) % a.frames.length;
      const r = encodeFrame(a.frames[a.idx], a.shown, 2);
      queueImage(gi, a.b, r.buf);
      a.shown = r.shown;
      const d = Math.max(40, (a.b.imgFrames[a.idx] && a.b.imgFrames[a.idx].d) || 100);
      a.due = Math.max(a.due + d, now); // mantém o ritmo; se atrasou, não tenta "recuperar" em rajada
      const st = stats.get(gi) || { frames: 0, bytes: 0 };
      st.frames++;
      st.bytes += r.buf.length;
      stats.set(gi, st);
    }
    if (!imgPending(gi)) next = Math.min(next, a.due);
  }
  if (next < Infinity) animTimer = setTimeout(animStep, Math.max(1, next - Date.now()));
}
setInterval(() => {
  if (!stats.size) { send('anim:stats', null); return; }
  let frames = 0, bytes = 0;
  for (const st of stats.values()) { frames = Math.max(frames, st.frames); bytes += st.bytes; }
  const total = [...stats.values()].reduce((x, st) => x + st.frames, 0);
  send('anim:stats', { fps: frames, bytes: total ? Math.round(bytes / total) : 0, gifs: stats.size });
  stats.clear();
}, 1000);

function sendImages(pg) {
  stopAnims();
  // descarta imagens que ainda nem começaram (a página mudou de novo)
  serial.queue = serial.queue.filter(it => !it.img || it.img === serial.imgActive);
  serial.deckPage = pg;
  serial.sleeping = false;
  liveShown.clear();
  const ci = deckOrder().order[pg];
  const p = cfg.pages[ci];
  if (!p) return;
  const now = Date.now();
  p.buttons.forEach((b, s) => {
    if (isLive(b)) return; // botão vivo: quem desenha é a interface (live:frame)
    if (!b.imgSrc && !b.icon) return;
    const frames = framesOf(b);
    if (!frames) return;
    const gi = pg * PER_PAGE + s;
    const multi = frames.length > 1;
    const first = encodeFrame(frames[0], null, multi ? 1 : 0);
    queueImage(gi, b, first.buf);
    if (multi) anims.set(gi, { b, frames, idx: 0, shown: first.shown, due: now + Math.max(40, b.imgFrames[0].d || 100) });
  });
  send('live:refresh', ci);
  pump();
  animStep();
}

// ---------- botões vivos (relógio, CPU, RAM, música, dado) ----------
// A interface desenha o botão num canvas e manda aqui; só o que mudou vai pro deck.
const liveShown = new Map(); // gi -> o que está na tela
const isLive = b => !!(b && b.live && b.live.type);
function decodeRle(buf, n) {
  const out = new Uint16Array(n);
  let p = 0;
  for (let i = 0; i + 2 < buf.length && p < n; i += 3) {
    const c = (buf[i + 1] << 8) | buf[i + 2];
    for (let k = 0; k < buf[i] && p < n; k++) out[p++] = c;
  }
  return out;
}
ipcMain.handle('live:frame', (e, { ci, s, w, h, rle }) => {
  if (!serial.ready || serial.sleeping || serial.flashing || serial.padMode) return false;
  const di = deckPageOf(ci);
  if (di < 0 || di !== serial.deckPage) return false;
  const gi = di * PER_PAGE + s;
  if (imgPending(gi)) return false; // o quadro anterior ainda está indo: descarta este (a interface manda de novo)
  const cur = decodeRle(Buffer.from(rle, 'base64'), w * h);
  const prev = liveShown.get(gi);
  const r = encodeFrame(cur, prev && prev.length === cur.length ? prev : null, 0);
  liveShown.set(gi, r.shown);
  queueImage(gi, { imgW: w, imgH: h, imgFull: true }, r.buf);
  return true;
});

// dados pros botões vivos: CPU, RAM e música, uma vez por segundo
let lastCpu = os.cpus().map(c => c.times);
let musicTick = 0;
setInterval(async () => {
  const anyLive = cfg && cfg.pages.some(p => p.buttons.some(isLive));
  if (!anyLive || !win) return;
  const cpus = os.cpus().map(c => c.times);
  let idle = 0, total = 0;
  cpus.forEach((t, i) => {
    const o = lastCpu[i] || t;
    const tot = (t.user - o.user) + (t.nice - o.nice) + (t.sys - o.sys) + (t.idle - o.idle) + (t.irq - o.irq);
    total += tot;
    idle += t.idle - o.idle;
  });
  lastCpu = cpus;
  const data = {
    cpu: total ? Math.round(100 * (1 - idle / total)) : 0,
    ram: Math.round(100 * (1 - os.freemem() / os.totalmem())),
    ramUsedGb: (os.totalmem() - os.freemem()) / 1073741824,
    ramTotalGb: os.totalmem() / 1073741824
  };
  const wantsMusic = cfg.pages.some(p => p.buttons.some(b => isLive(b) && b.live.type === 'musica'));
  if (wantsMusic && process.platform === 'win32' && (musicTick++ % 2 === 0)) data.music = await ask('MUSIC', 'M');
  send('live:data', data);
}, 1000);

function gotAck() {
  if (serial.waitLine) serial.waitLine = false;
  else if (serial.inflight > 0) serial.inflight--;
  pump();
  if (anims.size) animStep();
}

function sendConfig() {
  const { order, nav } = deckOrder();
  queueLine(`N,${nav},${order.length}`);
  order.forEach((ci, pi) => cfg.pages[ci].buttons.forEach((b, s) => {
    const hasImg = isLive(b) || !!((b.imgSrc || b.icon) && b.imgFrames && b.imgFrames.length);
    const used = b.label || b.icon || hasImg;
    const icon = hasImg ? 255 : (b.icon | 0);
    const flags = (b.repeat ? 1 : 0) | (hasImg && (b.imgFull || isLive(b)) ? 2 : 0);
    queueLine(`B,${pi * PER_PAGE + s},${used ? hex565(b.color) : '0'},${used ? icon : 0},${flags},${ascii(b.label).slice(0, 11)}`);
  }));
  const maxDeck = (serial.fwVersion || 0) >= 7 ? MAX_PAGES : 4;
  for (let i = order.length * PER_PAGE; i < maxDeck * PER_PAGE; i++) queueLine(`B,${i},0,0,0,`);
  queueLine('L,' + Math.max(10, Math.min(100, cfg.brightness | 0 || 100)));
  queueLine('Z,' + Math.max(0, Math.min(120, cfg.sleepMin | 0)));
  for (const [i, v] of lit) queueLine(`S,${i},${v ? 1 : 0}`);
  queueLine('O,' + ((cfg.rotation | 0) & 3));
  if ((serial.fwVersion || 0) >= 14) queueLine('I,' + (langOf() === 'en' ? 1 : 0));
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
  send('status', { connected: serial.ready, port: serial.path, fw: serial.fwVersion, fwApp: fw.bundledVersion(), flashing: serial.flashing, screen: serial.screen });
  if (tray) tray.setToolTip(serial.ready ? TT(`DeckFriend: conectado em ${serial.path}`, `DeckFriend: connected on ${serial.path}`) : TT('DeckFriend: procurando o UNO…', 'DeckFriend: looking for the UNO…'));
}

async function pickPort() {
  const ports = await SerialPort.list();
  if (cfg.port && cfg.port !== 'auto') return ports.find(p => p.path === cfg.port) ? cfg.port : null;
  const known = ports.find(p => p.vendorId && KNOWN_VIDS.includes(p.vendorId.toLowerCase()));
  return known ? known.path : null;
}

// o firmware 4+ usa 500000; o antigo usa 115200 (pra conseguir conversar e oferecer a atualização)
const BAUDS = [500000, 1000000, 115200]; // firmware 10+ e 4..8 | firmware 9 | antigo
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
  clearTimeout(serial.timer);
  serial.waitLine = false;
  serial.inflight = 0;
  stopAnims();
  const wasReady = serial.ready;
  serial.port = null;
  serial.ready = false;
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
    serial.padMode = false;
    if (serial.port) setTimeout(() => serial.port && serial.port.write('H\n'), 300);
    return;
  }
  if (l.startsWith('DECK,')) {
    const wasReady = serial.ready;
    serial.ready = true;
    serial.fwVersion = Number(l.split(',')[4]) || 2;  // a v0.2 não mandava a versão
    serial.chunk = Number(l.split(',')[5]) || 60;     // tamanho do pedaço que o UNO aguenta
    serial.window = Number(l.split(',')[6]) || 1;     // quantos pedaços podem ir sem esperar
    const ram = Number(l.split(',')[7]);
    const TELAS = { '7789': 'ST7789', '9341': 'ILI9341', '9486': 'ILI9486', '9488': 'ILI9488', '9481': 'ILI9481', '9325': 'ILI9325', '7796': 'ST7796', '6814': 'RM68140', '1581': 'R61581', '9595': 'HX8347-I', '7783': 'ST7781', '5408': 'SPFD5408', '154': 'S6D0154', '8357': 'HX8357D' };
    const tid = (l.split(',')[8] || '').trim().toUpperCase();
    serial.screen = tid ? (TELAS[tid.replace(/^0+/, '')] || 'desconhecida') + ' (0x' + tid + ')' : null;
    if (ram > 0 && !wasReady) log(`Deck: firmware ${serial.fwVersion}, ${BAUDS[baudIdx]} baud, ${ram} bytes de RAM livre${serial.screen ? ', tela ' + serial.screen : ''}`);
    if (ram > 0 && ram < 150) log('O UNO está com pouca RAM livre; se travar, me avise.', 'warn');
    serial.quiet = false;
    if (serial.fwVersion < fw.bundledVersion()) log(`O deck está com o firmware ${serial.fwVersion}; tem o ${fw.bundledVersion()} pra gravar.`, 'warn');
    status();
    if (!wasReady) log(`Conectado ao UNO em ${serial.path}`, 'ok');
    if (serial.needConfig) { serial.needConfig = false; sendConfig(); }
    return;
  }
  if (l.startsWith('P,')) { const i = Number(l.slice(2)); if (!Number.isNaN(i)) runAction(i, true); return; }
  if (l.startsWith('G,')) {
    const dp = Number(l.slice(2));
    serial.deckPage = dp;
    if (autoSwitch.active != null && dp !== autoSwitch.active) autoSwitch.active = null; // trocou na mão
    const ci = deckOrder().order[dp];
    if (ci != null) send('deckPage', ci);
    return;
  }
  if (l === 'Z,1') { serial.sleeping = true; stopAnims(); return; } // a tela apagou
  if (l.startsWith('T,')) { const [x, y] = l.slice(2).split(',').map(Number); padMove(x, y); return; }
  if (l === 'U') { padUp(); return; }
  if (l === 'J,0') { serial.padMode = false; pad.down = false; log('Saiu do touchpad'); return; } // o deck já redesenha e pede as imagens (W)
  if (l.startsWith('O,')) { // girou pela própria tela
    const r = Number(l.slice(2)) & 3;
    if (cfg.rotation !== r) { cfg.rotation = r; saveCfg(); send('rotation', r); }
    return;
  }
}

// ---------------------------------------------------------------- touchpad
// O UNO manda a posição do dedo (T,x,y) e U ao soltar. Aqui vira movimento de mouse, clique e rolagem.
const pad = { down: false, t0: 0, x0: 0, y0: 0, lx: 0, ly: 0, fx: 0, fy: 0, moved: 0, scroll: false, acc: 0 };
const deckW = () => (((cfg.rotation | 0) & 1) ? 320 : 240);
function padMove(x, y) {
  if (!pad.down) {
    Object.assign(pad, { down: true, t0: Date.now(), x0: x, y0: y, lx: x, ly: y, fx: x, fy: y, moved: 0, acc: 0, scroll: x > deckW() - 44 });
    return;
  }
  // suaviza (o touch resistivo treme um pouco)
  pad.fx += (x - pad.fx) * 0.6;
  pad.fy += (y - pad.fy) * 0.6;
  const dx = pad.fx - pad.lx, dy = pad.fy - pad.ly;
  pad.lx = pad.fx;
  pad.ly = pad.fy;
  pad.moved += Math.abs(dx) + Math.abs(dy);
  if (pad.scroll) {
    pad.acc += dy;
    const steps = Math.trunc(pad.acc / 6);
    if (steps) { pad.acc -= steps * 6; mouseCmd('MW ' + (-steps * 60)); }
    return;
  }
  const sp = Math.max(1, Math.min(6, cfg.padSpeed || 3));
  const accel = 1 + Math.min(2, Math.hypot(dx, dy) / 6); // mexeu rápido, vai mais longe
  const mx = Math.round(dx * sp * accel), my = Math.round(dy * sp * accel);
  if (mx || my) mouseCmd(`MM ${mx},${my}`);
}
function padUp() {
  if (!pad.down) return;
  pad.down = false;
  const dt = Date.now() - pad.t0;
  if (pad.scroll || pad.moved > 8) return;
  mouseCmd(dt > 550 ? 'MCR' : 'MCL'); // toque rápido = clique; segurar = clique direito
}
function mouseCmd(c) { const p = keyHelper(); if (p) p.stdin.write(c + '\n'); }

// ---------------------------------------------------------------- notificações no deck
// O Windows guarda as notificações que aparecem no canto da tela num banco SQLite. O app lê
// uma cópia dele de 3 em 3 segundos e manda pro deck as dos apps escolhidos.
const notifState = { last: -1, busy: false, warned: false };
function xmlText(x) {
  return String(x || '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
}
function parseToast(payload) {
  const texts = [...String(payload).matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)].map(m => xmlText(m[1])).filter(Boolean);
  return { title: texts[0] || '', body: texts.slice(1).join(' ') };
}
function appLabel(primaryId) {
  const p = String(primaryId).toLowerCase();
  if (p.includes('discord')) return 'Discord';
  if (p.includes('whatsapp')) return 'WhatsApp';
  if (p.includes('telegram')) return 'Telegram';
  if (p.includes('outlook') || p.includes('mail')) return 'E-mail';
  const seg = String(primaryId).split(/[!.\\/_]/).filter(Boolean);
  return seg[seg.length - 1] || 'App';
}
setInterval(async () => {
  if (!cfg || !cfg.notif || !cfg.notif.enabled || process.platform !== 'win32' || notifState.busy) return;
  notifState.busy = true;
  try {
    const out = await ask('NOTIFS', 'N ' + notifState.last);
    if (!out || out.startsWith('ERRO')) {
      if (!notifState.warned) { log('Notificações: não consegui ler as notificações do Windows (' + (out || 'sem resposta') + ')', 'err'); notifState.warned = true; }
      return;
    }
    const rows = out.split(' ').filter(Boolean).map(b => Buffer.from(b, 'base64').toString('utf8').split('\t'));
    if (notifState.last < 0) { notifState.last = Number(rows[0] && rows[0][0]) || 0; return; } // primeira vez: só marca onde está
    const wanted = String(cfg.notif.apps || '').toLowerCase().split(/[,;]/).map(x => x.trim()).filter(Boolean);
    for (const [id, primaryId, payload] of rows) {
      notifState.last = Math.max(notifState.last, Number(id) || 0);
      const app = appLabel(primaryId);
      if (wanted.length && !wanted.some(w => String(primaryId).toLowerCase().includes(w) || app.toLowerCase().includes(w))) continue;
      const t = parseToast(payload);
      const text = [app, t.title, t.body].filter(Boolean).join(': ');
      log('🔔 ' + text);
      send('notif', { app, title: t.title, body: t.body });
      if (serial.ready) queueLine('V,' + ascii(text).slice(0, 53));
    }
  } finally { notifState.busy = false; }
}, 3000);

setInterval(() => {
  if (serial.flashing) return;
  if (!serial.port) { connect(); return; }
  if (serial.ready) {
    if (!serial.queue.length && !serial.inflight && !serial.waitLine) {
      if ((serial.fwVersion || 0) >= 11) queueLine('K');
      else serial.queue.push({ line: 'K', noAck: true }); // firmware até 10 não responde o K
      pump();
    }
    sendBar(false);
  }
}, 2000);

// ---------------------------------------------------------------- página por programa
// Cada página/pasta pode ter uma lista de programas: quando um deles fica em foco, o deck pula pra ela,
// e volta pra onde estava quando você sai do programa.
const autoSwitch = { active: null, back: 0, lastApp: '' };
const appNames = str => String(str || '').toLowerCase().split(/[,;]/).map(x => x.trim().replace(/\.exe$/, '')).filter(Boolean);
setInterval(async () => {
  if (!serial.ready || serial.flashing || process.platform !== 'win32') return;
  const { order } = deckOrder();
  const watched = order.map(ci => appNames(cfg.pages[ci].apps));
  if (!watched.some(l => l.length)) return;
  const fg = (await foregroundApp()).toLowerCase();
  if (!fg || fg === autoSwitch.lastApp) return;
  autoSwitch.lastApp = fg;
  if (fg === 'deckfriend' || fg === 'electron') return; // mexendo no próprio app: não muda nada
  const di = watched.findIndex(l => l.includes(fg));
  if (di >= 0) {
    if (di === serial.deckPage) return;
    if (autoSwitch.active == null) autoSwitch.back = serial.deckPage;
    autoSwitch.active = di;
    queueLine('G,' + di);
  } else if (autoSwitch.active != null) {
    if (serial.deckPage === autoSwitch.active) queueLine('G,' + autoSwitch.back);
    autoSwitch.active = null;
  }
}, 800);

// ---------------------------------------------------------------- IPC
ipcMain.handle('cfg:get', () => cfg);
ipcMain.handle('cfg:set', (e, c) => {
  const langChanged = c.lang !== (cfg && cfg.lang);
  cfg = c;
  if (langChanged && tray) { tray.setContextMenu(trayMenu()); status(); }
  stopAnims();
  saveCfg();
  applyObsLit();
  if (serial.ready) sendConfig();
  return true;
});
// o navegador só deixa capturar som depois de um "gesto" do usuário; o processo principal pode dar esse gesto
ipcMain.handle('viz:start', () => win && win.webContents.executeJavaScript('window.__startViz && window.__startViz()', true));
ipcMain.handle('apps:foreground', () => foregroundApp());
ipcMain.handle('apps:open', () => openApps());
ipcMain.handle('ports:list', async () => (await SerialPort.list()).map(p => ({ path: p.path, name: p.friendlyName || p.manufacturer || '', vid: p.vendorId })));
ipcMain.handle('serial:reconnect', async () => { disconnect(); await new Promise(r => setTimeout(r, 500)); connect(); });
ipcMain.handle('serial:status', () => ({ connected: serial.ready, port: serial.path, fw: serial.fwVersion, fwApp: fw.bundledVersion(), flashing: serial.flashing, screen: serial.screen }));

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
    if (tray) tray.displayBalloon && tray.displayBalloon({ title: 'DeckFriend', content: TT(`A versão ${i.version} está pronta. Abra o app pra reiniciar.`, `Version ${i.version} is ready. Open the app to restart.`) });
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
  tray.setContextMenu(trayMenu());
  tray.on('click', showWindow);
  status();
}
function trayMenu() {
  return Menu.buildFromTemplate([
    { label: TT('Abrir DeckFriend', 'Open DeckFriend'), click: showWindow },
    { label: TT('Reconectar o UNO', 'Reconnect the UNO'), click: () => { disconnect(); setTimeout(connect, 500); } },
    { type: 'separator' },
    { label: TT('Sair', 'Quit'), click: () => { quitting = true; app.quit(); } }
  ]);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showWindow);
  app.whenReady().then(() => {
    loadCfg();
    const hidden = process.argv.includes('--hidden') || cfg.startHidden;
    // visualizador: deixa a interface capturar o som que está saindo do PC (loopback)
    session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
      desktopCapturer.getSources({ types: ['screen'] }).then(src => callback({ video: src[0], audio: 'loopback' })).catch(() => callback({}));
    });
    createWindow(hidden);
    createTray();
    connect();
    setupUpdater();
  });
}
app.on('before-quit', () => { quitting = true; if (ps) ps.kill(); disconnect(); });
app.on('window-all-closed', e => { /* continua na bandeja */ });
