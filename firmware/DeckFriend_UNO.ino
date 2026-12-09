// =====================================================================
//  DeckFriend: firmware do Arduino UNO
//  Shield TFT 2.4" (ST7789, ID 0x7789, 240x320) com touch resistivo
//
//  Bibliotecas (Gerenciador de Bibliotecas):
//    - MCUFRIEND_kbv
//    - Adafruit GFX Library
//    - Adafruit TouchScreen
//
//  Os botões (nome, cor, ícone) são configurados pelo app DeckFriend no PC
//  e ficam salvos na EEPROM. Funciona mesmo com o app fechado (só não executa
//  as ações, claro).
// =====================================================================
#include <Adafruit_GFX.h>
#include <MCUFRIEND_kbv.h>
#include <TouchScreen.h>
#include <EEPROM.h>

// Versão do firmware. O app compara com a dele e oferece atualizar o deck sozinho.
#define FW_VERSION 12
#define BAUD 500000  // 500k. (A 1M, os ~0,7 ms da leitura do touch já bastavam pra transbordar a caixa de 63 bytes.)

// A caixa de entrada da serial do UNO tem só 64 bytes. Pra receber imagem em pedaços grandes,
// o firmware tem uma caixa própria (LBUF) e vai passando os bytes pra ela enquanto desenha.
// O PC nunca manda mais que CHUNK bytes sem receber "a", então nada transborda.
#define LBUF 256
#define CHUNK 100   // o UNO avisa "a" a cada 100 bytes
#define WINDOW 3    // e o PC pode ter 3 pedaços a caminho (300 bytes cabem: 63 da serial + 256 daqui)

MCUFRIEND_kbv tft;

// ---------- touch: valores da SUA calibração ----------
const int XP = 8, XM = A2, YP = A3, YM = 9;
const int TS_LEFT = 111, TS_RT = 923, TS_TOP = 76, TS_BOT = 906;
TouchScreen ts(XP, YP, XM, YM, 300);
#define MINPRESSURE 150
#define MAXPRESSURE 1000

// Orientação inicial (0 e 2 = em pé, 1 e 3 = deitado).
// Depois dá pra mudar pelo app do PC ou segurando o meio da barra de cima por 1,5 s.
#define ROTACAO_PADRAO 1

// ---------- cores ----------
// Essa tela é BGR: vermelho e azul vêm trocados. 1 = corrige. Se as cores ficarem erradas, mude pra 0.
#define TROCAR_VERMELHO_AZUL 1

// ---------- layout ----------
#define PER_PAGE 6
#define MAX_PAGES 8   // páginas normais + pastas
#define MAX_BTN (PER_PAGE * MAX_PAGES)
#define LABEL_LEN 12
#define BAR_H 30
#define GAP 6
#define ARROW_W 46

// ---------- EEPROM ----------
#define EE_PAGES 3
#define EE_BTN 4
#define EE_ROT 1000
#define EE_BRIGHT 1001
#define EE_SLEEP 1002
#define EE_NAV 1003
#define BTN_SIZE 16  // cor(2) + icone(1) + flags(1) + texto(12)
#define FLAG_REPEAT 1  // segurar repete
#define FLAG_FULL 2    // imagem ocupa o botão inteiro

// ---------- cores ----------
#define C_BG     0x0000
#define C_BAR    0x10A2
#define C_EMPTY  0x2124
#define C_MUTED  0x7BEF
#define C_ACCENT 0x1E16
#define C_ON     0x07E0
#define C_OFF    0x8000

// ---------- estado ----------
uint8_t rot = ROTACAO_PADRAO;
uint8_t page = 0;
uint8_t pages = 1;      // total (páginas + pastas)
uint8_t nav = 1;        // páginas normais (as setas só andam nelas); as pastas vêm depois
uint8_t parentPage = 0; // de onde a pasta foi aberta
uint8_t bright = 100;   // brilho por software (%)
uint8_t sleepMin = 0;   // minutos sem toque até apagar (0 = nunca)
bool sleeping = false;

// modo touchpad: a tela vira um touchpad pro mouse do PC (J,1 entra / J,0 sai)
bool padMode = false;
unsigned long padLastSend = 0;
#define PAD_STRIP 44   // faixa da direita: rolar

// faixa de notificação (V,texto): pisca e some sozinha
char notif[54] = "";
unsigned long notifUntil = 0;
unsigned long notifBlinkAt = 0;
uint8_t notifBlink = 0;
unsigned long lastActivity = 0;
uint8_t lit[MAX_BTN / 8];
char msg[24] = "";
unsigned long lastKeep = 0;
bool online = false;
bool touching = false;
unsigned long touchStart = 0;
bool holdDone = false;
int8_t downOn = -1;
bool downRepeat = false;
unsigned long nextRepeat = 0;
unsigned long lastTouch = 0;
char line[44];
uint8_t lineLen = 0;

// recebendo imagem do PC (RLE: [quantidade, cor alta, cor baixa])
uint16_t tftId = 0;  // controlador da tela (o app mostra qual é)
uint16_t binLeft = 0;
bool binFull = false;
uint8_t binW = 0, binH = 0;
int binX = 0, binY = 0;
uint16_t binPx = 0;
uint8_t trip[3];
uint8_t tripN = 0;
uint16_t chunkN = 0;
uint8_t lb[LBUF];
uint16_t lbStart = 0;
uint16_t lbCount = 0;
bool binShow = false;
unsigned long binLast = 0;
uint8_t binGi = 0;

// Redesenhos grandes (trocar página, girar, apagar/acender) travam o UNO por alguns ms.
// Se uma imagem estiver chegando nessa hora, a caixa da serial transborda. Então eles
// esperam a imagem terminar: rodam logo antes do "A" final (o PC não manda nada até receber esse A).
int8_t pendPage = -1;
int8_t pendRot = -1;
uint8_t pendSleep = 0;  // 1 = apagar, 2 = acender
#define ICON_IMG 255

struct Def { uint16_t c; uint8_t ic; char t[LABEL_LEN]; };
const Def DEFS[PER_PAGE] PROGMEM = {
  { 0x1E16, 1, "Play" },
  { 0x1E16, 2, "Proxima" },
  { 0xFC60, 4, "Vol +" },
  { 0xFC60, 5, "Vol -" },
  { 0xC8A4, 6, "Mudo" },
  { 0x5AFF, 7, "Mic" }
};

// =====================================================================
//  EEPROM
// =====================================================================
void eeInit() {
  if (EEPROM.read(0) == 'D' && EEPROM.read(1) == 'K' && EEPROM.read(2) == 2) {
    pages = constrain(EEPROM.read(EE_PAGES), 1, MAX_PAGES);
    nav = EEPROM.read(EE_NAV);
    if (nav < 1 || nav > pages) nav = pages;
    return;
  }
  // primeira vez: grava uma página de exemplo
  EEPROM.update(0, 'D');
  EEPROM.update(1, 'K');
  EEPROM.update(2, 2);
  EEPROM.update(EE_PAGES, 1);
  pages = 1;
  for (uint8_t i = 0; i < MAX_BTN; i++) {
    Def d;
    if (i < PER_PAGE) memcpy_P(&d, &DEFS[i], sizeof(Def));
    else { d.c = 0; d.ic = 0; d.t[0] = 0; }
    saveBtn(i, d.c, d.ic, (i == 2 || i == 3) ? FLAG_REPEAT : 0, d.t);
  }
}

void saveBtn(uint8_t i, uint16_t color, uint8_t icon, uint8_t flags, const char* label) {
  int a = EE_BTN + i * BTN_SIZE;
  EEPROM.update(a, color >> 8);
  EEPROM.update(a + 1, color & 0xFF);
  EEPROM.update(a + 2, icon);
  EEPROM.update(a + 3, flags);
  bool end = false;
  for (uint8_t k = 0; k < LABEL_LEN; k++) {
    char ch = end ? 0 : label[k];
    if (ch == 0) end = true;
    EEPROM.update(a + 4 + k, k == LABEL_LEN - 1 ? 0 : ch);
  }
}

void loadBtn(uint8_t i, uint16_t &color, uint8_t &icon, char* label) {
  int a = EE_BTN + i * BTN_SIZE;
  color = ((uint16_t)EEPROM.read(a) << 8) | EEPROM.read(a + 1);
  icon = EEPROM.read(a + 2);
  for (uint8_t k = 0; k < LABEL_LEN; k++) label[k] = EEPROM.read(a + 4 + k);
  label[LABEL_LEN - 1] = 0;
}

// converte a cor certa (RGB565) para a ordem da tela na hora de desenhar
uint16_t px(uint16_t c) {
  if (bright < 100) {  // escurece por software (a luz de fundo do shield não é controlável)
    uint16_t r = ((c >> 11) * bright) / 100, g = (((c >> 5) & 63) * bright) / 100, b = ((c & 31) * bright) / 100;
    c = (r << 11) | (g << 5) | b;
  }
#if TROCAR_VERMELHO_AZUL
  return (c >> 11) | (c & 0x07E0) | (uint16_t)(c << 11);
#else
  return c;
#endif
}

uint8_t btnFlags(uint8_t i) { return EEPROM.read(EE_BTN + i * BTN_SIZE + 3); }

bool isLit(uint8_t i) { return lit[i >> 3] & (1 << (i & 7)); }
void setLit(uint8_t i, bool v) { if (v) lit[i >> 3] |= (1 << (i & 7)); else lit[i >> 3] &= ~(1 << (i & 7)); }

// =====================================================================
//  Desenho
// =====================================================================
bool isLight(uint16_t c) {
  uint16_t r = ((c >> 11) & 31) * 2, g = (c >> 5) & 63, b = (c & 31) * 2;
  return (r * 299UL + g * 587UL + b * 114UL) / 1000 > 38;
}

// deitado: 3 colunas x 2 linhas | em pé: 2 colunas x 3 linhas
uint8_t cols() { return (rot & 1) ? 3 : 2; }
uint8_t rows() { return PER_PAGE / cols(); }

void cellRect(uint8_t s, int &x, int &y, int &w, int &h) {
  uint8_t c = cols(), r = rows();
  w = (tft.width() - GAP * (c + 1)) / c;
  h = (tft.height() - BAR_H - GAP * (r + 1)) / r;
  x = GAP + (s % c) * (w + GAP);
  y = BAR_H + GAP + (s / c) * (h + GAP);
}

void thickLine(int x0, int y0, int x1, int y1, uint16_t c) {
  tft.drawLine(x0, y0, x1, y1, c);
  tft.drawLine(x0 + 1, y0, x1 + 1, y1, c);
  tft.drawLine(x0, y0 + 1, x1, y1 + 1, c);
}

void speaker(int cx, int cy, uint16_t c) {
  tft.fillRect(cx - 14, cy - 5, 7, 10, c);
  tft.fillTriangle(cx - 8, cy, cx, cy - 11, cx, cy + 11, c);
}

void mic(int cx, int cy, uint16_t c) {
  tft.fillRoundRect(cx - 5, cy - 14, 10, 18, 5, c);
  tft.drawCircleHelper(cx, cy, 9, 4 | 8, c);
  tft.drawCircleHelper(cx, cy, 10, 4 | 8, c);
  tft.fillRect(cx - 1, cy + 10, 3, 4, c);
  tft.fillRect(cx - 6, cy + 13, 12, 2, c);
}

void drawIcon(uint8_t id, int cx, int cy, uint16_t c, uint16_t bg) {
  switch (id) {
    case 1:  // play/pause
      tft.fillTriangle(cx - 13, cy - 11, cx - 13, cy + 11, cx + 1, cy, c);
      tft.fillRect(cx + 5, cy - 11, 4, 22, c);
      tft.fillRect(cx + 11, cy - 11, 4, 22, c);
      break;
    case 2:  // próxima
      tft.fillTriangle(cx - 14, cy - 10, cx - 14, cy + 10, cx - 1, cy, c);
      tft.fillTriangle(cx - 1, cy - 10, cx - 1, cy + 10, cx + 12, cy, c);
      tft.fillRect(cx + 12, cy - 10, 3, 21, c);
      break;
    case 3:  // anterior
      tft.fillTriangle(cx + 14, cy - 10, cx + 14, cy + 10, cx + 1, cy, c);
      tft.fillTriangle(cx + 1, cy - 10, cx + 1, cy + 10, cx - 12, cy, c);
      tft.fillRect(cx - 15, cy - 10, 3, 21, c);
      break;
    case 4:  // volume +
      speaker(cx - 2, cy, c);
      tft.fillRect(cx + 4, cy - 1, 11, 3, c);
      tft.fillRect(cx + 8, cy - 5, 3, 11, c);
      break;
    case 5:  // volume -
      speaker(cx - 2, cy, c);
      tft.fillRect(cx + 4, cy - 1, 11, 3, c);
      break;
    case 6:  // mudo
      speaker(cx - 2, cy, c);
      thickLine(cx + 4, cy - 6, cx + 14, cy + 6, c);
      thickLine(cx + 4, cy + 6, cx + 14, cy - 6, c);
      break;
    case 7:  // microfone
      mic(cx, cy, c);
      break;
    case 8:  // microfone desligado
      mic(cx, cy, c);
      thickLine(cx - 13, cy - 13, cx + 12, cy + 13, bg);
      thickLine(cx - 12, cy - 14, cx + 13, cy + 12, c);
      break;
    case 9:  // gravar
      tft.fillCircle(cx, cy, 9, c);
      tft.drawCircle(cx, cy, 13, c);
      tft.drawCircle(cx, cy, 14, c);
      break;
    case 10:  // ao vivo
      tft.fillCircle(cx, cy, 4, c);
      tft.drawCircleHelper(cx, cy, 9, 1 | 8, c);
      tft.drawCircleHelper(cx, cy, 9, 2 | 4, c);
      tft.drawCircleHelper(cx, cy, 14, 1 | 8, c);
      tft.drawCircleHelper(cx, cy, 14, 2 | 4, c);
      tft.fillRect(cx - 3, cy - 15, 7, 30, bg);
      tft.fillCircle(cx, cy, 4, c);
      break;
    case 11:  // cena
      tft.drawRect(cx - 15, cy - 11, 30, 22, c);
      tft.drawRect(cx - 14, cy - 10, 28, 20, c);
      tft.fillRect(cx - 10, cy - 6, 9, 12, c);
      tft.fillRect(cx + 2, cy - 6, 8, 5, c);
      tft.fillRect(cx + 2, cy + 1, 8, 5, c);
      break;
    case 12:  // site
      tft.drawCircle(cx, cy, 13, c);
      tft.drawCircle(cx, cy, 12, c);
      tft.drawRoundRect(cx - 5, cy - 12, 11, 25, 5, c);
      tft.drawFastHLine(cx - 12, cy, 25, c);
      break;
    case 13:  // pasta / programa
      tft.fillRect(cx - 15, cy - 11, 12, 5, c);
      tft.fillRoundRect(cx - 15, cy - 7, 30, 19, 2, c);
      break;
    case 14:  // controle (jogo)
      tft.fillRoundRect(cx - 16, cy - 9, 32, 18, 9, c);
      tft.fillRect(cx - 11, cy - 1, 9, 3, bg);
      tft.fillRect(cx - 8, cy - 4, 3, 9, bg);
      tft.fillCircle(cx + 6, cy - 2, 2, bg);
      tft.fillCircle(cx + 10, cy + 2, 2, bg);
      break;
    case 15:  // código
      thickLine(cx - 6, cy - 9, cx - 14, cy, c);
      thickLine(cx - 14, cy, cx - 6, cy + 9, c);
      thickLine(cx + 6, cy - 9, cx + 13, cy, c);
      thickLine(cx + 13, cy, cx + 6, cy + 9, c);
      thickLine(cx + 3, cy - 12, cx - 3, cy + 12, c);
      break;
    case 16:  // fone
      tft.drawCircleHelper(cx, cy + 1, 13, 1 | 2, c);
      tft.drawCircleHelper(cx, cy + 1, 12, 1 | 2, c);
      tft.fillRoundRect(cx - 15, cy - 1, 7, 13, 2, c);
      tft.fillRoundRect(cx + 8, cy - 1, 7, 13, 2, c);
      break;
    case 17:  // raio (macro)
      tft.fillTriangle(cx + 3, cy - 14, cx - 10, cy + 2, cx + 1, cy + 2, c);
      tft.fillTriangle(cx - 3, cy + 14, cx + 10, cy - 2, cx - 1, cy - 2, c);
      break;
    case 18:  // desligar
      tft.drawCircle(cx, cy + 1, 12, c);
      tft.drawCircle(cx, cy + 1, 11, c);
      tft.fillRect(cx - 5, cy - 13, 11, 9, bg);
      tft.fillRect(cx - 1, cy - 14, 3, 14, c);
      break;
    case 19:  // chat
      tft.fillRoundRect(cx - 15, cy - 12, 30, 19, 5, c);
      tft.fillTriangle(cx - 7, cy + 6, cx - 7, cy + 13, cx, cy + 6, c);
      break;
    case 20:  // terminal
      tft.drawRect(cx - 15, cy - 11, 30, 23, c);
      thickLine(cx - 10, cy - 5, cx - 5, cy, c);
      thickLine(cx - 5, cy, cx - 10, cy + 5, c);
      tft.fillRect(cx - 1, cy + 4, 9, 2, c);
      break;
    case 21:  // câmera / print
      tft.fillRoundRect(cx - 15, cy - 9, 21, 18, 3, c);
      tft.fillTriangle(cx + 7, cy, cx + 15, cy - 8, cx + 15, cy + 8, c);
      break;
    case 22:  // música
      tft.fillCircle(cx - 6, cy + 8, 5, c);
      tft.fillRect(cx - 2, cy - 13, 3, 21, c);
      tft.fillTriangle(cx + 1, cy - 13, cx + 11, cy - 7, cx + 1, cy - 4, c);
      break;
  }
}

void iconCenter(uint8_t s, bool hasLabel, int &cx, int &cy) {
  int x, y, w, h;
  cellRect(s, x, y, w, h);
  cx = x + w / 2;
  cy = hasLabel ? y + h / 2 - 10 : y + h / 2;
}

// borda branca + bolinha verde quando o botão está "aceso" (não apaga a imagem)
void drawLit(uint8_t s) {
  if (sleeping) return;
  int x, y, w, h;
  cellRect(s, x, y, w, h);
  uint8_t gi = page * PER_PAGE + s;
  uint16_t color;
  uint8_t icon;
  char label[LABEL_LEN];
  loadBtn(gi, color, icon, label);
  if (!label[0] && !icon) return;
  bool on = isLit(gi);
  tft.drawRoundRect(x - 2, y - 2, w + 4, h + 4, 12, on ? px(0xFFFF) : C_BG);
  pullSerial();
  tft.drawRoundRect(x - 1, y - 1, w + 2, h + 2, 11, on ? px(0xFFFF) : C_BG);
  pullSerial();
  if (!(btnFlags(gi) & FLAG_FULL)) tft.fillCircle(x + w - 11, y + 11, 5, on ? px(C_ON) : px(color));
}

// contorno por dentro enquanto o dedo está em cima (também não apaga a imagem)
void drawPress(uint8_t s, bool on) {
  int x, y, w, h;
  cellRect(s, x, y, w, h);
  uint16_t color;
  uint8_t icon;
  char label[LABEL_LEN];
  uint8_t gi = page * PER_PAGE + s;
  loadBtn(gi, color, icon, label);
  if (btnFlags(gi) & FLAG_FULL) {  // imagem no botão todo: não dá pra desenhar por dentro
    uint16_t r = on ? px(C_ACCENT) : (isLit(gi) ? px(0xFFFF) : C_BG);
    tft.drawRoundRect(x - 2, y - 2, w + 4, h + 4, 12, r);
    pullSerial();
    tft.drawRoundRect(x - 1, y - 1, w + 2, h + 2, 11, r);
    pullSerial();
    return;
  }
  uint16_t c = on ? (isLight(color) ? 0x0000 : px(0xFFFF)) : px(color);
  tft.drawRoundRect(x + 2, y + 2, w - 4, h - 4, 8, c);
  pullSerial();
  tft.drawRoundRect(x + 3, y + 3, w - 6, h - 6, 7, c);
  pullSerial();
  tft.drawRoundRect(x + 4, y + 4, w - 8, h - 8, 6, c);
  pullSerial();
}

void drawButton(uint8_t s) {
  if (sleeping) return;
  int x, y, w, h;
  cellRect(s, x, y, w, h);
  uint8_t gi = page * PER_PAGE + s;
  uint16_t color;
  uint8_t icon;
  char label[LABEL_LEN];
  loadBtn(gi, color, icon, label);
  tft.fillRect(x - 2, y - 2, w + 4, h + 4, C_BG);
  if (!label[0] && !icon) {
    tft.drawRoundRect(x, y, w, h, 10, px(C_EMPTY));
    return;
  }
  uint16_t bg = color;
  uint16_t fg = isLight(bg) ? 0x0000 : 0xFFFF;
  tft.fillRoundRect(x, y, w, h, 10, px(bg));
  if (isLit(gi)) drawLit(s);
  int cx, cy;
  iconCenter(s, label[0], cx, cy);
  if (icon && icon != ICON_IMG) drawIcon(icon, cx, cy, px(fg), px(bg));
  if (label[0]) {
    uint8_t len = strlen(label);
    uint8_t size = len <= 7 ? 2 : 1;
    tft.setTextSize(size);
    tft.setTextColor(px(fg));
    int tw = len * 6 * size;
    int ty = icon ? y + h - (size == 2 ? 24 : 18) : y + h / 2 - 4 * size;
    tft.setCursor(cx - tw / 2, ty);
    tft.print(label);
  }
}

bool inFolder() { return page >= nav; }
bool showLeft() { return inFolder() || nav > 1; }
bool showRight() { return !inFolder() && nav > 1; }

void drawBanner(bool hi) {
  int W = tft.width();
  tft.fillRect(0, 0, W, BAR_H, hi ? px(C_ACCENT) : px(C_BAR));
  tft.setTextSize(1);
  tft.setTextColor(hi ? 0x0000 : px(0xFFFF));
  int tw = strlen(notif) * 6;
  tft.setCursor(tw < W - 8 ? (W - tw) / 2 : 4, BAR_H / 2 - 3);
  tft.print(notif);
}

void drawPadScreen() {
  int W = tft.width(), H = tft.height();
  tft.fillScreen(C_BG);
  tft.fillRect(0, 0, W, BAR_H, px(C_BAR));
  tft.setTextSize(1);
  tft.setTextColor(px(0xFFFF));
  tft.fillTriangle(16, BAR_H / 2, 26, BAR_H / 2 - 7, 26, BAR_H / 2 + 7, px(0xFFFF));
  tft.setCursor(32, BAR_H / 2 - 3);
  tft.print(F("sair"));
  tft.setCursor(W / 2 - 24, BAR_H / 2 - 3);
  tft.print(F("Touchpad"));
  tft.drawRoundRect(4, BAR_H + 4, W - PAD_STRIP - 12, H - BAR_H - 8, 10, px(C_MUTED));
  tft.drawRoundRect(W - PAD_STRIP, BAR_H + 4, PAD_STRIP - 4, H - BAR_H - 8, 10, px(C_MUTED));
  int sx = W - PAD_STRIP / 2 - 2, my = (BAR_H + H) / 2;
  tft.fillTriangle(sx, my - 30, sx - 7, my - 20, sx + 7, my - 20, px(C_MUTED));
  tft.fillTriangle(sx, my + 30, sx - 7, my + 20, sx + 7, my + 20, px(C_MUTED));
  tft.setTextColor(px(C_MUTED));
  tft.setCursor(14, H - 18);
  tft.print(F("toque = clique  |  segurar = direito"));
}

void drawBar() {
  if (sleeping) return;
  if (padMode) return;
  if (notif[0]) { drawBanner(false); return; }
  int W = tft.width();
  tft.fillRect(0, 0, W, BAR_H, px(C_BAR));
  tft.setTextSize(1);
  if (showLeft()) tft.fillTriangle(16, BAR_H / 2, 26, BAR_H / 2 - 7, 26, BAR_H / 2 + 7, (inFolder() || page > 0) ? px(0xFFFF) : px(C_EMPTY));
  if (showRight()) tft.fillTriangle(W - 16, BAR_H / 2, W - 26, BAR_H / 2 - 7, W - 26, BAR_H / 2 + 7, page < nav - 1 ? px(0xFFFF) : px(C_EMPTY));
  if (inFolder()) {  // pasta: "voltar" no lugar das bolinhas
    tft.setTextColor(px(C_MUTED));
    tft.setCursor(32, BAR_H / 2 - 3);
    tft.print(F("voltar"));
  } else if (nav > 1) {
    int dx = W / 2 - (nav - 1) * 6;
    for (uint8_t p = 0; p < nav; p++) {
      if (p == page) tft.fillCircle(dx + p * 12, BAR_H - 6, 3, px(C_ACCENT));
      else tft.drawCircle(dx + p * 12, BAR_H - 6, 2, px(C_MUTED));
    }
  }
  tft.setTextColor(px(0xFFFF));
  const char* t = msg[0] ? msg : "DeckFriend";
  int tw = strlen(t) * 6;
  tft.setCursor(W / 2 - tw / 2, (nav > 1 && !inFolder()) ? 6 : 11);
  tft.print(t);
  tft.fillCircle(W - (showRight() ? ARROW_W + 4 : 14), BAR_H / 2, 4, online ? px(C_ON) : px(C_OFF));
}

void drawPage() {
  if (sleeping || padMode) return;
  tft.fillRect(0, BAR_H, tft.width(), tft.height() - BAR_H, C_BG);
  drawBar();
  for (uint8_t s = 0; s < PER_PAGE; s++) drawButton(s);
  // avisa o PC: "mande as imagens desta página"
  Serial.print(F("W,"));
  Serial.println(page);
}

// ---------- imagem vinda do PC ----------
void startImage(uint8_t gi, uint8_t w, uint8_t h, uint16_t len, uint8_t mode) {
  binLeft = len;
  binFull = mode == 1;
  binLast = millis();
  binW = w;
  binH = h;
  binPx = 0;
  tripN = 0;
  chunkN = 0;
  binGi = gi;
  binShow = !sleeping && !padMode && (gi < MAX_BTN) && (gi / PER_PAGE == page) && w && h;
  if (binShow) {
    uint16_t c;
    uint8_t ic;
    char l[LABEL_LEN];
    loadBtn(gi, c, ic, l);
    if (binFull) {
      int cw, ch;
      cellRect(gi % PER_PAGE, binX, binY, cw, ch);
    } else {
      int cx, cy;
      iconCenter(gi % PER_PAGE, l[0], cx, cy);
      binX = cx - w / 2;
      binY = cy - h / 2;
    }
  }
}

void imageRun() {
  uint16_t v = ((uint16_t)trip[1] << 8) | trip[2];
  if (trip[0] == 0) { binPx += v; return; }  // pulo: pixels iguais ao quadro anterior (GIF)
  uint8_t count = trip[0];
  uint16_t color = v;
  while (count && binW) {
    uint8_t col = binPx % binW;
    uint8_t row = binPx / binW;
    uint8_t n = min((uint8_t)(binW - col), count);
    pullSerial();  // esvazia a caixa da serial antes de desenhar (não deixa transbordar)
    if (binShow && row < binH && binGi / PER_PAGE == page && !sleeping) tft.drawFastHLine(binX + col, binY + row, n, px(color));
    binPx += n;
    count -= n;
  }
}

// =====================================================================
//  Touch
// =====================================================================
bool readTouch(int &x, int &y) {
  pullSerial();  // a leitura do touch trava ~0,7 ms: esvazia a caixa antes e depois
  TSPoint p = ts.getPoint();
  pullSerial();
  pinMode(YP, OUTPUT);
  pinMode(XM, OUTPUT);
  if (p.z < MINPRESSURE || p.z > MAXPRESSURE) return false;
  switch (rot) {
    case 1:
      x = map(p.y, TS_TOP, TS_BOT, 0, tft.width());
      y = map(p.x, TS_RT, TS_LEFT, 0, tft.height());
      break;
    case 2:
      x = map(p.x, TS_RT, TS_LEFT, 0, tft.width());
      y = map(p.y, TS_BOT, TS_TOP, 0, tft.height());
      break;
    case 3:
      x = map(p.y, TS_BOT, TS_TOP, 0, tft.width());
      y = map(p.x, TS_LEFT, TS_RT, 0, tft.height());
      break;
    default:
      x = map(p.x, TS_LEFT, TS_RT, 0, tft.width());
      y = map(p.y, TS_TOP, TS_BOT, 0, tft.height());
  }
  x = constrain(x, 0, tft.width() - 1);
  y = constrain(y, 0, tft.height() - 1);
  return true;
}

// -1 nada, 0..5 botão, 100 voltar página, 101 avançar página, 102 meio da barra
int8_t hitTest(int x, int y) {
  if (y < BAR_H + 4) {
    if (showLeft() && x < ARROW_W) return 100;
    if (showRight() && x > tft.width() - ARROW_W) return 101;
    return 102;
  }
  for (uint8_t s = 0; s < PER_PAGE; s++) {
    int bx, by, bw, bh;
    cellRect(s, bx, by, bw, bh);
    if (x >= bx - GAP / 2 && x < bx + bw + GAP / 2 && y >= by - GAP / 2 && y < by + bh + GAP / 2) return s;
  }
  return -1;
}

bool slotUsed(uint8_t s) {
  uint16_t c;
  uint8_t ic;
  char l[LABEL_LEN];
  loadBtn(page * PER_PAGE + s, c, ic, l);
  return l[0] || ic;
}

void goPage(uint8_t p) {
  if (p >= pages || p == page) return;
  if (binLeft) { pendPage = p; return; }
  if (p >= nav && page < nav) parentPage = page;  // entrou numa pasta: lembra de onde veio
  page = p;
  drawPage();
  Serial.print(F("G,"));
  Serial.println(page);
}

void setRot(uint8_t r) {
  if (binLeft) { pendRot = r & 3; return; }
  rot = r & 3;
  EEPROM.update(EE_ROT, rot);
  tft.setRotation(rot);
  tft.fillScreen(C_BG);
  drawPage();
  Serial.print(F("O,"));
  Serial.println(rot);
}

void goSleep() {
  if (sleeping) return;
  if (binLeft) { pendSleep = 1; return; }
  sleeping = true;
  tft.fillScreen(C_BG);
  Serial.println(F("Z,1"));  // avisa o PC (para os GIFs)
}

void wake() {
  if (!sleeping) return;
  if (binLeft) { pendSleep = 2; return; }
  sleeping = false;
  lastActivity = millis();
  drawPage();  // pede as imagens de novo (W)
}

void runDeferred() {
  if (pendRot >= 0) { uint8_t r = pendRot; pendRot = -1; setRot(r); }
  if (pendSleep == 1) { pendSleep = 0; goSleep(); }
  else if (pendSleep == 2) { pendSleep = 0; wake(); }
  if (pendPage >= 0) { uint8_t p = pendPage; pendPage = -1; goPage(p); }
}

void sendPress(uint8_t s) {
  Serial.print(F("P,"));
  Serial.println(page * PER_PAGE + s);
}

// touchpad: manda T,x,y (até 50 vezes por segundo) enquanto o dedo está na tela e U ao soltar
bool padExit = false;
void handlePad(bool t, int x, int y, unsigned long now) {
  if (t) {
    lastTouch = now;
    if (!touching) {
      touching = true;
      padExit = (y < BAR_H + 4 && x < 80);
      lastActivity = now;
    }
    if (!padExit && now - padLastSend >= 20) {
      padLastSend = now;
      Serial.print(F("T,"));
      Serial.print(x);
      Serial.print(',');
      Serial.println(y);
    }
  } else if (touching && now - lastTouch > 70) {
    touching = false;
    if (padExit) {
      padExit = false;
      padMode = false;
      Serial.println(F("J,0"));
      tft.fillScreen(C_BG);
      drawPage();
    } else Serial.println('U');
  }
}

void handleTouch() {
  int x, y;
  bool t = readTouch(x, y);
  unsigned long now = millis();
  if (padMode) { handlePad(t, x, y, now); return; }
  if (t) {
    lastTouch = now;
    // segurando um botão de repetir: manda de novo a cada 120 ms
    if (touching && downRepeat && downOn >= 0 && downOn < PER_PAGE && now >= nextRepeat) {
      sendPress(downOn);
      nextRepeat = now + 120;
    }
    if (touching && downOn == 102 && !holdDone && now - touchStart > 1500) {
      holdDone = true;  // segurou o meio da barra: gira 180 graus
      setRot(rot ^ 2);
    }
    if (!touching && sleeping) {  // primeiro toque só acorda a tela
      touching = true;
      downOn = -1;
      downRepeat = false;
      holdDone = true;
      wake();
      return;
    }
    if (!touching) {
      lastActivity = now;
      touching = true;
      touchStart = now;
      holdDone = false;
      downOn = hitTest(x, y);
      downRepeat = false;
      if (downOn >= 0 && downOn < PER_PAGE) {
        if (slotUsed(downOn)) {
          drawPress(downOn, true);
          if (btnFlags(page * PER_PAGE + downOn) & FLAG_REPEAT) {
            downRepeat = true;
            sendPress(downOn);       // dispara na hora
            nextRepeat = now + 450;  // e começa a repetir depois de meio segundo
          }
        } else downOn = -1;
      }
    }
  } else if (touching && now - lastTouch > 70) {
    touching = false;
    int8_t s = downOn;
    downOn = -1;
    if (s >= 0 && s < PER_PAGE) {
      drawPress(s, false);
      if (!downRepeat) sendPress(s);  // botão normal dispara ao soltar
    } else if (s == 100) {
      if (inFolder()) goPage(parentPage);
      else if (page > 0) goPage(page - 1);
    } else if (s == 101 && page < nav - 1) goPage(page + 1);
    else if (s == 102 && notif[0] && !holdDone) { notif[0] = 0; drawBar(); }  // tocou na notificação: some
  }
}

// =====================================================================
//  Serial (protocolo com o app do PC)
//  PC -> UNO:  H | K | N,normais,total | L,brilho | Z,minutos | Q (apagar/acender) | J,0/1 touchpad | V,notificacao | B,i,cor565hex,icone,flags,texto | D | S,i,0/1 | M,texto | G,pag | O,rot
//              X,i,w,h,bytes,modo + imagem RLE em binário (ícone 255 = imagem do PC)
//              RLE: [qtd,cor alta,cor baixa]; qtd 0 = pular (cor alta/baixa = quantos pixels)
//  UNO -> PC:  R (ligou) | DECK,1,6,8,versao,pedaco,janela,ram_livre,id_tela | T,x,y / U (touchpad) | J,0 (saiu) | Z,1 (apagou) | A (ok) | a (manda mais um pedaço) | P,i (apertou)
//              G,pag (mudou página) | O,rot (girou) | W,pag (quer as imagens da página)
// =====================================================================
// RAM livre (pra diagnóstico: o app mostra no registro)
int freeRam() {
#ifdef __AVR__
  extern int __heap_start, *__brkval;
  int v;
  return (int)&v - (__brkval == 0 ? (int)&__heap_start : (int)__brkval);
#else
  return -1;
#endif
}

void handleLine(char* s) {
  char cmd = s[0];
  char* a = (s[1] == ',') ? s + 2 : s + 1;
  lastKeep = millis();
  if (!online) { online = true; drawBar(); }
  switch (cmd) {
    case 'H':
      Serial.print(F("DECK,1,"));
      Serial.print(PER_PAGE);
      Serial.print(',');
      Serial.print(MAX_PAGES);
      Serial.print(',');
      Serial.print(FW_VERSION);
      Serial.print(',');
      Serial.print(CHUNK);
      Serial.print(',');
      Serial.print(WINDOW);
      Serial.print(',');
      Serial.print(freeRam());
      Serial.print(',');
      Serial.println(tftId, HEX);
      return;
    case 'K':  // "estou vivo" do PC: responde como qualquer linha (até o firmware 10 não respondia!)
      break;
    case 'N': {  // N,paginas_normais,total
      char* tok = strtok(a, ",");
      uint8_t nv = tok ? constrain(atoi(tok), 1, MAX_PAGES) : 1;
      tok = strtok(NULL, ",");
      uint8_t tot = tok ? constrain(atoi(tok), nv, MAX_PAGES) : nv;
      nav = nv;
      pages = tot;
      EEPROM.update(EE_PAGES, tot);
      EEPROM.update(EE_NAV, nv);
      if (page >= pages) page = 0;
      break;
    }
    case 'L': {  // brilho %
      uint8_t b = constrain(atoi(a), 10, 100);
      if (b != bright) {
        bright = b;
        EEPROM.update(EE_BRIGHT, b);
        tft.fillScreen(C_BG);
        drawPage();
      }
      break;
    }
    case 'Z':  // minutos até apagar (0 = nunca)
      sleepMin = atoi(a);
      EEPROM.update(EE_SLEEP, sleepMin);
      lastActivity = millis();
      break;
    case 'J':  // touchpad: J,1 entra, J,0 sai
      if (atoi(a)) {
        if (!padMode) { padMode = true; if (sleeping) { sleeping = false; } drawPadScreen(); }
      } else if (padMode) {
        padMode = false;
        tft.fillScreen(C_BG);
        drawPage();
      }
      break;
    case 'V':  // notificação
      strncpy(notif, a, sizeof(notif) - 1);
      notif[sizeof(notif) - 1] = 0;
      if (sleeping) wake();
      notifUntil = millis() + 7000;
      notifBlink = 6;
      notifBlinkAt = millis();
      if (!padMode) drawBanner(true);
      break;
    case 'Q':  // apagar / acender agora
      if (sleeping) wake();
      else goSleep();
      break;
    case 'B': {
      char* tok = strtok(a, ",");
      if (!tok) break;
      uint8_t i = atoi(tok);
      tok = strtok(NULL, ",");
      uint16_t color = tok ? (uint16_t)strtoul(tok, NULL, 16) : 0;
      tok = strtok(NULL, ",");
      uint8_t icon = tok ? atoi(tok) : 0;
      tok = strtok(NULL, ",");
      uint8_t flags = tok ? atoi(tok) : 0;
      char* label = strtok(NULL, "");
      if (i < MAX_BTN) saveBtn(i, color, icon, flags, label ? label : "");
      break;
    }
    case 'D':
      drawPage();
      break;
    case 'S': {
      char* tok = strtok(a, ",");
      if (!tok) break;
      uint8_t i = atoi(tok);
      tok = strtok(NULL, ",");
      bool v = tok && atoi(tok);
      if (i < MAX_BTN && isLit(i) != v) {
        setLit(i, v);
        if (i / PER_PAGE == page) drawLit(i % PER_PAGE);
      }
      break;
    }
    case 'M':
      strncpy(msg, a, sizeof(msg) - 1);
      msg[sizeof(msg) - 1] = 0;
      drawBar();
      break;
    case 'G':
      goPage(atoi(a));
      break;
    case 'X': {  // X,i,largura,altura,bytes  -> depois vem a imagem em binário
      char* tok = strtok(a, ",");
      uint8_t i = tok ? atoi(tok) : 255;
      tok = strtok(NULL, ",");
      uint8_t w = tok ? atoi(tok) : 0;
      tok = strtok(NULL, ",");
      uint8_t h = tok ? atoi(tok) : 0;
      tok = strtok(NULL, ",");
      uint16_t len = tok ? (uint16_t)strtoul(tok, NULL, 10) : 0;
      tok = strtok(NULL, ",");
      uint8_t mode = tok ? atoi(tok) : 0;
      // tamanho absurdo = byte perdido no caminho: consome os bytes mas não desenha nada
      if (w > 120 || h > 120 || (uint32_t)w * h > 12000UL) { w = 0; h = 0; }
      startImage(i, w, h, len, mode);
      break;
    }
    case 'O': {
      uint8_t r = atoi(a) & 3;
      if (r != rot) setRot(r);
      break;
    }
  }
  Serial.println('A');
}

// tira tudo que chegou na serial e guarda na caixa própria (rápido, não desenha nada)
void pullSerial() {
  while (lbCount < LBUF && Serial.available()) {
    uint16_t pos = lbStart + lbCount;
    if (pos >= LBUF) pos -= LBUF;
    lb[pos] = Serial.read();
    lbCount++;
  }
}

int nextByte() {
  pullSerial();
  if (!lbCount) return -1;
  uint8_t b = lb[lbStart];
  if (++lbStart >= LBUF) lbStart = 0;
  lbCount--;
  return b;
}

void handleSerial() {
  for (;;) {
    int c = nextByte();
    if (c < 0) return;
    if (binLeft) {
      binLast = millis();
      trip[tripN++] = c;
      if (tripN == 3) { imageRun(); tripN = 0; }
      binLeft--;
      chunkN++;
      if (!binLeft) { runDeferred(); Serial.println('A'); }  // terminou a imagem (redesenhos pendentes antes do A)
      else if (chunkN == CHUNK) { chunkN = 0; Serial.println('a'); }  // pode mandar mais
      continue;
    }
    if (c == '\r') continue;
    if (c == '\n') {
      line[lineLen] = 0;
      if (lineLen) handleLine(line);
      lineLen = 0;
    } else if (lineLen < sizeof(line) - 1) {
      line[lineLen++] = c;
    }
  }
}

// =====================================================================
void setup() {
  Serial.begin(BAUD);
  uint16_t id = tft.readID();
  tftId = id;
  if (id == 0xD3D3) id = 0x9486;
  tft.begin(id);
  uint8_t r = EEPROM.read(EE_ROT);
  rot = (r <= 3) ? r : ROTACAO_PADRAO;
  tft.setRotation(rot);
  tft.fillScreen(C_BG);
  uint8_t b = EEPROM.read(EE_BRIGHT);
  bright = (b >= 10 && b <= 100) ? b : 100;
  uint8_t z = EEPROM.read(EE_SLEEP);
  sleepMin = (z <= 120) ? z : 0;
  lastActivity = millis();
  eeInit();
  drawPage();
  Serial.println('R');
}

void loop() {
  handleSerial();
  if (binLeft && millis() - binLast > 1500) {  // imagem travou no meio: desiste e limpa tudo
    binLeft = 0;
    tripN = 0;
    lbCount = 0;
    lineLen = 0;
    runDeferred();
  }
  handleTouch();
  if (notif[0] && !binLeft && !padMode && !sleeping) {
    unsigned long now = millis();
    if (notifBlink && now - notifBlinkAt >= 180) {  // pisca algumas vezes quando chega
      notifBlinkAt = now;
      notifBlink--;
      drawBanner(notifBlink & 1);
    }
    if (now > notifUntil) { notif[0] = 0; drawBar(); }
  }
  if (!sleeping && !padMode && sleepMin && millis() - lastActivity > sleepMin * 60000UL) goSleep();
  if (online && !binLeft && !padMode && millis() - lastKeep > 5000) {
    online = false;
    msg[0] = 0;
    drawBar();
  }
}
