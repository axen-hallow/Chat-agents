# Cleo

Cleo est un assistant IA multi-fournisseurs avec une interface de chat et un espace séparé de supervision des agents.

## Prérequis

- Node.js 22.12 ou supérieur
- npm 10 ou supérieur

## Démarrage

```bash
npm install
npm run dev
```

- Interface web : http://localhost:5173
- API : http://localhost:3001
- Santé de l'API : http://localhost:3001/health

## Commandes

- `npm run dev` : lance le frontend et l'API
- `npm run build` : compile les packages et l'application
- `npm run typecheck` : vérifie les types TypeScript
- `npm test` : exécute les tests

## Structure

- `apps/web` : interface React, Vite et TypeScript
- `apps/api` : API Node.js et Fastify
- `packages/contracts` : contrats et types partagés

Les connexions aux fournisseurs IA, la persistance PostgreSQL et l'orchestration réelle des agents ne sont pas encore implémentées. L'interface ne simule pas leur fonctionnement.
