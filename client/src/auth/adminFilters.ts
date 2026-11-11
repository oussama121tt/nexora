// ADMIN.1 — filtres de la liste des comptes (/admin) : rôle, statut, recherche, pagination.
// Fonctions pures (testées). Le filtre porte sur la liste complète chargée, avant la pagination.

export type RoleFilter = 'all' | 'student' | 'teacher' | 'admin';
export type StatusFilter = 'all' | 'active' | 'banned';

export interface AdminFilterState {
  role: RoleFilter;
  status: StatusFilter;
  q: string;
}

export interface AdminUserLike {
  name: string;
  email: string;
  role: string | null;
  banned: boolean | null;
}

export const ADMIN_PAGE_SIZE = 20;

export const ROLE_FILTER_LABELS: Record<RoleFilter, string> = {
  all: 'Tous',
  student: 'Étudiants',
  teacher: 'Professeurs',
  admin: 'Administrateurs',
};

export const STATUS_FILTER_LABELS: Record<StatusFilter, string> = {
  all: 'Tous les statuts',
  active: 'Actifs',
  banned: 'Bloqués',
};

export const DEFAULT_FILTERS: AdminFilterState = { role: 'all', status: 'all', q: '' };

const ROLE_VALUES: readonly RoleFilter[] = ['all', 'student', 'teacher', 'admin'];
const STATUS_VALUES: readonly StatusFilter[] = ['all', 'active', 'banned'];

/** Lit l'état depuis la chaîne de requête. Valeur inconnue = « Tous ». */
export function parseAdminFilters(search: string): AdminFilterState {
  const params = new URLSearchParams(search);
  const role = params.get('role') ?? '';
  const status = params.get('status') ?? '';
  return {
    role: (ROLE_VALUES as readonly string[]).includes(role) ? (role as RoleFilter) : 'all',
    status: (STATUS_VALUES as readonly string[]).includes(status) ? (status as StatusFilter) : 'all',
    q: (params.get('q') ?? '').trim(),
  };
}

/** Chaîne de requête pour un état : seuls les filtres non par défaut apparaissent. */
export function buildAdminQuery(state: AdminFilterState): string {
  const params = new URLSearchParams();
  if (state.role !== 'all') params.set('role', state.role);
  if (state.status !== 'all') params.set('status', state.status);
  const q = state.q.trim();
  if (q) params.set('q', q);
  const text = params.toString();
  return text ? `?${text}` : '';
}

export function hasActiveFilters(state: AdminFilterState): boolean {
  return state.role !== 'all' || state.status !== 'all' || state.q.trim() !== '';
}

/** Filtre combiné : rôle, statut et recherche (nom ou e-mail, sans casse). */
export function filterUsers<T extends AdminUserLike>(users: readonly T[], state: AdminFilterState): T[] {
  const q = state.q.trim().toLowerCase();
  return users.filter((u) => {
    if (state.role !== 'all' && u.role !== state.role) return false;
    if (state.status === 'active' && u.banned) return false;
    if (state.status === 'banned' && !u.banned) return false;
    if (q && !u.name.toLowerCase().includes(q) && !u.email.toLowerCase().includes(q)) return false;
    return true;
  });
}

/** Nombre de comptes par rôle, sur la liste complète (indépendant des autres filtres). */
export function roleCounts(users: readonly AdminUserLike[]): Record<RoleFilter, number> {
  const counts: Record<RoleFilter, number> = { all: users.length, student: 0, teacher: 0, admin: 0 };
  for (const u of users) {
    if (u.role === 'student' || u.role === 'teacher' || u.role === 'admin') counts[u.role] += 1;
  }
  return counts;
}

/** Pagination : la page demandée est ramenée dans les bornes (au moins une page). */
export function paginate<T>(rows: readonly T[], page: number, size: number = ADMIN_PAGE_SIZE): { page: number; pages: number; rows: T[] } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const safe = Math.min(Math.max(0, page), pages - 1);
  return { page: safe, pages, rows: rows.slice(safe * size, safe * size + size) };
}

/** Texte du nombre de comptes (« 1 compte », « 3 comptes »). */
export function accountCountText(n: number): string {
  return `${n} compte${n > 1 ? 's' : ''}`;
}
