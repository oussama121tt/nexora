// CAT.2 — contexte d'exercice ajouté au prompt de la tutrice pour un tour de conversation (B6).
// Le client envoie un de ces trois contextes ; le serveur n'en retient que des champs bornés.
// Jamais de bonne réponse ni de valeur attendue : la tutrice ne voit que l'énoncé, les propositions
// (qcm) et le verdict que le serveur a déjà calculé.
import { z } from 'zod';

const court = (max: number) => z.string().max(max);

export const tutorExerciseContextSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('offered'),
    type: z.enum(['qcm', 'sortie', 'completer', 'code']),
    enonce: court(600),
    code: court(800).nullable(),
    choix: z.array(court(200)).max(8).nullable(),
    competences: z.array(court(120)).max(2),
  }),
  z.object({ kind: z.literal('none') }),
  z.object({
    kind: z.literal('verdict'),
    juste: z.boolean(),
    competences: z.array(court(120)).max(2),
    explication: court(600),
    lacunes: z.array(court(160)).max(5),
  }),
]);

export type TutorExerciseContext = z.infer<typeof tutorExerciseContextSchema>;

const TYPE_LISIBLE: Record<string, string> = {
  qcm: 'choix multiple',
  sortie: 'deviner la sortie d’un programme',
  completer: 'compléter un trou dans le code',
  code: 'écrire une fonction',
};

/** Bloc à ajouter au prompt système pour ce tour (vide si aucun contexte). */
export function tutorContextBlock(ctx: TutorExerciseContext | undefined): string | null {
  if (!ctx) return null;
  if (ctx.kind === 'none') {
    return [
      'Exercice : aucun exercice n’est disponible pour l’instant dans ce parcours.',
      'Si l’étudiant en demande un, dis-le simplement, en une phrase, sans en inventer.',
    ].join('\n');
  }
  if (ctx.kind === 'offered') {
    const lignes = [
      'Exercice proposé à l’étudiant par le moteur d’exercices (il est affiché à l’écran).',
      `Type : ${TYPE_LISIBLE[ctx.type]}. Compétence : ${ctx.competences.join(', ') || 'non précisée'}.`,
      `Énoncé : ${ctx.enonce}`,
    ];
    if (ctx.code) lignes.push(`Code affiché : ${ctx.code}`);
    if (ctx.choix?.length) lignes.push(`Propositions : ${ctx.choix.map((c, i) => `${String.fromCharCode(97 + i)}) ${c}`).join(' ; ')}`);
    lignes.push(
      'Présente cet exercice en une ou deux phrases, en invitant l’étudiant à répondre dans la zone prévue.',
      'Ne donne pas la réponse et ne dis pas si une proposition est juste.',
    );
    return lignes.join('\n');
  }
  return [
    `Résultat de l’exercice de l’étudiant, établi par le système : ${ctx.juste ? 'JUSTE' : 'FAUX'}.`,
    ctx.competences.length ? `Compétence : ${ctx.competences.join(', ')}.` : '',
    ctx.explication ? `Explication du cours : ${ctx.explication}` : '',
    ctx.lacunes.length
      ? `Lacunes à jour : ${ctx.lacunes.join(', ')}.`
      : 'Lacunes à jour : aucune pour l’instant.',
    'Commente ce résultat en une ou deux phrases, avec bienveillance. Tu ne contredis jamais ce résultat.',
  ].filter(Boolean).join('\n');
}
