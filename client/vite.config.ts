import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

// UI.1 — pages de compte à adresse propre : /connexion → connexion.html, etc.
// Chaque page est une entrée Vite distincte (aucun three.js ni avatar chargé sur ces pages).
const ACCOUNT_PAGES: Record<string, string> = {
  '/connexion': '/connexion.html',
  '/inscription': '/inscription.html',
  '/profil': '/profil.html',
  '/prof': '/prof.html',
  '/admin': '/admin.html',
  '/exercices': '/exercices.html',
  '/prof/exercices': '/prof-exercices.html',
  '/evaluations': '/evaluations.html',
  '/prof/evaluations': '/prof-evaluations.html',
  '/tableau-de-bord': '/tableau-de-bord.html',
  '/defis': '/defis.html',
  '/prof/defis': '/prof-defis.html',
  '/prof/cours': '/prof-cours.html',
  '/entrainement': '/entrainement.html',
};

/** Réécrit les adresses propres vers leur page HTML (développement ; la production passe par le serveur). */
function accountPageRewrite(): Plugin {
  return {
    name: 'nexora-account-pages',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const path = (req.url ?? '').split('?')[0];
        const target = ACCOUNT_PAGES[path];
        if (target && req.method === 'GET') req.url = target + ((req.url ?? '').includes('?') ? '?' + (req.url ?? '').split('?')[1] : '');
        next();
      });
    },
  };
}

export default defineConfig({
  root: '.',
  publicDir: 'public',
  plugins: [accountPageRewrite()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    minify: 'esbuild',
    sourcemap: true,
    rollupOptions: {
      input: {
        main: page('./index.html'),
        connexion: page('./connexion.html'),
        inscription: page('./inscription.html'),
        profil: page('./profil.html'),
        prof: page('./prof.html'),
        admin: page('./admin.html'),
        exercices: page('./exercices.html'),
        profExercices: page('./prof-exercices.html'),
        evaluations: page('./evaluations.html'),
        profEvaluations: page('./prof-evaluations.html'),
        tableauDeBord: page('./tableau-de-bord.html'),
        defis: page('./defis.html'),
        profDefis: page('./prof-defis.html'),
        profCours: page('./prof-cours.html'),
        entrainement: page('./entrainement.html'),
      },
      output: {
        manualChunks: {
          three: ['three'],
          vrm: ['@pixiv/three-vrm', '@pixiv/three-vrm-animation']
        }
      }
    }
  },
  server: {
    port: 5173,
    // FIX.1 : échec clair si 5173 est occupé (pas de bascule silencieuse sur 5174, qui n'est pas une origine de confiance).
    strictPort: true,
    host: true,
    proxy: {
      '/api': {
        // NEXORA-KT : cible du serveur API modifiable pour les tests (défaut inchangé).
        target: process.env.NEXORA_API_TARGET || 'http://localhost:3000',
        changeOrigin: true
      }
    }
  },
  optimizeDeps: {
    include: ['three', '@pixiv/three-vrm', '@pixiv/three-vrm-animation']
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.ts'],
  }
});
