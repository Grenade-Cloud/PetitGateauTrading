# Étape 3 : configurer Discord, Finnhub et le classement partagé

Discord sert de tableau de bord gratuit sur PC et mobile. En séance, vous y recevez les alertes à chaque ordre d'achat ou de vente, un récapitulatif horaire et les alertes du Kill Switch. À 22h15 (heure de Paris), le bot publie un rapport quotidien avec un graphique PNG comparant votre courbe au S&P 500 et au Nasdaq 100.

## 1. Créer votre serveur Discord privé (2 minutes)

1. Ouvrez Discord (application PC, mobile ou navigateur sur [discord.com](https://discord.com)).
2. Dans la colonne de gauche, cliquez sur `+` (*Ajouter un serveur*).
3. Choisissez *Créer le mien*, puis *Pour mes amis et moi*.
4. Donnez-lui un nom (par exemple `PetitGateau Trading`) et cliquez sur *Créer*.
5. Créez un salon textuel dédié en cliquant sur `+` à côté de *Salons textuels* (par exemple `mon-bot`). Si vous faites tourner plusieurs portefeuilles en parallèle plus tard, créez un salon par portefeuille et un salon `benchmark`.

## 2. Récupérer l'URL du Webhook Discord (1 minute)

1. Passez la souris sur votre salon `#mon-bot` et cliquez sur la roue crantée (*Modifier le salon*).
2. Dans le menu de gauche, cliquez sur *Intégrations*, puis *Webhooks*.
3. Cliquez sur *Nouveau Webhook* (ou *Créer un webhook*).
4. Donnez-lui un nom (par exemple `Mon Bot Trading`) et cliquez sur *Copier l'URL du webhook*.
5. L'URL ressemble à :
   ```text
   https://discord.com/api/webhooks/1234567890123456789/AbCdEfGhIjKlMnOpQrStUvWxYz...
   ```
6. Collez cette URL dans votre `.env` :
   ```env
   DISCORD_WEBHOOK_URL="https://discord.com/api/webhooks/..."
   ```

> Quiconque possède l'URL de votre webhook peut poster dans votre salon. Ne la publiez jamais sur GitHub.

## 3. Finnhub Free API : protection Earnings 48h (optionnel)

En Bourse US, une entreprise qui publie ses résultats trimestriels (*Earnings*) peut varier de `-15 %` ou `+15 %` en une nuit. Avec une clé gratuite Finnhub, le bot récupère le calendrier des Earnings et bloque tout achat sur une action moins de 48h avant sa publication.

1. Allez sur [finnhub.io/register](https://finnhub.io/register) et créez un compte gratuit (sans carte bancaire).
2. Dès l'arrivée sur votre tableau de bord, copiez votre *API Key*.
3. Ajoutez-la dans votre `.env` :
   ```env
   FINNHUB_API_KEY="votre_cle_finnhub_ici"
   ```

Si vous laissez `FINNHUB_API_KEY` vide, le bot fonctionne normalement sans cette protection.

## 4. Classement partagé Discord entre amis (optionnel)

Si vous souhaitez comparer vos performances en pourcentage avec d'autres participants dans un salon Discord commun, vous pouvez activer l'option directement à l'Étape 3 du Guide Interactif (en choisissant un pseudo) ou suivre le guide détaillé [07_CLASSEMENT_PARTAGE_DISCORD.md](07_CLASSEMENT_PARTAGE_DISCORD.md).

## 5. Assistant Discord interactif (`/ask`, `/brief`, `/status`, `/unlock`) (optionnel)

Le module facultatif `cloudrun/discord_qa.mjs` permet d'interroger votre bot directement dans Discord via des commandes slash :

- `/status` : solde en direct, P&L du jour, du mois et de l'année, état du Kill Switch.
- `/brief` : résumé des positions, actualités et bilans SEC.
- `/ask <question>` : poser une question libre (par exemple : « Pourquoi tu n'as pas acheté Nvidia aujourd'hui ? »).
- `/unlock <profil> <code>` : déverrouiller le Kill Switch après un `HALT`.

### Activer les commandes slash

1. Allez sur [discord.com/developers/applications](https://discord.com/developers/applications) et cliquez sur *New Application* (par exemple `PetitGateau Bot`).
2. Dans *General Information*, copiez *Application ID* dans `DISCORD_APP_ID` et *Public Key* dans `DISCORD_PUBLIC_KEY` dans votre `.env`.
3. Lancez `./scripts/deploy_gcp.sh` (Étape 5) : le script détecte ces variables, déploie le service Cloud Run `bot-discord-qa` et affiche son URL (par exemple `https://bot-discord-qa-xxxx.europe-west1.run.app`).
4. Retournez dans *Discord Developer Portal > General Information*, collez cette URL dans *Interactions Endpoint URL* et cliquez sur *Save Changes*.
5. Dans *OAuth2 > URL Generator*, cochez `applications.commands`, ouvrez le lien généré pour inviter le bot sur votre serveur, puis enregistrez les 5 commandes slash (`/ask`, `/brief`, `/status`, `/reset`, `/unlock`) via l'API Discord.

> Vous pouvez commencer sans cette option : les Webhooks de la section 2 suffisent pour recevoir les alertes d'ordres et les graphiques PNG chaque soir.

Suite : [Étape 4 : définir votre propre stratégie avec votre IA](04_DEFINIR_SA_STRATEGIE_IA.md).
