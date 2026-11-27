# Cleo

Cleo est une application web mobile-first avec deux espaces : Chat et Agents. Le dépôt contient une première version exécutable, encore en développement.

## Prérequis

- Node.js 22.12+
- npm 10+

## Démarrage local

```bash
npm install
npm run dev
``

- Web : http://localhost:5173
- API : http://localhost:3001

## Configuration

Dans les paramètres de l'interface, ajoutez vos propres clés :
- OpenRouter, Groq ou Gemini pour les conversations et l'exécution des missions.
- Exa uniquement si vous activez explicitement la permission de recherche web sur un agent.

Les clés sont conservées dans le stockage local du navigateur et transmises à l'API pour la requête concernée. Le backend ne les écrit pas volontairement en base ou dans ses journaux. Utilisez uniquement vos propres clés et ne partagez pas votre navigateur.

## Fonctionnalités présentes

- Chat connecté aux API OpenRouter, Groq et Gemini.
- Rendu Markdown assaini et coloration des blocs de code par Highlight.js.
- Historique du chat conservé localement dans le navigateur.
- Création de fiches d'agents et lancement manuel d'une mission via le fournisseur IA sélectionné.
- Permission Exa explicite par agent, désactivée par défaut.
- Résultats et sources Exa visibles après une exécution réussie.
- États et journal d'exécution simples.

## Limites importantes de cette version

- Les agents et leurs journaux sont stockés en mémoire du processus API : ils sont perdus au redémarrage et ne sont pas isolés par compte utilisateur.
- L'exécution d'un agent est une mission unique exécutée par un modèle ; il n'existe pas encore d'orchestrateur qui décompose automatiquement un objectif en plusieurs agents coordonnés.
- Pas encore de streaming du chat, de tâches en arrière-plan durables, de reprise après crash, de PostgreSQL, d'authentification, de gestion multi-utilisateur, de pièces jointes ni d'intégration GitHub permettant aux agents d'écrire du code.
- La pause/reprise d'une mission ne peut pas interrompre une requête déjà en cours.
- Le produit n'est pas prêt pour une exposition publique ou une production multi-utilisateur.

## API actuelle

- `GET /health`
- `POST /api/chat`
- `GET /api/agents`
- `POST /api/agents`
- `POST /api/agents/:id/run`
- `PATCH /api/agents/:id`
- `DELETE /api/agents/:id`

## Vérifications

```bash
npm run build
npm test
npm run typecheck
``

La CI GitHub exécute ces commandes sur les pushes et pull requests. Un résultat vert doit être consulté avant de considérer un commit validé.
