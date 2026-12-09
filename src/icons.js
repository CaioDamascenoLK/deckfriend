'use strict';
// Ícones do DeckFriend (os mesmos desenhos do firmware, em SVG, pra pré-visualização)
window.DECK_ICONS = [
  [0, 'Nenhum', ''],
  [1, 'Play/Pause', '<path d="M3 5v22l14-11z"/><rect x="21" y="5" width="4" height="22"/><rect x="27" y="5" width="4" height="22"/>'],
  [2, 'Próxima', '<path d="M2 6v20l13-10z"/><path d="M15 6v20l13-10z"/><rect x="28" y="6" width="3" height="20"/>'],
  [3, 'Anterior', '<path d="M30 6v20L17 16z"/><path d="M17 6v20L4 16z"/><rect x="1" y="6" width="3" height="20"/>'],
  [4, 'Volume +', '<rect x="2" y="11" width="7" height="10"/><path d="M8 16l8-11v22z"/><rect x="19" y="15" width="11" height="3"/><rect x="23" y="11" width="3" height="11"/>'],
  [5, 'Volume -', '<rect x="2" y="11" width="7" height="10"/><path d="M8 16l8-11v22z"/><rect x="19" y="15" width="11" height="3"/>'],
  [6, 'Mudo', '<rect x="2" y="11" width="7" height="10"/><path d="M8 16l8-11v22z"/><path d="M19 10l11 12M30 10L19 22" stroke="currentColor" stroke-width="3" fill="none"/>'],
  [7, 'Microfone', '<rect x="11" y="2" width="10" height="18" rx="5"/><path d="M7 16a9 9 0 0 0 18 0" stroke="currentColor" stroke-width="2.4" fill="none"/><rect x="15" y="25" width="3" height="4"/><rect x="10" y="28" width="12" height="2"/>'],
  [8, 'Mic desligado', '<rect x="11" y="2" width="10" height="18" rx="5"/><path d="M7 16a9 9 0 0 0 18 0" stroke="currentColor" stroke-width="2.4" fill="none"/><rect x="15" y="25" width="3" height="4"/><rect x="10" y="28" width="12" height="2"/><path d="M4 3l25 26" stroke="currentColor" stroke-width="3"/>'],
  [9, 'Gravar', '<circle cx="16" cy="16" r="9"/><circle cx="16" cy="16" r="13.5" stroke="currentColor" stroke-width="2" fill="none"/>'],
  [10, 'Ao vivo', '<circle cx="16" cy="16" r="4"/><path d="M10 9a9 9 0 0 0 0 14M22 9a9 9 0 0 1 0 14M6 5a14 14 0 0 0 0 22M26 5a14 14 0 0 1 0 22" stroke="currentColor" stroke-width="2.2" fill="none"/>'],
  [11, 'Cena', '<rect x="2" y="5" width="28" height="22" stroke="currentColor" stroke-width="2.2" fill="none"/><rect x="6" y="10" width="9" height="12"/><rect x="18" y="10" width="8" height="5"/><rect x="18" y="17" width="8" height="5"/>'],
  [12, 'Site', '<circle cx="16" cy="16" r="12.5" stroke="currentColor" stroke-width="2.2" fill="none"/><rect x="11" y="4" width="10" height="24" rx="5" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M4 16h24" stroke="currentColor" stroke-width="1.8"/>'],
  [13, 'Pasta / programa', '<rect x="1" y="5" width="12" height="5"/><rect x="1" y="9" width="30" height="19" rx="2"/>'],
  [14, 'Jogo', '<rect x="0" y="7" width="32" height="18" rx="9"/><rect x="5" y="15" width="9" height="3" fill="var(--bg)"/><rect x="8" y="12" width="3" height="9" fill="var(--bg)"/><circle cx="22" cy="14" r="2" fill="var(--bg)"/><circle cx="26" cy="18" r="2" fill="var(--bg)"/>'],
  [15, 'Código', '<path d="M10 7L2 16l8 9M22 7l8 9-8 9M19 4l-6 24" stroke="currentColor" stroke-width="3" fill="none"/>'],
  [16, 'Fone', '<path d="M3 17a13 13 0 0 1 26 0" stroke="currentColor" stroke-width="2.4" fill="none"/><rect x="1" y="15" width="7" height="13" rx="2"/><rect x="24" y="15" width="7" height="13" rx="2"/>'],
  [17, 'Raio (macro)', '<path d="M19 2L6 18h11z"/><path d="M13 30l13-16H15z"/>'],
  [18, 'Desligar', '<path d="M10 7a11.5 11.5 0 1 0 12 0" stroke="currentColor" stroke-width="2.4" fill="none"/><rect x="15" y="2" width="3" height="14"/>'],
  [19, 'Chat', '<rect x="1" y="4" width="30" height="19" rx="5"/><path d="M9 22v7l7-7z"/>'],
  [20, 'Terminal', '<rect x="1" y="5" width="30" height="23" stroke="currentColor" stroke-width="2" fill="none"/><path d="M6 11l5 5-5 5" stroke="currentColor" stroke-width="2.4" fill="none"/><rect x="15" y="20" width="9" height="2"/>'],
  [21, 'Câmera / print', '<rect x="1" y="7" width="21" height="18" rx="3"/><path d="M23 16l8-8v16z"/>'],
  [22, 'Música', '<circle cx="10" cy="24" r="5"/><rect x="14" y="3" width="3" height="21"/><path d="M17 3l10 6-10 3z"/>'],
  [23, 'TV', '<rect x="2" y="5" width="28" height="18" rx="2" stroke="currentColor" stroke-width="2.6" fill="none"/><rect x="10" y="26" width="12" height="2.6"/><path d="M13 10v8l7-4z"/>']
];
window.deckIconSvg = (id, size = 30) => {
  const it = window.DECK_ICONS.find(x => x[0] === id);
  if (!it || !it[2]) return '';
  return `<svg viewBox="0 0 32 32" width="${size}" height="${size}" fill="currentColor">${it[2]}</svg>`;
};
