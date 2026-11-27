# Cleo

Assistant IA multi-fournisseurs, interface de conversation et espace de gestion des agents.

## Démarrage
- Node.js 22.12+
- npm 10+
- `npm install`
- `npm run dev`

Web : http://localhost:5173 · API : http://localhost:3001

## Configuration des modèles
Dans les paramètres de Cleo, ajoutez votre clé OpenRouter, Groq ou Gemini. Les clés sont conservées dans le stockage local du navigateur et envoyées uniquement dans le corps de la requête API nécessaire. Elles ne sont pas enregistrées dans les journaux ni en base de données.

Modèles par défaut modifiables dans le champ Modèle. L'API appelle le fournisseur sélectionné et renvoie la réponse réelle.

## Espaces
- **Chat** : conversations persistées localement dans le navigateur, rendu Markdown assaini, tableaux et blocs de code Highlight.js, copie, arrêt de requête, choix du fournisseur et du modèle.
- **Agents** : création, consultation, mise en pause/reprise et suppression des fiches de mission via l'API. L'exécution autonome/orchestration LLM n'est pas encore activée : les agents créés restent explicitement « En attente ».

## API
- `GET /health`
- `POST /api/chat` — { provider, model, apiKey, messages }
- `GET /api/agents`
- `POST /api/agents` — { name?, mission }
- `PATCH /api/agents/:id` — { status: "paused" | "waiting" }
- `DELETE /api/agents/:id`

Les agents et leur journal sont actuellement en mémoire serveur (perdus au redémarrage). PostgreSQL, authentification multi-utilisateur, orchestration réelle, Exa et exécution d'outils nécessitent les migrations et modules dédiés avant mise en production.

## Vérifications
`npm run build` · `npm test` · `npm run typecheck`
