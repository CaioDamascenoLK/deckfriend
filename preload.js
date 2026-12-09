'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const inv = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
const on = ch => cb => ipcRenderer.on(ch, (e, d) => cb(d));

contextBridge.exposeInMainWorld('deck', {
  getCfg: () => inv('cfg:get'),
  setCfg: c => inv('cfg:set', c),
  ports: () => inv('ports:list'),
  reconnect: () => inv('serial:reconnect'),
  serialStatus: () => inv('serial:status'),
  test: i => inv('action:test', i),
  litGet: () => inv('lit:get'),
  obsState: s => inv('obs:state', s),
  firmware: () => inv('firmware:get'),
  saveFirmware: () => inv('firmware:save'),
  pickFile: () => inv('pick:file'),
  loginGet: () => inv('login:get'),
  loginSet: v => inv('login:set', v),
  platform: () => inv('platform'),
  onStatus: on('status'),
  onLog: on('log'),
  onLit: on('lit'),
  onObsDo: on('obs:do'),
  onDeckPage: on('deckPage'),
  onRotation: on('rotation'),
  flashFirmware: () => inv('fw:flash'),
  onFwLog: on('fw:log'),
  updateGet: () => inv('update:get'),
  updateCheck: () => inv('update:check'),
  updateInstall: () => inv('update:install'),
  onUpdate: on('update'),
  foregroundApp: () => inv('apps:foreground'),
  openApps: () => inv('apps:open'),
  liveFrame: f => inv('live:frame', f),
  onLiveData: on('live:data'),
  onLiveRefresh: on('live:refresh'),
  onLiveRoll: on('live:roll'),
  onAnimStats: on('anim:stats'),
  vizStart: () => inv('viz:start'),
  onNotif: on('notif')
});
