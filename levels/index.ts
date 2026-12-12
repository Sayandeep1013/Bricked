// Chapter 1 "Mustard" (GAME_PLAN §8), 2 "Coral" (§26), 3 "Mint" and 4 "Night" (§32). Each level is
// verified by tests/levels.test.ts.
import type { LevelDef } from '../src/core/level';
import L01 from './L01.json';
import L02 from './L02.json';
import L03 from './L03.json';
import L04 from './L04.json';
import L05 from './L05.json';
import L06 from './L06.json';
import L07 from './L07.json';
import L08 from './L08.json';
import L09 from './L09.json';
import L10 from './L10.json';
import L11 from './L11.json';
import L12 from './L12.json';
import L13 from './L13.json';
import L14 from './L14.json';
import L15 from './L15.json';
import C01 from './chapter2/C01.json';
import C02 from './chapter2/C02.json';
import C03 from './chapter2/C03.json';
import C04 from './chapter2/C04.json';
import C05 from './chapter2/C05.json';
import C06 from './chapter2/C06.json';
import C07 from './chapter2/C07.json';
import C08 from './chapter2/C08.json';
import C09 from './chapter2/C09.json';
import C10 from './chapter2/C10.json';
import C11 from './chapter2/C11.json';
import C12 from './chapter2/C12.json';
import M01 from './chapter3/M01.json';
import M02 from './chapter3/M02.json';
import M03 from './chapter3/M03.json';
import M04 from './chapter3/M04.json';
import M05 from './chapter3/M05.json';
import M06 from './chapter3/M06.json';
import M07 from './chapter3/M07.json';
import M08 from './chapter3/M08.json';
import M09 from './chapter3/M09.json';
import M10 from './chapter3/M10.json';
import M11 from './chapter3/M11.json';
import M12 from './chapter3/M12.json';
import M13 from './chapter3/M13.json';
import M14 from './chapter3/M14.json';
import M15 from './chapter3/M15.json';
import N01 from './chapter4/N01.json';
import N02 from './chapter4/N02.json';
import N03 from './chapter4/N03.json';
import N04 from './chapter4/N04.json';
import N05 from './chapter4/N05.json';
import N06 from './chapter4/N06.json';
import N07 from './chapter4/N07.json';
import N08 from './chapter4/N08.json';
import N09 from './chapter4/N09.json';
import N10 from './chapter4/N10.json';
import N11 from './chapter4/N11.json';
import N12 from './chapter4/N12.json';
import N13 from './chapter4/N13.json';
import N14 from './chapter4/N14.json';
import N15 from './chapter4/N15.json';

export const LEVELS = [L01, L02, L03, L04, L05, L06, L07, L08, L09, L10, L11, L12, L13, L14, L15] as unknown as LevelDef[];
export const CHAPTER2 = [C01, C02, C03, C04, C05, C06, C07, C08, C09, C10, C11, C12] as unknown as LevelDef[];
export const CHAPTER3 = [M01, M02, M03, M04, M05, M06, M07, M08, M09, M10, M11, M12, M13, M14, M15] as unknown as LevelDef[];
export const CHAPTER4 = [N01, N02, N03, N04, N05, N06, N07, N08, N09, N10, N11, N12, N13, N14, N15] as unknown as LevelDef[];

export const CHAPTERS: { id: number; name: string; theme: 'mustard' | 'coral' | 'mint' | 'night'; levels: LevelDef[] }[] = [
  { id: 1, name: 'Mustard', theme: 'mustard', levels: LEVELS },
  { id: 2, name: 'Coral', theme: 'coral', levels: CHAPTER2 },
  { id: 3, name: 'Mint', theme: 'mint', levels: CHAPTER3 },
  { id: 4, name: 'Night', theme: 'night', levels: CHAPTER4 },
];
