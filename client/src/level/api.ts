// NIVEAU — choix du niveau d'étude par l'étudiant (année du cycle ingénieur + semestre).
import { request } from '../auth/accountApi.js';

export interface LevelOption { id: string; code: string; name: string; year: number; semester: 'S1' | 'S2'; subjects: Array<{ id: string; name: string }> }
export interface CurrentLevel { id: string; name: string; year: number; semester: 'S1' | 'S2'; chosenAt: string }
export interface ChooseResult { level: { id: string; name: string }; added: string[]; removed: string[]; kept: string[] }

export const levelApi = {
  get: () => request<{ current: CurrentLevel | null; options: LevelOption[] }>('GET', '/api/me/level'),
  choose: (levelId: string) => request<ChooseResult>('POST', '/api/me/level', { level_id: levelId }),
};
