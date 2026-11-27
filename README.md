# Cleo

Application web mobile-first d'assistance IA multi-fournisseurs, avec espaces Chat et Agents.

## Prérequis

- Node.js 22+
- npm 10+
- PostgreSQL 15+ recommandé pour conserver les agents et orchestrations après redémarrage.

## Installation

```bash
npm install
cp .env.example .env
npm run dev
```

- Interface : http://localhost:5173
- API : http://localhost:3001

Sans `DATABASE_URL`, Cleo démarre en mode mémoire local : les agents et orchestrations sont perdus au redémarrage. Avec `DATABASE_URL`, les tables sont créées automatiquement au démarrage. En production, configurez PostgreSQL, HTTPS, une authentification réelle et une politique CORS stricte avant d'exposer l'API.

## Clés API

Saisissez vos clés OpenRouter, Groq, Gemini et Exa dans l'interface. Elles restent dans le stockage local du navigateur et sont transmises au backend uniquement avec la requête. Elles ne sont pas écrites en base. N'utilisez pas ce mode de stockage sur un appareil partagé.

## Fonctionnalités

- Chat multi-fournisseurs OpenRouter, Groq et Gemini.
- Markdown assaini et Highlight.js pour les blocs de code.
- Historique de conversation conservé dans le navigateur.
- Agents créés individuellement ou générés dynamiquement par l'orchestrateur.
- Décomposition d'un objectif en 2 à 4 missions spécialisées, exécutées séquentiellement.
- Transmission des résultats précédents aux agents suivants et synthèse finale par Cleo.
- Exa réservé aux missions explicitement autorisées par l'utilisateur dans la demande d'orchestration.
- Journaux, états, résultats et sources visibles.
- Persistance PostgreSQL des agents et orchestrations ; mode mémoire pour développement local.
- Isolation logique des données par identifiant d'espace de travail transmis par le navigateur.

## Limites de sécurité et de production

Cette version est un MVP mono-utilisateur par espace de travail, pas un SaaS multi-utilisateur sécurisé. L'identifiant d'espace de travail est un identifiant de regroupement, pas une authentification : ne publiez pas l'API sur Internet sans ajouter un vrai système d'identité, une isolation vérifiée, des quotas et des protections contre les abus. Les clés API restent dans le navigateur, mais un script malveillant exécuté dans la page pourrait y accéder ; utilisez HTTPS et une politique CSP stricte.

Les orchestrations s'exécutent dans le processus API. PostgreSQL conserve leur état et leurs résultats, mais une interruption du processus peut arrêter une mission en cours ; la reprise automatique après crash et une file de tâches dédiée restent à ajouter. Les agents n'exécutent pas de code arbitraire et l'intégration GitHub en écriture n'est pas activée. Le chat est actuellement non-streaming.

## API

- `GET /health`
- `POST /api/chat`
- `GET/POST /api/agents`
- `POST /api/agents/:id/run`
- `PATCH /api/agents/:id`
- `PATCH /api/agents/:id/permissions`
- `DELETE /api/agents/:id`
- `POST /api/orchestrations`
- `GET /api/orchestrations`
- `GET /api/orchestrations/:id`

## Vérifications

```bash
npm run build
npm test
npm run typecheck
``

GitHub Actions exécute ces commandes sur les commits de `main`. Vérifiez un résultat vert avant toute livraison publique.
