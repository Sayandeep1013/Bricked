// Theme palettes (GAME_PLAN §9, §24, §26). "Mustard" is Seamline's, extended with Bricked's tiles.
// Coral, Mint and Night are tuned against it: on every ground the brick, the glyphs, the glass and
// the ghost must separate from what is behind them.
export type ThemeName = 'mustard' | 'coral' | 'mint' | 'night';

/** Numbers the shaders need per theme (see applyTheme in materials.ts). */
export interface PaletteLook {
  /** Multiplier inside soft shadows (linear rgb): tinted toward the ground, never grey. */
  shadow: readonly [number, number, number];
  /** Extra light along the top edges of tiles, and how much of it (0 = off). */
  edge: string; edgeAmt: number;
  /** Faint light line along the top of side faces. */
  rim: number;
  /** Backdrop: strength of the light pool behind the board, and of the vignette. */
  pool: number; vignette: number;
  /** Scale of the goal shaft's glow, and of the light it spills on the board (0 = none). */
  goalGain: number; goalHalo: number;
}

export interface Palette {
  bgTop: string; bgBottom: string;
  top: string; left: string; right: string;
  brickTop: string; brickLeft: string; brickRight: string; brickSeam: string;
  brickActiveTop: string; brickActiveLeft: string; brickActiveRight: string;
  glassTop: string; glassLeft: string; glassRight: string;
  softTop: string; softSide: string;
  firmTop: string; firmLeft: string; firmRight: string;
  beamTop: string; beamLeft: string; beamRight: string;
  rail: string; seam: string; marker: string;
  bowlTop: string; bowlLeft: string; bowlRight: string; bowlRim: string;
  shadow: string; mote: string; ghost: string;
  /** Goal shaft: inner walls, and the near-black floor far down. */
  holeWall: string; holeDeep: string;
  /** Brushed brass rim around the goal's square opening. */
  goalFrame: string;
  /** Light rising from the goal shaft. */
  glow: string;
  /** Falling glass shards. */
  shard: string;
  /** FX: landing dust puffs and the win sparkle. */
  dust: string; sparkle: string;
  /** Crumbling sandstone, and its dust. */
  sandTop: string; sandLeft: string; sandRight: string; crumb: string;
  /** Ice slab, and the light that glides over it. */
  iceTop: string; iceLeft: string; iceRight: string; iceGlint: string;
  /** Hint glow pooled on tiles. Drawn over the tile colour, so it must differ from it in hue. */
  nudge: string;
  /** The weight engraved on firm plates. */
  engrave: string;
  /** Bright edge of glass slabs and the flash when they crack. */
  glassEdge: string;
  /** One calm accent per bridge (in id order): its plate glyphs and its slot pins share it. */
  accents: readonly string[];
  look: PaletteLook;
}

export const PALETTES: Record<ThemeName, Palette> = {
  mustard: {
    bgTop: '#E3DC4E', bgBottom: '#D9CF3A',
    top: '#F7EE5C', left: '#E2CF2A', right: '#BFA81E',
    // A touch warmer than Seamline's ball red, toward terracotta, so the clay grain reads.
    brickTop: '#E6513D', brickLeft: '#D5332A', brickRight: '#AB241B', brickSeam: '#F2836F',
    brickActiveTop: '#F2715C', brickActiveLeft: '#E6513D', brickActiveRight: '#C03325',
    glassTop: '#FFFBE0', glassLeft: '#F6EFB2', glassRight: '#E6DB8E',
    softTop: '#E8DC40', softSide: '#C9B824',
    firmTop: '#EFE357', firmLeft: '#CDB923', firmRight: '#A88F17',
    beamTop: '#F9F27A', beamLeft: '#E6D638', beamRight: '#C7B023',
    rail: '#8C7A12', seam: '#8C7A12', marker: '#D3261E',
    bowlTop: '#F4F1E6', bowlLeft: '#E4DECA', bowlRight: '#CDC4A6', bowlRim: '#C9A227',
    shadow: '#78640A', mote: '#FFF9D6', ghost: '#8A5A10',
    holeWall: '#5A4C1F', holeDeep: '#1C170B',
    goalFrame: '#C9A43A',
    glow: '#FFF3C2',
    shard: '#FFF8DC',
    dust: '#F3E7AE', sparkle: '#FFF1BA',
    sandTop: '#E2AE6C', sandLeft: '#C98F4E', sandRight: '#A06C36', crumb: '#EBCB98',
    iceTop: '#C6E1F4', iceLeft: '#97C1E0', iceRight: '#719DC3', iceGlint: '#FFFFFF',
    nudge: '#FF8A2E', engrave: '#978114', glassEdge: '#FFFFFF',
    accents: ['#2F6F73', '#8A4B76', '#3D5A99', '#B4532A', '#4F7A35'],
    look: {
      shadow: [0.74, 0.66, 0.48], edge: '#FFF3C2', edgeAmt: 0, rim: 0.05,
      pool: 0.09, vignette: 0.14, goalGain: 1, goalHalo: 0,
    },
  },

  // Warm coral ground, pale sand tiles. Teal does the pointing: beams, ghost and split markers.
  coral: {
    bgTop: '#F0A38A', bgBottom: '#E58C73',
    top: '#F8E6C2', left: '#E5C796', right: '#C29C69',
    brickTop: '#D9402F', brickLeft: '#BF2E22', brickRight: '#932017', brickSeam: '#EE7C68',
    brickActiveTop: '#EC5F4B', brickActiveLeft: '#D9402F', brickActiveRight: '#AB2A1E',
    glassTop: '#FFF6EC', glassLeft: '#FBDDCD', glassRight: '#EDBDA8',
    softTop: '#EBCF9C', softSide: '#C9A56C',
    firmTop: '#F1D9AB', firmLeft: '#CDA76E', firmRight: '#A37E48',
    beamTop: '#8FCBC2', beamLeft: '#62A79F', beamRight: '#45827C',
    rail: '#8A4433', seam: '#8C6234', marker: '#1B7A78',
    bowlTop: '#FBF3E6', bowlLeft: '#EBDCC4', bowlRight: '#D3BD9B', bowlRim: '#E2C272',
    shadow: '#8A3F2C', mote: '#FFEEDD', ghost: '#1F8582',
    holeWall: '#6A4630', holeDeep: '#22130D',
    goalFrame: '#EBCB7C',
    glow: '#FFEBBE',
    shard: '#FFF4EA',
    dust: '#FBE3C4', sparkle: '#FFEFC4',
    sandTop: '#D8A44A', sandLeft: '#B58136', sandRight: '#875C24', crumb: '#EFD093',
    iceTop: '#C6E0F1', iceLeft: '#97C0DC', iceRight: '#6F9BBE', iceGlint: '#FFFFFF',
    nudge: '#FF7F33', engrave: '#8A6532', glassEdge: '#FFFFFF',
    accents: ['#1B6F70', '#83406F', '#34549A', '#9A3F1E', '#4B7030'],
    look: {
      shadow: [0.72, 0.6, 0.53], edge: '#FFE9C8', edgeAmt: 0, rim: 0.05,
      pool: 0.12, vignette: 0.14, goalGain: 1.1, goalHalo: 0,
    },
  },

  // Soft mint ground, cream tiles; the brick is the only strong colour on the board.
  mint: {
    bgTop: '#B7DEC4', bgBottom: '#9FCEB1',
    top: '#FBF3DC', left: '#E4D8B8', right: '#C2B48E',
    brickTop: '#E8543F', brickLeft: '#D2362B', brickRight: '#A5261C', brickSeam: '#F48973',
    brickActiveTop: '#F4745E', brickActiveLeft: '#E8543F', brickActiveRight: '#BD3527',
    glassTop: '#EEFFF2', glassLeft: '#C9EED5', glassRight: '#A0D6B5',
    softTop: '#EBDFBC', softSide: '#C6B88F',
    firmTop: '#F1E7C9', firmLeft: '#CBBD94', firmRight: '#9E9069',
    beamTop: '#EBCB92', beamLeft: '#CFA768', beamRight: '#A6814A',
    rail: '#3F7459', seam: '#7C7148', marker: '#C93A2B',
    bowlTop: '#FAF6EA', bowlLeft: '#E6E0CC', bowlRight: '#CBC3A8', bowlRim: '#CDA94A',
    shadow: '#3F6B54', mote: '#FBFFF4', ghost: '#2C8A6A',
    holeWall: '#54503A', holeDeep: '#171A12',
    goalFrame: '#D2AE50',
    glow: '#FFF1C4',
    shard: '#EFFFF7',
    dust: '#F3EDD4', sparkle: '#FFF0BC',
    sandTop: '#DDAA6C', sandLeft: '#C08A4F', sandRight: '#976838', crumb: '#E8CBA0',
    iceTop: '#BDD8F6', iceLeft: '#8DB3E0', iceRight: '#678FC2', iceGlint: '#FFFFFF',
    nudge: '#FF9438', engrave: '#837650', glassEdge: '#FFFFFF',
    accents: ['#23706F', '#86476F', '#3B589C', '#AC4B24', '#4B7431'],
    look: {
      shadow: [0.66, 0.68, 0.58], edge: '#FFF6DC', edgeAmt: 0, rim: 0.05,
      pool: 0.12, vignette: 0.12, goalGain: 1, goalHalo: 0,
    },
  },

  // A true dark theme: deep olive dusk, tiles as if under one warm lamp. Engravings, rails and
  // accents turn light here, because dark lines vanish on dark tiles.
  night: {
    bgTop: '#262216', bgBottom: '#1C1910',
    top: '#85733F', left: '#5F5029', right: '#403519',
    brickTop: '#F57C62', brickLeft: '#D94E3A', brickRight: '#9E3023', brickSeam: '#FFAE97',
    brickActiveTop: '#FF9A80', brickActiveLeft: '#EE6650', brickActiveRight: '#BC4130',
    glassTop: '#C9D3B4', glassLeft: '#8E9A78', glassRight: '#66714F',
    softTop: '#5A4C26', softSide: '#453A1C',
    firmTop: '#645530', firmLeft: '#4B3F20', firmRight: '#352C14',
    beamTop: '#A98B55', beamLeft: '#7D6439', beamRight: '#574524',
    rail: '#CDB56E', seam: '#E9D294', marker: '#FFA184',
    bowlTop: '#B8AA80', bowlLeft: '#8C8060', bowlRight: '#655B41', bowlRim: '#D9AE52',
    shadow: '#0C0B05', mote: '#FFDFA0', ghost: '#FFE9BC',
    holeWall: '#80581F', holeDeep: '#2A1A08',
    goalFrame: '#E6B95A',
    glow: '#FFC673',
    shard: '#CFD8BA',
    dust: '#B79F68', sparkle: '#FFDC94',
    sandTop: '#BC7B4C', sandLeft: '#8A5330', sandRight: '#5E371E', crumb: '#C79A68',
    iceTop: '#A3BFD6', iceLeft: '#6685A3', iceRight: '#455F7C', iceGlint: '#F0F8FF',
    nudge: '#FFBE5C', engrave: '#CDB77E', glassEdge: '#EEF3DC',
    accents: ['#86DDD5', '#EBA9D4', '#AFC3FA', '#FFB088', '#BCE08F'],
    look: {
      shadow: [0.5, 0.46, 0.42], edge: '#FFD48A', edgeAmt: 0.11, rim: 0.16,
      pool: 0.13, vignette: 0.3, goalGain: 1.5, goalHalo: 0.5,
    },
  },
};
