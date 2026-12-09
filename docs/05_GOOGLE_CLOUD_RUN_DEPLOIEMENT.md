# Étape 5 : déployer gratuitement sur Google Cloud Run

Votre bot tourne sur Google Cloud Run Jobs et Cloud Scheduler. Tout peut se faire depuis Google Cloud Shell dans votre navigateur, sans rien installer sur votre PC.

L'hébergement reste dans les quotas gratuits permanents : le bot consomme environ 15 000 vCPU-secondes par mois sur un quota gratuit de 180 000 vCPU-secondes, et utilise 2 tâches planifiées sur les 3 offertes par Cloud Scheduler.

## 1. Créer votre projet Google Cloud (3 minutes)

1. Allez sur [console.cloud.google.com](https://console.cloud.google.com) et connectez-vous avec votre compte Google.
2. En haut à gauche, ouvrez le sélecteur de projet puis cliquez sur *Nouveau projet*.
3. Donnez un nom simple (par exemple `petitgateau-trading`) et notez l'ID du projet affiché juste en dessous (par exemple `petitgateau-trading-428109`, qui correspond à `GCP_PROJECT_ID`).
4. Cliquez sur *Créer*, puis sélectionnez ce projet dans la barre du haut.

## 2. Activer la facturation et une alerte budget à 1 €

Google demande une carte bancaire pour activer Cloud Run même en restant dans le quota gratuit. Créez tout de suite une alerte budget à 1 € :

1. Dans le menu en haut à gauche, ouvrez *Facturation* (*Billing*) et associez un compte de facturation à votre projet (les nouveaux comptes Google Cloud reçoivent souvent 300 \$ de crédit pendant 90 jours en plus du quota gratuit permanent).
2. Toujours dans *Facturation*, cliquez sur *Budgets et alertes* (*Budgets & alerts*), puis *Créer un budget*.
3. Nommez-le `Alerte 1 EUR Bot Trading`, fixez le montant cible à `1 €` avec des seuils d'alerte à `50 %`, `90 %` et `100 %` (vous recevrez un email dès 0,50 € en cas de dépassement), puis cliquez sur *Terminer*.

## 3. Ouvrir Google Cloud Shell et récupérer le kit (2 minutes)

1. En haut à droite de la console Google Cloud, cliquez sur *Activer Cloud Shell* (`>_`). Un terminal Linux s'ouvre en bas du navigateur avec `git`, `gcloud` et `node` déjà installés.
2. Clonez le dépôt dans Cloud Shell :

```bash
git clone https://github.com/Petit-Gateau/PetitGateauTrading.git
cd PetitGateauTrading
```

> Si vous avez créé votre propre dépôt privé à l'Étape 0, clonez plutôt l'URL de votre dépôt privé.

## 4. Mettre en place votre stratégie et vos clés (`.env`)

### Stratégie

Par défaut, [`strategy/my_strategy.mjs`](../strategy/my_strategy.mjs) est en mode observation (aucun ordre passé). Vous pouvez déployer tout de suite pour vérifier que Cloud Run, Alpaca et Discord fonctionnent, puis remplacer `strategy/my_strategy.mjs` une fois votre stratégie prête à l'Étape 4. Pour l'éditer dans Cloud Shell, cliquez sur *Ouvrir l'éditeur* en haut du terminal ou lancez `nano strategy/my_strategy.mjs`.

### Fichier `.env`

```bash
cp .env.example .env
nano .env
```

Renseignez les champs suivants avec les valeurs récupérées aux Étapes 1, 2 et 3 (ou collez directement le contenu généré par le Guide Interactif) :

- `GCP_PROJECT_ID` : l'ID exact de votre projet Google Cloud
- `ALPACA_API_KEY_ID` et `ALPACA_API_SECRET_KEY` : vos clés Paper (`PK...`)
- `AI_PROVIDER` et la clé de votre IA (`GEMINI_API_KEY`, `GROQ_API_KEY`, `MISTRAL_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`... ou `AI_PROVIDER="none"`)
- `DISCORD_WEBHOOK_URL` : l'URL de votre webhook Discord
- `KILL_SWITCH_RESET_CODE` : un mot de passe personnel
- `FINNHUB_API_KEY` (optionnel)

Dans `nano`, sauvegardez avec `Ctrl + O` puis `Entrée`, et quittez avec `Ctrl + X`.

## 5. Vérifier les connexions avant déploiement

Lancez le script de vérification :

```bash
node scripts/test_local.mjs --ping-discord
```

Il contrôle la validité de `strategy/my_strategy.mjs`, la connexion à votre compte Alpaca Paper (en affichant votre solde), la connexion à votre fournisseur IA et l'envoi d'un message de test dans Discord.

Si tout passe, lancez les tests automatiques :

```bash
node cloudrun/selftest.mjs
```

## 6. Déployer

```bash
chmod +x scripts/deploy_gcp.sh
./scripts/deploy_gcp.sh
```

Si Cloud Shell demande d'autoriser `gcloud`, cliquez sur *Autoriser*. En environ 2 minutes, le script :

1. active les API Google Cloud nécessaires (`Cloud Run`, `Cloud Scheduler`, `Cloud Build`, `Cloud Storage`) ;
2. crée votre bucket privé Google Cloud Storage (`<votre-projet>-trading-state`) pour le Kill Switch, l'univers mensuel et le journal ;
3. construit l'image Docker en lançant les tests automatiques (si un test échoue, le déploiement s'arrête) ;
4. déploie les 2 Cloud Run Jobs : `bot-trading-us` (toutes les 10 minutes en séance US, `*/10 9-15 * * 1-5` heure de New York) et `audit-discord-us` (chaque soir de Bourse à 16h15 New York, soit 22h15 Paris) ;
5. configure le compte de service et les 2 tâches Cloud Scheduler.

## 7. Tester votre bot déployé

### Test 1 : simulation sans passer d'ordre (`DRY_RUN=1`)

```bash
gcloud run jobs execute bot-trading-us \
  --region europe-west1 \
  --update-env-vars "DRY_RUN=1,FORCE_RUN=1" \
  --wait
```

`DRY_RUN=1` et `FORCE_RUN=1` ne s'appliquent qu'à cette exécution manuelle et ne modifient pas le cron.

### Test 2 : recevoir votre premier rapport PNG sur Discord

```bash
gcloud run jobs execute audit-discord-us \
  --region europe-west1 \
  --update-env-vars "FORCE_RUN=1" \
  --wait
```

Votre graphique et votre rapport de portefeuille apparaissent dans votre salon Discord.

## Opérations courantes

### Modifier votre stratégie

Éditez `strategy/my_strategy.mjs` dans Cloud Shell, testez vos changements avec `python3 backtest/my_strategy_backtest.py`, puis relancez `./scripts/deploy_gcp.sh` pour reconstruire et mettre à jour les jobs.

### Voir les logs

```bash
gcloud logging read 'resource.type="cloud_run_job"' --limit=30 --format='value(timestamp,textPayload)'
```

### Mettre le bot en pause sans rien supprimer

```bash
gcloud scheduler jobs pause cron-bot-trading-us --location europe-west1
# Pour le relancer :
gcloud scheduler jobs resume cron-bot-trading-us --location europe-west1
```

### Tout désinstaller

Dans la console Google Cloud, allez dans *IAM et administration > Paramètres > Arrêter le projet* pour supprimer les jobs, crons, images et le bucket en une fois.

Suite : [Étape 6 : FAQ, Kill Switch, sécurité et dépannage](06_FAQ_DEPANNAGE_SECURITE.md).
