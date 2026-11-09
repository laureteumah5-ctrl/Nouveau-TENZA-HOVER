// Customisation catalogue (per board): LED colours, patterns, thruster glows,
// headlight levels and colours. Shared by the shop's Customisation tab and the
// phone's TENZA app (same prices, same keys).
export const LED_COLORS = [
  { key: 'color_null', color: null, label: 'custom_default', price: 0 },
  { key: 'color_#06b6d4', color: '#06b6d4', label: 'Cyan Cyber', price: 15 },
  { key: 'color_#ec4899', color: '#ec4899', label: 'Pink Plasma', price: 15 },
  { key: 'color_#10b981', color: '#10b981', label: 'Émeraude', price: 15 },
  { key: 'color_#f59e0b', color: '#f59e0b', label: 'Or World Cup', price: 25 },
  { key: 'color_#8b5cf6', color: '#8b5cf6', label: 'Violet Hyper', price: 20 },
  { key: 'color_#ef4444', color: '#ef4444', label: 'Rouge Laser', price: 20 },
  { key: 'color_#ffffff', color: '#ffffff', label: 'Blanc Xénon', price: 30 },
  { key: 'color_#eab308', color: '#eab308', label: 'Or Pur 24K', price: 150 },
  { key: 'color_#18181b', color: '#18181b', label: 'Trou Noir', price: 250 },
  { key: 'color_#a855f7', color: '#a855f7', label: 'Iridescent 8K', price: 400 },
];
export const PATTERNS = [
  { key: 'pattern_standard', id: 'standard', title: 'Carbon Matrix', price: 0 },
  { key: 'pattern_cyber_stripes', id: 'cyber_stripes', title: 'Cyber Racing', price: 35 },
  { key: 'pattern_world_cup_gold', id: 'world_cup_gold', title: 'World Cup 2026', price: 50 },
  { key: 'pattern_matrix_grid', id: 'matrix_grid', title: 'Grille Hologramme', price: 45 },
  { key: 'pattern_tron_light', id: 'tron_light', title: 'Sillons Tron', price: 60 },
  { key: 'pattern_dragon_celestial', id: 'dragon_celestial', title: 'Dragon Céleste', price: 150 },
  { key: 'pattern_titan_diamond', id: 'titan_diamond', title: 'Titan Diamant', price: 300 },
  { key: 'pattern_plasma_4d', id: 'plasma_4d', title: 'Plasma Mouvant 4D', price: 500 },
] as const;
export const GLOWS = [
  { key: 'thruster_standard', id: 'standard', title: 'Standard', price: 0 },
  { key: 'thruster_hyper_plasma', id: 'hyper_plasma', title: 'Plasma Hyper-Réactif', price: 75 },
  { key: 'thruster_overdrive_vortex', id: 'overdrive_vortex', title: 'Vortex Overdrive', price: 120 },
  { key: 'thruster_antimatter_gold', id: 'antimatter_gold', title: 'Antimatière Dorée', price: 250 },
  { key: 'thruster_cosmic_tachyon', id: 'cosmic_tachyon', title: 'Tachyons Cosmiques', price: 600 },
] as const;
export const HEADLIGHT_LEVELS = [
  { level: 1, key: 'headlight_lvl_1', name: 'Phare Standard', price: 0 },
  { level: 2, key: 'headlight_lvl_2', name: 'Phare Xénon Pro', price: 75 },
  { level: 3, key: 'headlight_lvl_3', name: 'Phare Laser Quantum', price: 150 },
  { level: 4, key: 'headlight_lvl_4', name: 'Phare Hyperion Ion', price: 250 },
  { level: 5, key: 'headlight_lvl_5', name: 'Phare Militaire Apex 4D', price: 450 },
];
export const HEADLIGHT_COLORS = [
  { key: 'hl_color_#ffffff', color: '#ffffff', price: 0 },
  { key: 'hl_color_#06b6d4', color: '#06b6d4', price: 20 },
  { key: 'hl_color_#facc15', color: '#facc15', price: 20 },
  { key: 'hl_color_#ec4899', color: '#ec4899', price: 25 },
  { key: 'hl_color_#a855f7', color: '#a855f7', price: 25 },
  { key: 'hl_color_#10b981', color: '#10b981', price: 30 },
  { key: 'hl_color_#ef4444', color: '#ef4444', price: 30 },
];
