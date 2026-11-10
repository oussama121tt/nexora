// NEXORA-KT — instances partagées par les routes et le chat.
import { config } from '../config.js';
import { KtClient } from './ktClient.js';
import { KtStore } from './store.js';

export const ktStore = new KtStore();
export const ktClient = new KtClient(config.KT_URL, config.KT_TIMEOUT_MS);
