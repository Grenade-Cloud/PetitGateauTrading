# 🪪 Fiche d'Identité de Mon Bot (Sans Aucun Secret)

> 🔒 **Règle absolue de sécurité :** n'écrivez **JAMAIS** vos clés API Alpaca, votre clé IA, votre clé Finnhub ni l'URL de votre Webhook Discord dans ce fichier ! Ces secrets restent uniquement dans `.env` (jamais envoyé sur GitHub).

---

## Mon Installation
- **Nom de mon bot :** *(à compléter — ex. Mon Bot Perso)*
- **Mon dépôt GitHub privé :** `https://github.com/<mon-pseudo>/<mon-depot>`
- **Projet Google Cloud (GCP) :** *(ex. mon-bot-trading-123456)*
- **Région Cloud Run :** `europe-west1` *(Belgique)*
- **Fournisseur IA choisi :** *(ex. Google Gemini / Groq / Mistral / Sans IA)*
- **Mode Alpaca :** `Paper Trading` *(argent virtuel, capital de départ au choix — `paper-api.alpaca.markets`)*

## Paramètres de Ma Stratégie Active
- **Version active :** `v0.1` *(Mode observation par défaut)*
- **Univers suivi :** `dynamic_72` *(72 grandes entreprises américaines liquides)*
- **Seuils du Kill Switch :**
  - Alerte jaune (`YELLOW`, taille réduite à 75 %) : `-10 %` sous le plus haut
  - Pause achats (`HALT`) : `-3 %` sur la journée ou `-15 %` sous le plus haut
- **Date de début Paper Trading (objectif 4 semaines) :** *(à compléter après déploiement)*

## Commandes Utiles au Quotidien
- **Ouvrir l'Atelier IA en local :** `node scripts/studio.mjs`
- **Vérifier mon installation avant déploiement :** `node scripts/test_local.mjs --ping-discord`
- **Tester les garde-fous de sécurité :** `node cloudrun/selftest.mjs`
- **Lancer mon backtest 5 ans (ML4T) :** `python3 backtest/my_strategy_backtest.py`
- **Déployer sur Google Cloud Run :** `./scripts/deploy_gcp.sh`
