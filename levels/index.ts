// Chapter 1 "Mustard" (GAME_PLAN §8) and chapter 2 "Coral" (§26). Each level is verified by
// tests/levels.test.ts.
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

export const LEVELS = [L01, L02, L03, L04, L05, L06, L07, L08, L09, L10, L11, L12, L13, L14, L15] as unknown as LevelDef[];
export const CHAPTER2 = [C01, C02, C03, C04, C05, C06, C07, C08, C09, C10, C11, C12] as unknown as LevelDef[];

export const CHAPTERS: { id: number; name: string; theme: 'mustard' | 'coral'; levels: LevelDef[] }[] = [
  { id: 1, name: 'Mustard', theme: 'mustard', levels: LEVELS },
  { id: 2, name: 'Coral', theme: 'coral', levels: CHAPTER2 },
];
