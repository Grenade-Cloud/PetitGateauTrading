# 🧁 PetitGateauTrading — Kit Clé en Main de Trading Quantitatif & IA

Bienvenue sur **PetitGateauTrading** !
Ce dépôt met à votre disposition **toute l'infrastructure professionnelle, les sources de données, les garde-fous et le moteur de backtest** pour concevoir **votre propre stratégie boursière avec votre IA préférée** (ChatGPT, Claude, Gemini, Mistral, Groq…) et la faire tourner gratuitement sur **Alpaca Paper Trading** et **Google Cloud Run**.

> 🚀 **Démarrez encore plus facilement :**
> - 🖥️ **Page interactive tout-en-un** (double-cliquez dessus dans votre navigateur : checklist, générateur `.env`, créateur de prompt IA & liens directs) : **[`Guide_Interactif_PetitGateauTrading.html`](Guide_Interactif_PetitGateauTrading.html)**
> - 📄 **Tutoriel illustré en PDF** (avec liens cliquables, prêt à imprimer ou partager) : **[`Guide_Demarrage_PetitGateauTrading.pdf`](Guide_Demarrage_PetitGateauTrading.pdf)**

> 🎯 **Zéro stratégie imposée** : ce kit est volontairement livré en **canevas vierge** (mode observation : 0 ordre passé par défaut). C'est **vous**, accompagné de votre IA, qui inventez, backtestez et déployez **votre propre stratégie** !

> ⚠️ **Avertissement important** : Projet fourni à des fins **éducatives et expérimentales** en mode **Paper Trading (100 % argent virtuel)**. Ceci ne constitue pas un conseil en investissement financier.

---

## 🧰 Toutes les ressources incluses dans le kit

| Catégorie | Ce qui est prêt à l'emploi pour votre stratégie |
|-----------|------------------------------------------------|
| **Données Marché (Alpaca)** | ~270 séances historiques journalières consolidées SIP (ajustées splits, fallback IEX) + prix temps réel IEX + horloge officielle NYSE/NASDAQ |
| **Univers & Macro** | Univers dynamique mensuel de 72 grandes capitalisations US liquides (ou votre propre liste de tickers) + 8 baromètres macro (`SPY`, `QQQ`, `IWM`, `VIXY`, `TLT`, `HYG`, `SMH`, `GLD`) + Breadth marché |
| **Données Fondamentales & News** | **SEC EDGAR XBRL** (bilans officiels 10-K/10-Q : croissance CA/EPS, marges, FCF, dette), **Alpaca Benzinga News** (36h, assainies anti-prompt injection), **Finnhub Free** (calendrier Earnings 14j, surprises EPS, consensus) |
| **Boîte à outils Quant (`indicators.mjs`)** | `SMA`, `EMA`, `RSI`, `ATR`, volatilité annualisée, momentum multi-horizons, Relative Strength (`RS Rating 1-99`), Beta/Alpha, Donchian, OBV |
| **Adaptateur Multi-IA (`llm_provider.mjs`)** | Compatible **Google Gemini, Groq, Mistral AI, OpenAI (ChatGPT), Anthropic (Claude), OpenRouter, DeepSeek / OpenAI-compatible**, ou **mode `none` (0 € / 0 IA)** |
| **Moteur de Backtest 5 ans (`backtest/`)** | Simulateur Python 3 (0 dépendance externe) sans biais d'anticipation (*No Look-Ahead*), frais réalistes 16 bps A/R + diagnostics **ML4T** (CAGR, Sharpe, Sortino, MaxDD, VaR/CVaR, Alpha/Beta, régimes de volatilité, PSR, DSR, CSCV/PBO) |
| **Garde-fous durs (`risk_guard.mjs`)** | **100 % Cash-Only** (0 % levier, 0 % marge, 0 % Short), ordres d'achat Limit (+0,30 %), **Data Guard** pré-trade, **Kill Switch** automatique persistant sur GCS, tests automatiques bloquants au build Docker |
| **Suivi Discord HD (`audit.mjs`)** | Alertes d'ordres en temps réel + rapport quotidien à 22h15 (Paris) avec **graphique PNG haute définition** vs S&P 500 & Nasdaq 100 (+ bot interactif `/ask`, `/status`, `/unlock` en option) |

---

## 🏗️ Architecture (100 % hébergeable à 0 €/mois)

```mermaid
flowchart LR
    A["🧠 Vous + Votre IA<br/>(ChatGPT / Claude / Gemini)"] -->|"Code & backteste"| B["📄 strategy/my_strategy.mjs<br/>+ backtest/"]
    B --> C["☁️ Google Cloud Run<br/>(bot.mjs & audit.mjs)"]
    S["⏰ Cloud Scheduler<br/>(Toutes les 10 min US + 22h15 Paris)"] --> C
    C <-->|"Prix SIP/IEX, News & Ordres Paper"| D["🦙 Alpaca Markets"]
    C <-->|"Bilans 10-K/10-Q & Earnings"| H["🏛️ SEC EDGAR + Finnhub"]
    C <-->|"Décision & Analyse (optionnel)"| E["🤖 API IA au choix"]
    C <-->|"États & Kill Switch"| F["🪣 Google Cloud Storage"]
    C -->|"Alertes + Graphiques PNG HD"| G["💬 Votre serveur Discord"]
```

---

## 🗺️ Tutoriel complet de A à Z (~30 minutes)

Rien à installer sur votre ordinateur — tout peut se faire depuis votre navigateur via **Google Cloud Shell** :

| Étape | Guide détaillé | Temps |
|-------|----------------|-------|
| 🖥️ | [**Assistant Interactif HTML tout-en-un**](Guide_Interactif_PetitGateauTrading.html) *(checklist + générateur `.env` + prompt IA)* | Interactif |
| 📄 | [**Guide complet illustré en PDF**](Guide_Demarrage_PetitGateauTrading.pdf) *(liens cliquables)* | Lecture |
| **0** | 🐙 [**Créer son dépôt GitHub privé & travailler sur Antigravity**](docs/00_GITHUB_PRIVE_ET_ANTIGRAVITY.md) | 5 min |
| **1** | 🦙 [**Créer son compte Alpaca Paper & ses clés API**](docs/01_ALPACA_COMPTE_ET_CLES.md) | 5 min |
| **2** | 🤖 [**Obtenir sa clé API selon l'IA choisie** *(Gemini, Groq, Mistral, OpenAI, Claude…)*](docs/02_CLES_API_IA.md) | 5 min |
| **3** | 💬 [**Créer son serveur Discord & son Webhook** *(+ Finnhub optionnel)*](docs/03_DISCORD_ALERTES_ET_BOT.md) | 4 min |
| **4** | 🧠 [**Concevoir & backtester VOTRE stratégie avec votre IA**](docs/04_DEFINIR_SA_STRATEGIE_IA.md) | 10 min |
| **5** | ☁️ [**Déployer gratuitement sur Google Cloud Run + Scheduler**](docs/05_GOOGLE_CLOUD_RUN_DEPLOIEMENT.md) | 10 min |
| **6** | 🛡️ [**FAQ, Kill Switch, Sécurité & Dépannage**](docs/06_FAQ_DEPANNAGE_SECURITE.md) | Référence |
| **7** | 🏆 [**(Optionnel) Classement partagé Discord entre amis**](docs/07_CLASSEMENT_PARTAGE_DISCORD.md) | 5 min |

---

## 📁 Structure du dépôt

```text
PetitGateauTrading/
├── README.md                                  # Vue d'ensemble
├── AGENTS.md                                  # 🧠 Protocole IA, ML4T & mémoire projet automatique
├── Guide_Interactif_PetitGateauTrading.html   # ⭐ Assistant interactif tout-en-un + Atelier IA en direct
├── Guide_Demarrage_PetitGateauTrading.pdf     # ⭐ Tutoriel illustré complet de A à Z (PDF cliquable)
├── .env.example                               # Modèle des clés API (à copier en .env, JAMAIS commité)
├── Dockerfile                                 # Image Node 22 + tests automatiques bloquants au build
├── docs/
│   ├── 00_GITHUB_PRIVE_ET_ANTIGRAVITY.md … 06 # Guides détaillés Étapes 0 à 6
│   └── project_notes/                         # 📓 Carnet de bord vivant sur GitHub (décisions, versions, leçons)
├── strategy/
│   ├── my_strategy.mjs                        # ⭐ VOTRE stratégie (canevas vierge par défaut)
│   ├── PROMPT_CREER_MA_STRATEGIE.md           # ⭐ Prompt 4 phases à coller dans votre IA externe
│   └── GUIDE_CONCEPTION_QUANT.md              # 🧭 Grandes lignes d'inspiration & leçons ML4T
├── backtest/
│   ├── README.md                              # Mode d'emploi du backtest 5 ans
│   ├── engine.py                              # Téléchargement Alpaca SIP + simulateur No-Look-Ahead
│   ├── ml4t_diagnostics.py                    # Diagnostics statistiques (Sharpe, DSR, PBO, régimes...)
│   └── my_strategy_backtest.py                # Canevas vierge pour backtester votre stratégie
├── cloudrun/
│   ├── bot.mjs                                # Orchestrateur agnostique + garde-fous + exécution Alpaca
│   ├── audit.mjs                              # Rapport quotidien PNG HD Discord + push classement opt-in
│   ├── leaderboard.mjs                        # (Optionnel) Service Cloud Run de classement partagé entre amis
│   ├── discord_qa.mjs                         # (Optionnel) Bot Discord interactif /ask /status /unlock
│   ├── indicators.mjs                         # Boîte à outils mathématique (SMA, EMA, RSI, ATR, Vol, RS...)
│   ├── llm_provider.mjs                       # Adaptateur Multi-IA (7 fournisseurs + mode none)
│   ├── strategy_runtime.mjs                   # Chargeur & verrous de sécurité pour my_strategy.mjs
│   ├── risk_guard.mjs                         # Data Guard + Kill Switch + Anti-Prompt Injection
│   ├── universe_manager.mjs                   # Sélection mensuelle dynamique 72 actions US
│   ├── data_enrichment.mjs                    # Alpaca News + SEC EDGAR + Finnhub + GCS
│   ├── company_names.mjs                      # Référentiel noms complets + formatage ANSI Discord
│   └── selftest.mjs                           # Suite de tests automatiques de non-régression
├── scripts/
│   ├── studio.mjs                             # ⭐ Atelier IA Local (chat 0-CORS + sauvegarde + selftest + backtest)
│   ├── test_local.mjs                         # Check-up pré-vol (stratégie + Alpaca + IA + Discord)
│   ├── deploy_gcp.sh                          # Déploiement automatisé en 1 commande dans Cloud Shell
│   └── deploy_leaderboard.sh                  # (Optionnel) Déploiement du serveur classement partagé Discord
└── docs/                                      # Guides détaillés Étapes 1 à 6
```

Prêt ? Commencez par la **[Page Interactive](Guide_Interactif_PetitGateauTrading.html)**, le **[Guide PDF](Guide_Demarrage_PetitGateauTrading.pdf)** ou l'[**Étape 0 — Dépôt GitHub privé & Antigravity**](docs/00_GITHUB_PRIVE_ET_ANTIGRAVITY.md) ! 🚀
