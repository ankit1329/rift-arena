// Inline SVG weapon / death-cause silhouettes for the kill feed and weapon slots (viewBox 64x20, fill = currentColor).
const P = {
  rifle: '<polygon points="2,7 14,6 14,12 5,14"/><rect x="14" y="6" width="28" height="6" rx="1"/><rect x="42" y="7.5" width="14" height="3"/><rect x="56" y="7" width="4" height="4"/><polygon points="25,12 31,12 29,19 23,18"/><polygon points="16,12 20,12 18,17 14,17"/><rect x="24" y="3" width="8" height="3" rx="1"/>',
  pistol: '<rect x="18" y="5" width="28" height="6" rx="1"/><rect x="46" y="6.5" width="4" height="3"/><polygon points="20,11 29,11 27,19 18,19"/><path d="M29 11 q3 0 3 4 h-3z"/>',
  smg: '<polygon points="4,7 18,7 18,8.5 7,8.5 7,10.5 18,10.5 18,12 4,12"/><rect x="18" y="5.5" width="22" height="7" rx="1"/><rect x="40" y="7" width="16" height="4" rx="1"/><rect x="27" y="12" width="4" height="8"/><polygon points="20,12 24,12 22,17 18,17"/><rect x="24" y="2.5" width="7" height="3" rx="1"/>',
  shotgun: '<polygon points="0,8 12,6 12,12 2,15"/><rect x="12" y="5.5" width="30" height="6" rx="1"/><rect x="42" y="5.5" width="20" height="2.2"/><rect x="42" y="8.6" width="20" height="2.2"/><rect x="34" y="11.5" width="12" height="3.5" rx="1"/><polygon points="16,11.5 20,11.5 18,16 14,16"/>',
  sniper: '<polygon points="0,8 12,7.5 12,12 2,15"/><rect x="12" y="7.5" width="28" height="4.5" rx="1"/><rect x="40" y="8.6" width="20" height="2.3"/><rect x="60" y="8" width="4" height="3.5"/><rect x="18" y="2.5" width="16" height="4" rx="2"/><rect x="24" y="6" width="3" height="2"/><polygon points="42,12 43.5,12 47,19 45.5,19"/><polygon points="20,12 24,12 22,17 18,17"/>',
  rocket: '<rect x="4" y="5" width="48" height="8" rx="3"/><polygon points="52,4 63,2.5 63,15.5 52,14"/><polygon points="0,6 4,5 4,13 0,12"/><rect x="22" y="13" width="4" height="6"/><rect x="32" y="13" width="4" height="5"/><rect x="26" y="1.5" width="8" height="3.5" rx="1"/>',
  minigun: '<rect x="6" y="3" width="22" height="13" rx="2"/><rect x="28" y="3.5" width="32" height="2.4"/><rect x="28" y="8.3" width="32" height="2.4"/><rect x="28" y="13.1" width="32" height="2.4"/><rect x="58" y="2.5" width="3" height="14"/><path d="M10 3 q7 -4 14 0" stroke="currentColor" stroke-width="2" fill="none"/><rect x="12" y="16" width="5" height="4"/>',
  grenade: '<ellipse cx="32" cy="12" rx="7" ry="7.5"/><rect x="28.5" y="2" width="7" height="4" rx="1"/><path d="M35 4 q6 0 6 6" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="25" cy="4" r="2.5" stroke="currentColor" stroke-width="1.5" fill="none"/>',
  melee: '<polygon points="16,8 46,6 56,9.5 46,13 16,11"/><rect x="4" y="7.5" width="12" height="4.5" rx="1.5"/><rect x="14" y="5" width="3" height="9.5" rx="1"/>',
  barrel: '<rect x="25" y="2" width="14" height="17" rx="2.5"/><rect x="24" y="6" width="16" height="2" fill-opacity=".4"/><rect x="24" y="13" width="16" height="2" fill-opacity=".4"/><polygon points="14,4 19,8 13,9 18,13" /><polygon points="50,4 45,8 51,9 46,13"/>',
  lava: '<path d="M32 1 C39 7 43 10 41 15 C39.5 19 24.5 19 23 15 C21 10 27 9 26 4 C29 6 30 8 32 1Z"/><path d="M14 18 q4 -6 8 0z"/><path d="M42 18 q4 -6 8 0z"/>',
  slam: '<polygon points="32,1 37,9 34,9 34,13 30,13 30,9 27,9"/><path d="M14 17 q18 -9 36 0" stroke="currentColor" stroke-width="2.4" fill="none"/><path d="M6 19.5 q26 -12 52 0" stroke="currentColor" stroke-width="1.6" fill="none" opacity=".6"/>',
  world: '<circle cx="32" cy="9" r="7.5"/><rect x="28" y="14" width="8" height="5" rx="1"/><circle cx="29" cy="9" r="2" fill="#000" fill-opacity=".7"/><circle cx="35" cy="9" r="2" fill="#000" fill-opacity=".7"/>',
};

export function weaponIcon(id, cls = 'wicon') {
  const body = P[id] || P.world;
  return `<svg class="${cls}" viewBox="0 0 64 20" fill="currentColor" aria-label="${id}">${body}</svg>`;
}
