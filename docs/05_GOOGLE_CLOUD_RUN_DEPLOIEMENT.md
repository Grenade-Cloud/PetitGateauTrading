# Étape 5 — Déployer gratuitement sur Google Cloud Run (de A à Z)

Votre bot tourne sur **Google Cloud Run Jobs + Cloud Scheduler** :
- **Rien à installer sur votre PC** : tout se fait depuis **Google Cloud Shell** dans votre navigateur.
- **0 € / mois** : votre bot consomme environ ~15 000 vCPU-secondes/mois pour un quota gratuit (*Always Free Tier*) de **180 000 vCPU-secondes/mois**, et utilise **2 crons** pour un quota gratuit de **3 crons Cloud Scheduler**.

---

## 1. Créer votre projet Google Cloud (3 minutes)

1. Allez sur **[console.cloud.google.com](https://console.cloud.google.com)** et connectez-vous avec votre compte Google.
2. En haut à gauche, cliquez sur le sélecteur de projet → **Nouveau projet**.
3. Donnez un nom simple (ex : `petitgateau-trading`) et **notez bien l'ID du projet** affiché juste en dessous (ex : `petitgateau-trading-428109` — c'est votre `GCP_PROJECT_ID`).
4. Cliquez sur **Créer**, puis sélectionnez ce nouveau projet dans la barre du haut.

---

## 2. Activer la facturation + Alerte budget à 1 € (indispensable & rassurant)

Google exige une carte bancaire pour activer Cloud Run même si vous restez à **0 €** dans le tier gratuit. Pour dormir sur vos deux oreilles, créez immédiatement une alerte à **1 €** :

1. Dans le menu ☰ en haut à gauche → **Facturation** (*Billing*) → associez un compte de facturation à votre projet.
   *(Astuce : les nouveaux comptes Google Cloud reçoivent souvent 300 \$ de crédit offert pendant 90 jours en plus du tier gratuit permanent.)*
2. Toujours dans **Facturation**, cliquez sur **Budgets et alertes** (*Budgets & alerts*) → **Créer un budget** :
   - Nom : `Alerte 1 EUR Bot Trading`
   - Montant cible : **`1 €`**
   - Seuils d'alerte : `50 %`, `90 %`, `100 %` (vous recevrez un email dès 0,50 € si jamais quelque chose dépassait le gratuit).
   - Cliquez sur **Terminer**.

---

## 3. Ouvrir Google Cloud Shell & récupérer le kit (2 minutes)

1. En haut à droite de la console Google Cloud, cliquez sur l'icône **Activer Cloud Shell** (`>_`).
   Un terminal Linux s'ouvre en bas de votre navigateur (avec `git`, `gcloud` et `node` déjà installés !).
2. Exécutez dans Cloud Shell :

```bash
git clone https://github.com/Grenade-Cloud/PetitGateauTrading.git
cd PetitGateauTrading
```

> 💡 **Astuce** : Si vous préférez conserver votre stratégie personnalisée sur votre propre compte GitHub, faites d'abord un **Fork** du dépôt sur GitHub (en dépôt privé si vous le souhaitez) puis clonez **votre** fork !

---

## 4. Mettre en place votre stratégie et vos clés (`.env`)

### 4.1 Mettre en place votre stratégie (ou tester en mode observation)
Par défaut, [`strategy/my_strategy.mjs`](../strategy/my_strategy.mjs) est en **mode observation** (0 ordre passé) : vous pouvez très bien déployer tout de suite pour vérifier que l'infrastructure, Alpaca et Discord fonctionnent, puis remplacer `strategy/my_strategy.mjs` dès que vous avez créé votre stratégie avec votre IA (Étape 4) !
- Pour éditer votre stratégie dans Cloud Shell : cliquez sur **Ouvrir l'éditeur** en haut du terminal, ou lancez `nano strategy/my_strategy.mjs`.

### 4.2 Remplir votre fichier `.env` (jamais envoyé sur GitHub !)
```bash
cp .env.example .env
nano .env
```

Remplissez les champs suivants avec les clés récupérées aux Étapes 1, 2 et 3 :
- `GCP_PROJECT_ID` : l'ID exact de votre projet Google Cloud
- `ALPACA_API_KEY_ID` et `ALPACA_API_SECRET_KEY` : vos clés Paper (`PK...`)
- `AI_PROVIDER` + la clé de votre IA (`GEMINI_API_KEY`, `GROQ_API_KEY`, `MISTRAL_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`… ou `AI_PROVIDER="none"`)
- `DISCORD_WEBHOOK_URL` : l'URL de votre webhook Discord
- `KILL_SWITCH_RESET_CODE` : inventez un mot de passe secret personnel
- *(Optionnel)* `FINNHUB_API_KEY`

Dans `nano`, sauvegardez avec **`Ctrl + O`** → **`Entrée`**, puis quittez avec **`Ctrl + X`**.

---

## 5. Check-up pré-vol (vérifier toutes les connexions en 5 secondes)

Avant de déployer, lancez le script de vérification :

```bash
node scripts/test_local.mjs --ping-discord
```

Il vérifie automatiquement :
1. ✅ Validité de `strategy/my_strategy.mjs`
2. ✅ Connexion à votre compte Alpaca Paper (affiche votre solde `$100,000.00`)
3. ✅ Connexion à votre fournisseur d'IA
4. ✅ Envoi d'un message de bienvenue dans votre salon Discord !

Si les 4 voyants sont verts, vous pouvez lancer les tests automatiques :
```bash
node cloudrun/selftest.mjs
```

---

## 6. Déployer en 1 seule commande !

```bash
chmod +x scripts/deploy_gcp.sh
./scripts/deploy_gcp.sh
```

*(Si Cloud Shell vous demande d'autoriser `gcloud`, cliquez sur **Autoriser**.)*

Le script fait automatiquement tout le travail (~2 minutes) :
1. Active les API Google Cloud nécessaires (`Cloud Run`, `Cloud Scheduler`, `Cloud Build`, `Cloud Storage`).
2. Crée votre bucket privé Google Cloud Storage (`<votre-projet>-trading-state`) pour mémoriser le Kill Switch, l'univers mensuel et le journal.
3. Construit l'image Docker **en exécutant la suite de tests automatiques** (si un test échoue, le déploiement s'arrête proprement).
4. Déploie les 2 Cloud Run Jobs :
   - **`bot-trading-us`** : tourne toutes les 10 minutes en séance US (`*/10 9-15 * * 1-5`, heure de New York).
   - **`audit-discord-us`** : tourne chaque soir de Bourse à 16h15 New York (`22h15` heure de Paris).
5. Configure automatiquement le compte de service et les 2 tâches **Cloud Scheduler** gratuites !

---

## 7. Tester immédiatement votre bot déployé

### Test 1 — Simulation complète sans passer d'ordre (`DRY_RUN=1`)
```bash
gcloud run jobs execute bot-trading-us \
  --region europe-west1 \
  --update-env-vars "DRY_RUN=1,FORCE_RUN=1" \
  --wait
```
*(Note : `DRY_RUN=1` et `FORCE_RUN=1` ne s'appliquent qu'à cette exécution manuelle et ne modifient pas le cron.)*

### Test 2 — Recevoir votre premier rapport PNG HD sur Discord
```bash
gcloud run jobs execute audit-discord-us \
  --region europe-west1 \
  --update-env-vars "FORCE_RUN=1" \
  --wait
```
Regardez votre salon Discord : votre graphique HD et votre rapport de portefeuille viennent d'arriver ! 🎉

---

## 🔄 Opérations courantes au quotidien

### Modifier votre stratégie plus tard
1. Éditez `strategy/my_strategy.mjs` dans Cloud Shell (et testez votre logique avec `python3 backtest/my_strategy_backtest.py`).
2. Relancez simplement `./scripts/deploy_gcp.sh` : le script re-teste et met à jour vos jobs automatiquement !

### Voir les logs en direct
```bash
gcloud logging read 'resource.type="cloud_run_job"' --limit=30 --format='value(timestamp,textPayload)'
```

### Mettre le bot en pause (sans rien supprimer)
```bash
gcloud scheduler jobs pause cron-bot-trading-us --location europe-west1
# Pour le relancer :
gcloud scheduler jobs resume cron-bot-trading-us --location europe-west1
```

### Tout désinstaller proprement
Dans la console Google Cloud → **IAM et administration → Paramètres → Arrêter le projet** (supprime en 1 clic les jobs, crons, images et bucket).

---

✅ **Félicitations, votre bot est en ligne !** Consultez l'[**Étape 6 — FAQ, Kill Switch, Sécurité & Dépannage**](06_FAQ_DEPANNAGE_SECURITE.md) en cas de besoin.
