# Étape 0 : créer votre dépôt GitHub privé et choisir votre outil IA

Pour développer votre stratégie sans la rendre publique, commencez par copier ce kit dans votre propre dépôt GitHub privé, puis choisissez l'outil IA avec lequel vous souhaitez travailler.

## 1. Créer votre compte et votre dépôt GitHub privé (3 minutes)

1. Si vous n'avez pas encore de compte GitHub, créez-en un gratuitement sur [github.com/signup](https://github.com/signup).
2. Connectez-vous puis allez sur [github.com/new](https://github.com/new).
3. Choisissez un nom dans *Repository name* (par exemple `mon-bot-trading-ia`).
4. Sélectionnez *Private* comme visibilité pour que votre stratégie reste privée.
5. Laissez décochées les options *Add a README*, *.gitignore* et *license*, car le dépôt contient déjà ces fichiers.
6. Cliquez sur *Create repository*.

## 2. Copier PetitGateauTrading dans votre dépôt privé (2 minutes)

Sur votre ordinateur (PowerShell ou Terminal) ou dans Google Cloud Shell, lancez ces commandes en remplaçant `<VOTRE_PSEUDO>` et `<VOTRE_DEPOT>` :

```bash
# 1. Cloner le kit de départ
git clone https://github.com/Petit-Gateau/PetitGateauTrading.git mon-bot-trading-ia
cd mon-bot-trading-ia

# 2. Pointer 'origin' vers VOTRE dépôt privé (et garder 'upstream' pour d'éventuelles mises à jour)
git remote rename origin upstream
git remote add origin https://github.com/<VOTRE_PSEUDO>/<VOTRE_DEPOT>.git

# 3. Envoyer votre propre copie sur VOTRE GitHub privé
git push -u origin main
```

> Vos `git push` partent désormais uniquement vers votre dépôt privé. Le fichier `.env` contenant vos clés API est ignoré par `.gitignore`, mais vérifiez toujours `git status` avant de commiter.

## 3. Choisir votre assistant IA (Antigravity, Claude Code, Codex, Cursor ou navigateur)

Une fois votre dépôt cloné, vous pouvez développer, backtester et déboguer votre bot en discutant en français avec un assistant IA. Choisissez l'outil qui correspond à votre IA habituelle :

| Votre IA | Outil recommandé | Usage principal |
|----------|------------------|-----------------|
| Google Gemini | Google Antigravity (ou Gemini CLI) | Lit tout le projet, édite `my_strategy.mjs`, lance backtests et tests, prépare les commits Git |
| Anthropic Claude | Claude Code (ou Cursor + Claude) | Raisonnement financier, revue de code et architecture |
| OpenAI (ChatGPT) | OpenAI Codex (ou VS Code + GitHub Copilot) | Intégration directe avec votre compte ChatGPT ou GitHub |
| Multi-IA / Mistral / DeepSeek | Cursor, Windsurf ou VS Code + Cline | Permet de brancher n'importe quelle clé API (Mistral, DeepSeek, Groq, OpenRouter...) |
| Navigateur uniquement (sans installation) | ChatGPT / Claude.ai / Gemini / Le Chat + Éditeur Cloud Shell | Aucun logiciel à installer sur votre PC : vous discutez dans le navigateur et collez le code dans Cloud Shell |

### Démarrer dans Antigravity, Cursor ou VS Code

1. Ouvrez l'outil choisi sur votre ordinateur.
2. Ouvrez le dossier `mon-bot-trading-ia` comme workspace actif (*File > Open Folder*).
3. Lancez une conversation avec un objectif précis.

### Exemples de demandes utiles

- Créer votre première stratégie :
  > « Lis `strategy/PROMPT_CREER_MA_STRATEGIE.md` et pose-moi les questions pour que nous concevions ensemble ma stratégie dans `strategy/my_strategy.mjs` ainsi que son backtest dans `backtest/my_strategy_backtest.py`. »
- Backtester avant déploiement :
  > « Lance `backtest/my_strategy_backtest.py`, analyse le Sharpe, le Max Drawdown et le Deflated Sharpe Ratio, et propose-moi 2 améliorations concrètes sans surapprentissage. »
- Ajouter un indicateur ou une règle technique :
  > « Ajoute un nouvel indicateur dans `cloudrun/indicators.mjs`, écris un test dans `cloudrun/selftest.mjs` et vérifie que tout passe avant que je déploie sur Cloud Run. »
- Sauvegarder sur votre GitHub privé :
  > « Vérifie avec `git status` qu'aucun secret ni `.env` n'est suivi, puis fais un commit propre et un `git push` sur mon dépôt privé. »

## 4. Cycle de travail habituel

```text
  1. Discuter avec votre IA      ->   Modifier strategy/my_strategy.mjs & backtest/
  2. Backtester sur 5 ans        ->   python3 backtest/my_strategy_backtest.py
  3. Valider les garde-fous      ->   node cloudrun/selftest.mjs
  4. Sauvegarder sur GitHub      ->   git add ... && git commit -m "..." && git push
  5. Mettre à jour Cloud Run     ->   Dans Cloud Shell : git pull && ./scripts/deploy_gcp.sh
```

> Si le dépôt d'origine `PetitGateauTrading` reçoit des améliorations techniques, vous pourrez les consulter sans écraser votre stratégie avec `git fetch upstream`.

Suite : [Étape 1 : créer son compte Alpaca Paper et ses clés API](01_ALPACA_COMPTE_ET_CLES.md).
