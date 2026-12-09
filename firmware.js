'use strict';
// DeckFriend: grava o firmware no UNO sozinho, usando o arduino-cli oficial.
// Na primeira vez baixa o arduino-cli, o pacote das placas AVR e as bibliotecas da tela.

const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const https = require('https');
const { spawn } = require('child_process');
const { StringDecoder } = require('string_decoder');

const CLI_NAME = process.platform === 'win32' ? 'arduino-cli.exe' : 'arduino-cli';
const LIBS = ['MCUFRIEND_kbv', 'Adafruit GFX Library', 'Adafruit TouchScreen'];
const SKETCH = path.join(__dirname, 'firmware', 'DeckFriend_UNO.ino');
const ENV = { ...process.env, ARDUINO_LOCALE: 'en', LANG: 'en_US.UTF-8' };

const binDir = () => path.join(app.getPath('userData'), 'bin');

function bundledVersion() {
  try {
    const m = fs.readFileSync(SKETCH, 'utf8').match(/#define\s+FW_VERSION\s+(\d+)/);
    return m ? Number(m[1]) : 0;
  } catch { return 0; }
}

function findCli() {
  const local = path.join(binDir(), CLI_NAME);
  if (fs.existsSync(local)) return local;
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const f = path.join(dir, CLI_NAME);
    try { if (fs.statSync(f).isFile()) return f; } catch { /* segue */ }
  }
  return null;
}

function download(url, dest, onProgress, redirects = 0) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'DeckFriend' } }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirects > 8) return reject(new Error('Redirecionamentos demais'));
        return resolve(download(new URL(res.headers.location, url).toString(), dest, onProgress, redirects + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('Erro HTTP ' + res.statusCode)); }
      const total = Number(res.headers['content-length']) || 0;
      let got = 0;
      const out = fs.createWriteStream(dest);
      res.on('data', c => { got += c.length; if (onProgress && total) onProgress(got / total); });
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve(dest)));
      out.on('error', reject);
    }).on('error', reject);
  });
}

function run(cmd, args, onText) {
  return new Promise(resolve => {
    let p;
    try { p = spawn(cmd, args, { env: ENV, windowsHide: true }); } catch (e) { return resolve({ code: -1, out: e.message }); }
    const d1 = new StringDecoder('utf8');
    const d2 = new StringDecoder('utf8');
    let out = '';
    let done = false;
    p.stdout.on('data', b => { const s = d1.write(b); out += s; if (onText) onText(s); });
    p.stderr.on('data', b => { const s = d2.write(b); out += s; if (onText) onText(s); });
    p.on('error', e => { if (!done) { done = true; resolve({ code: -1, out: out + e.message }); } });
    p.on('close', code => { if (!done) { done = true; resolve({ code, out }); } });
  });
}

async function ensureCli(say) {
  let cli = findCli();
  if (cli) return cli;
  say('Baixando o arduino-cli (só na primeira vez, uns 30 MB)…\n');
  await fsp.mkdir(binDir(), { recursive: true });
  const plat = process.platform;
  const arm = process.arch === 'arm64';
  let file;
  if (plat === 'win32') file = 'arduino-cli_latest_Windows_64bit.zip';
  else if (plat === 'darwin') file = arm ? 'arduino-cli_latest_macOS_ARM64.tar.gz' : 'arduino-cli_latest_macOS_64bit.tar.gz';
  else file = arm ? 'arduino-cli_latest_Linux_ARM64.tar.gz' : 'arduino-cli_latest_Linux_64bit.tar.gz';
  const tmp = path.join(os.tmpdir(), file);
  let last = -1;
  await download('https://downloads.arduino.cc/arduino-cli/' + file, tmp, f => {
    const pct = Math.floor(f * 10) * 10;
    if (pct !== last) { last = pct; say(`  ${pct}%\n`); }
  });
  // o tar vem no Windows 10+ e também abre .zip
  const r = await run('tar', ['-xf', tmp, '-C', binDir()]);
  if (r.code !== 0) throw new Error('Não consegui extrair o arduino-cli: ' + r.out);
  cli = path.join(binDir(), CLI_NAME);
  if (plat !== 'win32') fs.chmodSync(cli, 0o755);
  return cli;
}

async function ensureCoreAndLibs(cli, say) {
  const list = await run(cli, ['core', 'list', '--format', 'json']);
  let has = false;
  try {
    const j = JSON.parse(list.out);
    const arr = Array.isArray(j) ? j : (j.platforms || []);
    has = arr.some(p => p.id === 'arduino:avr');
  } catch { /* instala */ }
  if (!has) {
    say('Instalando o pacote do Arduino UNO (só na primeira vez)…\n');
    await run(cli, ['core', 'update-index'], say);
    const r = await run(cli, ['core', 'install', 'arduino:avr'], say);
    if (r.code !== 0) throw new Error('Não consegui instalar o pacote do Arduino UNO');
  }
  say('Conferindo as bibliotecas da tela…\n');
  await run(cli, ['lib', 'update-index']);
  const r = await run(cli, ['lib', 'install', ...LIBS], say);
  if (r.code !== 0) throw new Error('Não consegui instalar as bibliotecas: ' + LIBS.join(', '));
}

// Compila e grava. port: ex. "COM5". say(texto) recebe o andamento.
async function flash(port, say) {
  const cli = await ensureCli(say);
  await ensureCoreAndLibs(cli, say);
  const dir = path.join(os.tmpdir(), 'deckfriend_fw', 'DeckFriend_UNO');
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(path.join(dir, 'DeckFriend_UNO.ino'), fs.readFileSync(SKETCH, 'utf8'));  // lê de dentro do app empacotado
  say(`\nCompilando e gravando em ${port}…\n`);
  // caixa de entrada da serial maior (64 -> 256 bytes): imagens e GIFs vão em pedaços 4x maiores
  const flags = '-DSERIAL_RX_BUFFER_SIZE=256';
  const r = await run(cli, ['compile', '--fqbn', 'arduino:avr:uno',
    '--build-property', 'compiler.cpp.extra_flags=' + flags,
    '--build-property', 'compiler.c.extra_flags=' + flags,
    '--upload', '-p', port, dir], say);
  if (r.code !== 0) {
    if (/not in sync|not responding|stk500/i.test(r.out)) throw new Error('O UNO não respondeu. Confira o cabo e se a porta está certa.');
    if (/Access is denied|busy|Permission denied/i.test(r.out)) throw new Error('A porta está ocupada. Feche a Arduino IDE ou outro monitor serial.');
    throw new Error('A gravação falhou. Veja o registro acima.');
  }
  return true;
}

module.exports = { flash, bundledVersion };
