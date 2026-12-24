// ============================================
// liveIcons — ライブ・ツアーのアイコン（線の SVG だけ）
//
//   保存してある値は 'svg:guitar' の形。前の版で選んだ絵文字（'🎸' など）はデータを書き換えず、
//   見せる時に同じ意味の SVG に置き換える。知らない値は音符にする。
// ============================================

export interface LiveIcon { id: string; label: string; body: string }

export const LIVE_ICONS: LiveIcon[] = [
  { id: 'note', label: '音符', body: '<circle cx="8" cy="18" r="4"/><path d="M12 18V2l7 4"/>' },
  { id: 'music', label: '音楽', body: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>' },
  { id: 'guitar', label: 'ギター', body: '<path d="M20.1 2.3a1 1 0 0 0-1.4 0l-1.1 1.1A2 2 0 0 0 17 4.8v1.4a2 2 0 0 1-.6 1.4A2 2 0 0 1 17.8 7h1.4a2 2 0 0 0 1.4-.6l1.1-1.1a1 1 0 0 0 0-1.4z"/><path d="M11.9 12.1l4.5-4.5"/><path d="M6 16l2 2"/><path d="M8.2 9.9C8.7 8.8 9.8 8 11 8c2.8 0 5 2.2 5 5 0 1.2-.8 2.3-1.9 2.8l-.9.4A2 2 0 0 0 12 18a4 4 0 0 1-4 4c-3.3 0-6-2.7-6-6a4 4 0 0 1 4-4 2 2 0 0 0 1.8-1.2z"/>' },
  { id: 'piano', label: 'ピアノ', body: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 13v7M15 13v7"/><path d="M7.5 4v9h3V4M13.5 4v9h3V4"/>' },
  { id: 'trumpet', label: 'トランペット', body: '<path d="M2 12h12c3.5 0 5.5-1.5 8-4.5v9c-2.5-3-4.5-4.5-8-4.5"/><path d="M6 12v3a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-3"/><path d="M7 12V8M10 12V8M13 12V8"/>' },
  { id: 'drum', label: 'ドラム', body: '<path d="M2 2l8 8M22 2l-8 8"/><ellipse cx="12" cy="9" rx="10" ry="5"/><path d="M7 13.4v7.9M12 14v8M17 13.4v7.9"/><path d="M2 9v8a10 5 0 0 0 20 0V9"/>' },
  { id: 'score', label: 'セットリスト', body: '<path d="M21 15V6"/><path d="M12 12H3M16 6H3M12 18H3"/><circle cx="18.5" cy="15.5" r="2.5"/>' },
  { id: 'headphones', label: 'ヘッドホン', body: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>' },
  { id: 'mic', label: 'トーク', body: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>' },
  { id: 'theater', label: '舞台', body: '<path d="M4 4c5 2 11 2 16 0v8a8 8 0 0 1-16 0z"/><path d="M8 10h2M14 10h2"/><path d="M9 14.5c2 1.5 4 1.5 6 0"/>' },
  { id: 'tent', label: 'フェス', body: '<path d="M3.5 21 14 3M20.5 21 10 3"/><path d="M15.5 21 12 15l-3.5 6"/><path d="M2 21h20"/>' },
  { id: 'stadium', label: '会場', body: '<ellipse cx="12" cy="7.5" rx="9.5" ry="4"/><ellipse cx="12" cy="7.5" rx="4.5" ry="1.5"/><path d="M2.5 7.5v8c0 2.2 4.3 4 9.5 4s9.5-1.8 9.5-4v-8"/><path d="M8 11.2v8M16 11.2v8"/>' },
  { id: 'star', label: '記念', body: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>' },
  { id: 'sparkles', label: 'きらめき', body: '<path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3z"/><path d="M5 3v4M3 5h4M19 17v4M17 19h4"/>' },
  { id: 'flame', label: '炎', body: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4.1 2-6 .5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>' },
  { id: 'gem', label: '宝石', body: '<path d="M6 3h12l4 6-10 13L2 9z"/><path d="M11 3 8 9l4 13 4-13-3-6"/><path d="M2 9h20"/>' },
  { id: 'crown', label: '王冠', body: '<path d="M2 4l3 12h14l3-12-6 7-4-7-4 7zM5 20h14"/>' },
  { id: 'party', label: 'お祝い', body: '<path d="M5.8 11.3 2 22l10.7-3.8"/><path d="M11 13c1.9 1.9 2.8 4.2 2 5s-3.1-.1-5-2-2.8-4.2-2-5 3.1.1 5 2z"/><path d="M14 10l.5-2A1.8 1.8 0 0 1 16.2 6.6h.4A1.5 1.5 0 0 0 18.1 5 2.9 2.9 0 0 1 20 2.7L22 2"/><path d="M4 3h.01M22 8h.01M15 2h.01M22 20h.01"/><path d="M17 15h2l3 1"/><path d="M9 7V5l1-3"/>' },
  { id: 'gift', label: 'バースデー', body: '<polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><path d="M12 22V7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>' },
  { id: 'award', label: '授賞式', body: '<circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/>' },
  { id: 'heart', label: '応援', body: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>' },
  { id: 'flower', label: '花', body: '<circle cx="12" cy="12" r="3"/><path d="M12 7.5a4.5 4.5 0 1 1 4.5 4.5M12 7.5A4.5 4.5 0 1 0 7.5 12M12 7.5V9M7.5 12a4.5 4.5 0 1 0 4.5 4.5M7.5 12H9M16.5 12a4.5 4.5 0 1 1-4.5 4.5M16.5 12H15M12 16.5V15"/>' },
  { id: 'moon', label: '月', body: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>' },
  { id: 'sun', label: '太陽', body: '<circle cx="12" cy="12" r="4.5"/><path d="M12 1.5v2M12 20.5v2M4.6 4.6 6 6M18 18l1.4 1.4M1.5 12h2M20.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>' },
  { id: 'rainbow', label: '虹', body: '<path d="M22 17a10 10 0 0 0-20 0"/><path d="M18 17a6 6 0 0 0-12 0"/><path d="M14 17a2 2 0 0 0-4 0"/>' },
  { id: 'camera', label: '撮影会', body: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>' },
  { id: 'handshake', label: '握手会', body: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>' },
  { id: 'film', label: '映画', body: '<rect x="2" y="2" width="20" height="20" rx="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="2" y1="7" x2="7" y2="7"/><line x1="2" y1="17" x2="7" y2="17"/><line x1="17" y1="17" x2="22" y2="17"/><line x1="17" y1="7" x2="22" y2="7"/>' },
  { id: 'tv', label: '出演', body: '<rect x="2" y="7" width="20" height="15" rx="2"/><polyline points="17 2 12 7 7 2"/>' },
  { id: 'flag', label: 'イベント', body: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>' },
  { id: 'calendar', label: '記念日', body: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>' },
  { id: 'map-pin', label: '公演', body: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>' },
];

export const DEFAULT_LIVE_ICON = 'svg:note';

const FROM_EMOJI: Record<string, string> = {
  '🎵': 'note', '🎶': 'music', '🎸': 'guitar', '🎹': 'piano', '🎺': 'trumpet', '🎻': 'guitar',
  '🥁': 'drum', '🎤': 'mic', '🎼': 'score', '🎧': 'headphones', '🎭': 'theater', '🎪': 'tent',
  '🏟': 'stadium', '✨': 'sparkles', '⭐': 'star', '🌟': 'star', '💫': 'sparkles', '🔥': 'flame',
  '💎': 'gem', '👑': 'crown', '🎊': 'party', '🎉': 'party', '🌸': 'flower', '🌺': 'flower',
  '🌙': 'moon', '☀': 'sun', '🌈': 'rainbow', '❤': 'heart', '💜': 'heart', '💙': 'heart',
  '🤍': 'heart', '🖤': 'heart',
};

/** 保存してある値（'svg:…' か前の版の絵文字）に当たるアイコンの id */
export function liveIconId(icon: string | null | undefined): string {
  const v = (icon || '').trim();
  const id = v.startsWith('svg:') ? v.slice(4) : FROM_EMOJI[v.replace(/\uFE0F/g, '')];
  return LIVE_ICONS.some(i => i.id === id) ? id! : 'note';
}

export function liveIconSvg(icon: string | null | undefined, size: number): string {
  const def = LIVE_ICONS.find(i => i.id === liveIconId(icon))!;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${def.body}</svg>`;
}
