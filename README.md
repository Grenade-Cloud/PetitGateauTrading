# PetitGateauTrading

Un kit pour concevoir votre propre stratégie boursière avec l'IA de votre choix (ChatGPT, Claude, Gemini, Mistral, Groq...), la tester sur 5 ans d'historique, puis la faire tourner gratuitement sur Alpaca Paper Trading et Google Cloud Run.

Par défaut, le dépôt est livré en feuille blanche : le bot reste en mode observation et ne passe aucun ordre tant que vous n'avez pas défini vos propres règles dans [`strategy/my_strategy.mjs`](strategy/my_strategy.mjs).

[Ouvrir le Guide Interactif en ligne](https://petit-gateau.github.io/PetitGateauTrading/) (captures d'écran, checklist, Atelier IA en direct, générateur `.env` et inscription au classement Discord ; également ouvrable en local via [`Guide_Interactif_PetitGateauTrading.html`](Guide_Interactif_PetitGateauTrading.html)).

> Argent virtuel uniquement : ce projet est prévu pour l'apprentissage et l'expérimentation en mode Paper Trading (100 000 $ virtuels par défaut sur Alpaca). Il ne constitue pas un conseil en investissement.

## Parcours pas à pas (environ 30 minutes)

Tout peut se faire depuis le navigateur via le [Guide Interactif](https://petit-gateau.github.io/PetitGateauTrading/) et Google Cloud Shell, sans rien installer sur votre machine. Les fiches Markdown ci-dessous reprennent chaque étape en détail :

| Étape | Contenu | Fiche détaillée | Durée |
|-------|---------|-----------------|-------|
| 0 | Créer son dépôt GitHub privé et choisir son outil IA (Antigravity, Claude Code, Cursor, Codex ou navigateur) | [`00_GITHUB_PRIVE_ET_ANTIGRAVITY.md`](docs/00_GITHUB_PRIVE_ET_ANTIGRAVITY.md) | 5 min |
| 1 | Ouvrir un compte Alpaca Paper Trading et récupérer ses clés API | [`01_ALPACA_COMPTE_ET_CLES.md`](docs/01_ALPACA_COMPTE_ET_CLES.md) | 5 min |
| 2 | Choisir son modèle IA et obtenir sa clé API (Gemini, Groq, Mistral, OpenAI, Claude, OpenRouter, DeepSeek ou mode `none`) | [`02_CLES_API_IA.md`](docs/02_CLES_API_IA.md) | 5 min |
| 3 | Configurer Discord, Finnhub et, au choix, le classement partagé entre amis | [`03_DISCORD_ALERTES_ET_BOT.md`](docs/03_DISCORD_ALERTES_ET_BOT.md) · [`07_CLASSEMENT_PARTAGE_DISCORD.md`](docs/07_CLASSEMENT_PARTAGE_DISCORD.md) | 4 min |
| 4 | Concevoir et backtester sa stratégie sur 5 ans avec son IA | [`04_DEFINIR_SA_STRATEGIE_IA.md`](docs/04_DEFINIR_SA_STRATEGIE_IA.md) | 10 min |
| 5 | Générer son fichier `.env` et déployer sur Google Cloud Run + Cloud Scheduler | [`05_GOOGLE_CLOUD_RUN_DEPLOIEMENT.md`](docs/05_GOOGLE_CLOUD_RUN_DEPLOIEMENT.md) | 10 min |
| 6 | Kill Switch, maintenance, dépannage et règles de sécurité | [`06_FAQ_DEPANNAGE_SECURITE.md`](docs/06_FAQ_DEPANNAGE_SECURITE.md) | Référence |

## Ce que contient le kit

Le dépôt fournit les données de marché via Alpaca (~270 séances journalières consolidées SIP ajustées des splits avec repli IEX, prix temps réel IEX et calendrier NYSE/NASDAQ), un univers mensuel dynamique de 72 grandes capitalisations US liquides (remplaçable par votre propre liste), 8 baromètres macro (`SPY`, `QQQ`, `IWM`, `VIXY`, `TLT`, `HYG`, `SMH`, `GLD`) et la largeur de marché.

Pour l'analyse fondamentale et l'actualité, il récupère les bilans SEC EDGAR XBRL (10-K/10-Q : croissance CA/EPS, marges, FCF, dette), les news Benzinga sur 36 h filtrées contre l'injection de prompt, ainsi que le calendrier des résultats sur 14 jours via Finnhub.

Côté calcul et IA, vous disposez d'une boîte à outils d'indicateurs (`SMA`, `EMA`, `RSI`, `ATR`, volatilité annualisée, momentum multi-horizons, `RS Rating 1-99`, Beta/Alpha, Donchian, OBV) et d'un adaptateur compatible avec 7 fournisseurs IA ou le mode `none` (0 €, sans IA). Un moteur de backtest Python 3 sans dépendance externe permet de tester votre stratégie sur 5 ans sans biais d'anticipation, avec 16 bps de frais aller-retour et les diagnostics ML4T (CAGR, Sharpe, Sortino, MaxDD, VaR/CVaR, Alpha/Beta, régimes de volatilité, PSR, DSR, CSCV/PBO).

Enfin, les garde-fous imposent un fonctionnement 100 % cash (aucun levier, aucune marge, aucune vente à découvert), des ordres d'achat Limit (+0,30 %), une vérification des données avant chaque ordre, un Kill Switch persistant sur Google Cloud Storage et des tests automatiques bloquants au build Docker. Sur Discord, vous recevez les alertes d'ordres en temps réel, un rapport quotidien à 22h15 (heure de Paris) avec graphique PNG comparé au S&P 500 et au Nasdaq 100, et en option un bot interactif (`/ask`, `/status`, `/unlock`) ainsi qu'un classement partagé entre amis.

## Architecture

L'ensemble tourne dans les quotas gratuits de Google Cloud Run, Cloud Scheduler et Cloud Storage :

```mermaid
flowchart LR
    A["Vous + votre IA<br/>(ChatGPT / Claude / Gemini)"] -->|"Code & backtest"| B["strategy/my_strategy.mjs<br/>+ backtest/"]
    B --> C["Google Cloud Run<br/>(bot.mjs & audit.mjs)"]
    S["Cloud Scheduler<br/>(toutes les 10 min US + 22h15 Paris)"] --> C
    C <-->|"Prix SIP/IEX, News & Ordres Paper"| D["Alpaca Markets"]
    C <-->|"Bilans 10-K/10-Q & Earnings"| H["SEC EDGAR + Finnhub"]
    C <-->|"Décision & Analyse (optionnel)"| E["API IA au choix"]
    C <-->|"États & Kill Switch"| F["Google Cloud Storage"]
    C -->|"Alertes & rapports PNG"| G["Discord"]
```

## Structure du dépôt

```text
PetitGateauTrading/
├── README.md                                # Ce fichier
├── index.html                               # Redirection GitHub Pages vers le guide interactif
├── Guide_Interactif_PetitGateauTrading.html # Guide interactif autonome + Atelier IA + générateur .env
├── AGENTS.md                                # Protocole pour assistants IA (ML4T et suivi de projet)
├── .env.example                             # Modèle de variables d'environnement (ne jamais commiter .env)
├── Dockerfile                               # Image Node 22 avec exécution de selftest.mjs au build
├── strategy/
│   ├── my_strategy.mjs                      # Votre stratégie (mode observation par défaut)
│   ├── PROMPT_CREER_MA_STRATEGIE.md         # Prompt en 4 phases pour une IA externe
│   └── GUIDE_CONCEPTION_QUANT.md            # Repères de conception et règles ML4T
├── backtest/
│   ├── README.md                            # Mode d'emploi du backtest 5 ans
│   ├── engine.py                            # Téléchargement Alpaca SIP et simulation no-look-ahead
│   ├── ml4t_diagnostics.py                  # Calcul des métriques statistiques et de surapprentissage
│   └── my_strategy_backtest.py              # Canevas à adapter à votre stratégie
├── cloudrun/
│   ├── bot.mjs                              # Orchestrateur de trading et passage d'ordres Alpaca
│   ├── audit.mjs                            # Rapport quotidien Discord et envoi opt-in au classement
│   ├── leaderboard.mjs                      # (Optionnel) Service Cloud Run du classement partagé
│   ├── discord_qa.mjs                       # (Optionnel) Bot Discord /ask, /status, /unlock
│   ├── indicators.mjs                       # Indicateurs techniques et statistiques
│   ├── llm_provider.mjs                     # Adaptateur multi-IA (7 fournisseurs + mode none)
│   ├── strategy_runtime.mjs                 # Chargement sécurisé de my_strategy.mjs
│   ├── risk_guard.mjs                       # Data Guard, Kill Switch et filtre anti-prompt injection
│   ├── universe_manager.mjs                 # Univers mensuel dynamique de 72 actions US
│   ├── data_enrichment.mjs                  # Alpaca News, SEC EDGAR, Finnhub et GCS
│   ├── company_names.mjs                    # Noms complets des sociétés et mise en forme Discord
│   └── selftest.mjs                         # Tests automatiques de non-régression
├── scripts/
│   ├── studio.mjs                           # Serveur local pour l'Atelier IA (chat, sauvegarde, tests, backtest)
│   ├── test_local.mjs                       # Vérification locale (stratégie, Alpaca, IA, Discord)
│   ├── deploy_gcp.sh                        # Déploiement Cloud Run + Scheduler dans Cloud Shell
│   └── deploy_leaderboard.sh                # (Optionnel) Déploiement du service de classement
└── docs/
    ├── 00_GITHUB_PRIVE_ET_ANTIGRAVITY.md … 07_CLASSEMENT_PARTAGE_DISCORD.md
    ├── images/                              # Captures d'écran utilisées dans les guides
    └── project_notes/                       # Carnet de bord (décisions, bugs, suivi)
```
