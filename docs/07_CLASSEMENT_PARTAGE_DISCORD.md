# Étape 7 (optionnelle) — Classement partagé Discord entre amis

Cette option permet à un groupe d'amis qui utilisent `PetitGateauTrading` de comparer automatiquement leurs performances chaque soir dans un salon Discord commun (`#classement`), avec un podium et un graphique comparatif face au S&P 500 et au Nasdaq 100.

## Confidentialité et équité

Le classement suit une règle simple : **aucune clé Alpaca n'est jamais partagée**.

- **Ce que le bot d'un participant envoie à 22h15 (Paris) :** son pseudo, le nom de son bot, ses variations en pourcentages (jour, mois en cours MTD, année YTD, baisse maximale MaxDD), sa courbe du mois en pourcentages et l'état du Kill Switch (`GREEN`, `YELLOW`, `HALT`).
- **Ce qui ne quitte jamais le projet de l'utilisateur :** les clés API Alpaca, les montants en dollars (`$`), la taille du capital de départ, les actions détenues, les ordres passés et le code de `strategy/my_strategy.mjs`.
- **Équité quel que soit le capital :** comme tout est comparé en pourcentages, un compte virtuel à 2 000 $ et un compte à 100 000 $ concourent à armes égales.
- **Participation libre :** tant que `LEADERBOARD_URL` reste vide dans `.env`, rien n'est envoyé. Pour quitter le classement, il suffit de vider cette ligne et de redéployer.

---

## 1. Pour un participant (2 minutes)

Demandez à l'organisateur du groupe deux informations : l'adresse du classement (`LEADERBOARD_URL`) et votre jeton personnel (`LEADERBOARD_TOKEN`).

1. Ajoutez ces 3 lignes à la fin de votre fichier `.env` local :
   ```env
   LEADERBOARD_URL="https://petitgateau-leaderboard-xxxx.a.run.app"
   LEADERBOARD_TOKEN="votre-jeton-personnel"
   LEADERBOARD_NAME="Votre Pseudo"
   ```
2. Relancez le déploiement dans Google Cloud Shell (ou demandez à votre IA) :
   ```bash
   ./scripts/deploy_gcp.sh
   ```
3. Chaque soir à 22h15 (heure de Paris), votre job `audit-discord-us` transmet automatiquement vos pourcentages au classement. À 22h25, le podium et le graphique comparatif apparaissent sur le serveur Discord commun.

---

## 2. Pour l'organisateur (5 minutes, une seule fois)

Un seul membre du groupe héberge le micro-service `cloudrun/leaderboard.mjs` sur son projet Google Cloud (inclus dans le quota gratuit permanent, 0 €/mois).

1. Créez un salon `#classement` sur votre serveur Discord commun puis créez un Webhook sur ce salon.
2. Créez un fichier `.env.leaderboard` à la racine du dépôt (ce fichier correspond à `.env.*` dans `.gitignore`, il ne sera jamais commité sur GitHub) :
   ```env
   GCP_PROJECT_ID="votre-id-projet-gcp"
   GCP_REGION="europe-west1"
   STATE_GCS_BUCKET=""
   LEADERBOARD_TITLE="Classement PetitGateau"
   LEADERBOARD_DISCORD_WEBHOOK="https://discord.com/api/webhooks/..."
   LEADERBOARD_TOKENS="alice:jeton-aleatoire-alice,bob:jeton-aleatoire-bob,antony:jeton-aleatoire-antony"
   LEADERBOARD_PUBLISH_SECRET="un-code-secret-pour-la-publication"
   ```
   Chaque participant possède son propre jeton (`pseudo:jeton`), ce qui évite qu'un participant puisse écraser le score d'un autre.
3. Dans Google Cloud Shell, lancez le déploiement automatique :
   ```bash
   chmod +x scripts/deploy_leaderboard.sh && ./scripts/deploy_leaderboard.sh
   ```
4. Le script affiche l'URL publique du service (`LEADERBOARD_URL`) et crée automatiquement la tâche Cloud Scheduler de **22h25 (heure de Paris)** du lundi au vendredi.
5. Donnez à chaque ami l'URL du service et son jeton individuel.

### Ajouter un nouvel ami plus tard

Ajoutez simplement `,charlie:jeton-aleatoire-charlie` à `LEADERBOARD_TOKENS` dans `.env.leaderboard` puis relancez `./scripts/deploy_leaderboard.sh`. L'historique existant dans Google Cloud Storage (`state/leaderboard_state.json`) est conservé intact.
