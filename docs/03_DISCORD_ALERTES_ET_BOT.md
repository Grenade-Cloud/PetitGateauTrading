# Étape 3 — Configurer Discord (Alertes & Graphiques HD) + Finnhub *(optionnel)*

Discord sert de **tableau de bord mobile et PC gratuit** pour votre bot :
- **En séance** : alertes immédiates à chaque ordre d'achat/vente, récapitulatif horaire et alertes critiques du Kill Switch.
- **À 22h15 (heure de Paris)** : un rapport complet avec **graphique PNG haute définition** comparant votre courbe au **S&P 500** et au **Nasdaq 100**.

---

## 1. Créer votre serveur Discord privé (2 minutes)

1. Ouvrez **Discord** (application PC, mobile ou navigateur sur [discord.com](https://discord.com)).
2. Dans la colonne de gauche, cliquez sur le bouton **`+`** (*Ajouter un serveur*).
3. Choisissez **Créer le mien** → **Pour mes amis et moi**.
4. Donnez-lui un nom (ex : `🧁 PetitGateau Trading`) et cliquez sur **Créer**.
5. Créez un salon textuel dédié : cliquez sur `+` à côté de *Salons textuels*, nommez-le par exemple **`mon-bot`**.
   *(Astuce : si vous faites tourner plusieurs portefeuilles en parallèle plus tard, créez un salon par portefeuille + un salon `benchmark`.)*

---

## 2. Récupérer l'URL du Webhook Discord (1 minute)

1. Passez la souris sur votre salon `#mon-bot` et cliquez sur la **roue crantée ⚙️** (*Modifier le salon*).
2. Dans le menu de gauche, cliquez sur **Intégrations** → **Webhooks**.
3. Cliquez sur **Nouveau Webhook** (ou *Créer un webhook*).
4. Donnez-lui un nom (ex : `Mon Bot Trading`) et cliquez sur **Copier l'URL du webhook**.
5. L'URL ressemble à :
   ```text
   https://discord.com/api/webhooks/1234567890123456789/AbCdEfGhIjKlMnOpQrStUvWxYz...
   ```
6. Collez cette URL dans votre `.env` à la ligne :
   ```env
   DISCORD_WEBHOOK_URL="https://discord.com/api/webhooks/..."
   ```

> 🔒 **Sécurité** : Quiconque possède l'URL de votre webhook peut poster dans votre salon. Ne la publiez jamais sur GitHub !

---

## 3. *(Optionnel mais recommandé)* Finnhub Free API — Protection Earnings 48h

Pourquoi ? En Bourse US, une entreprise qui publie ses résultats trimestriels (*Earnings*) peut faire `-15 %` ou `+15 %` en une nuit. Avec une clé gratuite **Finnhub**, le bot récupère automatiquement le calendrier des Earnings et **interdit d'acheter une action moins de 48h avant sa publication**.

1. Rendez-vous sur **[finnhub.io/register](https://finnhub.io/register)** et créez un compte gratuit (sans carte bancaire).
2. Dès l'arrivée sur votre tableau de bord, copiez votre **API Key**.
3. Ajoutez-la dans votre `.env` :
   ```env
   FINNHUB_API_KEY="votre_cle_finnhub_ici"
   ```
*(Si vous laissez `FINNHUB_API_KEY` vide, le bot fonctionne normalement sans cette protection.)*

---

## 4. *(Optionnel / Avancé)* Déployer l'assistant Discord interactif (`/ask`, `/brief`, `/status`, `/unlock`)

Ce module facultatif (`cloudrun/discord_qa.mjs`) vous permet de **discuter avec votre bot directement dans Discord** via des commandes slash :
- `/status` : solde en direct, P&L du jour / mois / année, état du Kill Switch.
- `/brief` : briefing complet sur vos positions, les actualités et les bilans SEC.
- `/ask <question>` : poser n'importe quelle question (ex : *"Pourquoi tu n'as pas acheté Nvidia aujourd'hui ?"*).
- `/unlock <profil> <code>` : déverrouiller le Kill Switch après un `HALT`.

### Comment l'activer (uniquement si vous le souhaitez)
1. Allez sur **[discord.com/developers/applications](https://discord.com/developers/applications)** → **New Application** (ex : `PetitGateau Bot`).
2. Dans **General Information**, copiez :
   - **Application ID** → `DISCORD_APP_ID` dans `.env`
   - **Public Key** → `DISCORD_PUBLIC_KEY` dans `.env`
3. Lancez `./scripts/deploy_gcp.sh` (Étape 5) : le script détectera automatiquement vos variables et déploiera le service Cloud Run `bot-discord-qa` en vous affichant son URL (ex : `https://bot-discord-qa-xxxx.europe-west1.run.app`).
4. Retournez dans **Discord Developer Portal → General Information** et collez cette URL dans **Interactions Endpoint URL** → **Save Changes**.
5. Dans **OAuth2 → URL Generator**, cochez `applications.commands`, ouvrez le lien généré pour inviter le bot sur votre serveur, puis enregistrez les 5 commandes slash (`/ask`, `/brief`, `/status`, `/reset`, `/unlock`) via l'API Discord.

> 💡 **Conseil** : Commencez sans cette option ! Les Webhooks (section 2) suffisent largement pour recevoir 100 % des alertes d'ordres et les graphiques PNG HD chaque soir.

---

✅ **Étape 3 terminée !** Passez à l'[**Étape 4 — Définir votre propre stratégie avec votre IA**](04_DEFINIR_SA_STRATEGIE_IA.md).
