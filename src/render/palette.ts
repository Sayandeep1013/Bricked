// Chapter palettes (GAME_PLAN §9). Seamline's "Mustard", extended with Bricked's tiles.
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
}

export const PALETTES: Record<string, Palette> = {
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
    shadow: '#78640A', mote: '#FFF9D6', ghost: '#FFFBE0',
    holeWall: '#5A4C1F', holeDeep: '#1C170B',
    goalFrame: '#C9A43A',
    glow: '#FFF3C2',
    shard: '#FFF8DC',
    dust: '#F3E7AE', sparkle: '#FFF1BA',
  },
};
