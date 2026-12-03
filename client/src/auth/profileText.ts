// Profil — validation du nom affiché (testée dans profileText.test.ts).
export const NAME_MAX = 80;

/** Nom nettoyé (espaces multiples réduits), ou message d'erreur. */
export function cleanName(raw: string): { ok: true; name: string } | { ok: false; error: string } {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (name.length < 2) return { ok: false, error: 'Indiquez un nom d’au moins 2 caractères.' };
  if (name.length > NAME_MAX) return { ok: false, error: `${NAME_MAX} caractères au plus.` };
  if (/[<>]/.test(name)) return { ok: false, error: 'Les caractères < et > ne sont pas acceptés.' };
  return { ok: true, name };
}
