// UI.3 — phrase de la page « Accès refusé » : élision correcte selon le rôle.
export function connectedAsText(role: string | null | undefined): string {
  switch (role) {
    case 'teacher': return 'Vous êtes connecté en tant que professeur.';
    case 'admin': return 'Vous êtes connecté en tant qu’administrateur.';
    case 'student': return 'Vous êtes connecté en tant qu’étudiant.';
    default: return 'Vous êtes connecté à votre compte.';
  }
}
