# DeckFriend

**A homemade Stream Deck built from an Arduino UNO and a 2.4" TFT touch shield**, plus a desktop app that does the heavy lifting.

The UNO has 2 KB of RAM and 32 KB of flash, so it can't store images or GIFs. The app renders everything and streams it over USB serial, compressed, sending only what changed between frames. The result is an UNO showing animated GIFs, a live music visualizer, what's currently playing, and your Discord notifications.

🇧🇷 [Leia em português](LEIA-ME.md)

![DeckFriend app](docs/app-main-en.png)

## Features

**Buttons**
- Name, color, one of 22 built-in icons, or **your own image or animated GIF** (as an icon or covering the whole button)
- Up to 8 pages and folders; drag buttons between pages
- Hold-to-repeat (great for volume) and toggle lights (great for mute/mic)

**Actions**
- Media and volume keys, keyboard shortcuts, type text, open programs/files/websites, run commands
- **ShareVision**: one tap sends your PC screen to the TV (or stops), via [ShareVision](https://github.com/CaioDamascenoLK/sharevision)
- **OBS Studio**: record, stream, switch scene, mute source, save replay. Buttons light up by themselves.
- **Macros**: several actions in a row, with waits
- Go to page / open folder, screen off/on, **touchpad mode**

**Live buttons** (update by themselves)
- Clock, CPU usage, RAM usage
- **Now playing** (anything playing on Windows: Spotify, YouTube…)
- **Music visualizer** (listens to the PC audio output)
- **RPG dice** (d4 to d100) with a rolling animation

**Smart stuff**
- **Pages that follow the focused program**: open OBS and the deck jumps to your OBS page, then goes back when you leave
- **Windows notifications on the deck**: Discord, WhatsApp, email… the top bar flashes with who sent it
- **Touchpad mode**: the screen becomes a mouse (tap = click, hold = right click, right strip = scroll)
- Software brightness, screen sleep, rotation (landscape/portrait), English and Portuguese

**No hassle**
- The app **flashes the firmware to the UNO by itself** (downloads arduino-cli, the board package and libraries on first run)
- The app **updates itself** from GitHub Releases

![Macro steps](docs/app-macro-steps-en.png) ![Settings](docs/app-settings-en.png)

## Hardware

- Arduino UNO (or a clone)
- 2.4" TFT touch shield for the UNO (8-bit parallel, MCUFRIEND-compatible). Developed on an **ST7789 (0x7789)**, which is BGR. The firmware swaps red and blue; set `TROCAR_VERMELHO_AZUL` to `0` if your colors come out wrong.
- Touch calibration lives at the top of `firmware/DeckFriend_UNO.ino` (`XP/XM/YP/YM` and `TS_LEFT/RT/TOP/BOT`). Use the MCUFRIEND `TouchScreen_Calibr_native` example to get yours.

## Install

Download the installer from **[Releases](https://github.com/CaioDamascenoLK/deckfriend/releases)**, plug in the UNO, then go to **Settings → UNO firmware → Flash firmware to the UNO**.

Windows may show "Windows protected your PC" (the app isn't code-signed): click **More info → Run anyway**.

### From source
```
npm install
npm start
```

## How it works

- **Serial at 500,000 baud**, line-based commands plus binary image transfers
- Images are **RLE-compressed RGB565** (`[count, color hi, color lo]`, where count 0 = skip N pixels). GIF frames only carry the pixels that changed, with a small color tolerance so dithered GIFs stay light.
- The UNO's serial buffer is only 64 bytes, so the firmware keeps its own 256-byte buffer, drains the serial port between drawing operations, and acknowledges every 100 bytes. The app keeps up to 3 chunks in flight.
- Long redraws (page change, rotation) wait for the current image to finish, so nothing overflows.
- Built-in icons are rendered by the app as images too, which keeps the firmware under the UNO's 32 KB.

Protocol details are in the comments of `firmware/DeckFriend_UNO.ino`.

## Roadmap

- **DeckFriend ESP**: ESP32 firmware with images and GIFs stored on the board, plus a choice of USB or Wi-Fi

---

Made by [Caio Damasceno de Carvalho](https://github.com/CaioDamascenoLK).
