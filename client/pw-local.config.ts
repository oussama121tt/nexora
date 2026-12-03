// Exécution locale (machine sans Chrome de Playwright) : même configuration, seul l'exécutable change.
// Les arguments du projet (micro factice, lecture auto, son coupé) sont CONSERVÉS et complétés.
import base from './playwright.config';
export default {
  ...base,
  projects: (base.projects ?? []).filter((p) => p.name === 'suite-a').map((p) => ({
    ...p,
    use: { ...p.use, launchOptions: { ...(p.use?.launchOptions ?? {}), executablePath: '/usr/bin/google-chrome', args: [...(p.use?.launchOptions?.args ?? []), '--no-sandbox'] } },
  })),
};
