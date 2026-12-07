# Étape 0 — Créer votre dépôt GitHub privé & travailler avec Antigravity

Pour développer **votre propre stratégie en toute autonomie** (et garder vos règles 100 % confidentielles), la première bonne pratique est de copier ce kit dans **votre propre dépôt GitHub privé**, puis de travailler dessus avec **Antigravity** (votre assistant IA de développement).

---

## 1. Créer votre compte & votre dépôt GitHub privé (3 minutes)

1. Si vous n'avez pas encore de compte GitHub, créez-en un gratuitement sur **[github.com/signup](https://github.com/signup)**.
2. Une fois connecté, allez sur **[github.com/new](https://github.com/new)** :
   - **Repository name** : choisissez un nom personnel (ex : `mon-bot-trading-ia`).
   - **Visibilité** : sélectionnez impérativement **🔒 Private** *(très important pour que votre stratégie reste privée !)*.
   - **Ne cochez rien** dans *Add a README*, *.gitignore* ou *license* (le kit contient déjà tout).
3. Cliquez sur **Create repository**.

---

## 2. Copier PetitGateauTrading dans VOTRE dépôt privé (2 minutes)

Sur votre PC (dans PowerShell / Terminal) ou directement dans Google Cloud Shell, exécutez ces commandes en remplaçant `<VOTRE_PSEUDO>` et `<VOTRE_DEPOT>` :

```bash
# 1. Cloner le kit de départ
git clone https://github.com/Grenade-Cloud/PetitGateauTrading.git mon-bot-trading-ia
cd mon-bot-trading-ia

# 2. Pointer 'origin' vers VOTRE dépôt privé (et garder 'upstream' pour d'éventuelles mises à jour)
git remote rename origin upstream
git remote add origin https://github.com/<VOTRE_PSEUDO>/<VOTRE_DEPOT>.git

# 3. Envoyer votre propre copie sur VOTRE GitHub privé
git push -u origin main
```

> 🔒 **Confidentialité garantie** : Désormais, vos `git push` vont **exclusivement** sur votre dépôt privé. Personne d'autre (pas même le créateur du kit) ne peut voir votre code ou votre stratégie.
> Et le fichier `.env` contenant vos clés API est automatiquement bloqué par `.gitignore` : vérifiez toujours `git status` avant de commiter !

---

## 3. Travailler en autonomie avec votre assistant IA de code (Antigravity, Claude Code, Codex, Cursor…)

Une fois votre dépôt privé cloné sur votre ordinateur, vous pouvez développer, backtester, déboguer et faire évoluer votre bot **en discutant simplement en français** avec un assistant IA de développement. **Antigravity** est idéal, mais vous êtes 100 % libre de choisir l'outil qui correspond à **votre IA préférée** :

| Votre IA préférée | Outil de développement recommandé | Points forts |
|-------------------|------------------------------------|--------------|
| **Google Gemini** | **Google Antigravity** *(ou Gemini CLI)* | Agent autonome complet : lit tout le projet, édite `my_strategy.mjs`, lance backtests & tests, prépare vos commits Git |
| **Anthropic Claude** | **Claude Code** *(ou Cursor + Claude)* | Excellent sur le raisonnement financier, la revue de code et l'architecture |
| **OpenAI (ChatGPT)** | **OpenAI Codex** *(ou VS Code + GitHub Copilot)* | Intégration native avec votre compte ChatGPT / GitHub |
| **Multi-IA / Mistral / DeepSeek** | **Cursor**, **Windsurf** ou **VS Code + Cline** | Permet de brancher n'importe quelle clé API (Mistral, DeepSeek, Groq, OpenRouter…) |
| **100 % navigateur (0 installation)** | **ChatGPT / Claude.ai / Gemini / Le Chat** + **Éditeur Cloud Shell** | Aucun logiciel à installer sur votre PC : vous discutez dans le navigateur et collez le code dans Cloud Shell |

### Comment démarrer en 3 clics (exemple avec Antigravity / Cursor / VS Code)
1. Ouvrez **Antigravity** (ou l'outil de votre choix ci-dessus) sur votre ordinateur.
2. Ouvrez le dossier **`mon-bot-trading-ia`** comme **workspace actif** (*File → Open Folder*).
3. Lancez une conversation en lui donnant des objectifs concrets !

### Exemples de prompts efficaces dans votre assistant IA
- **Créer votre première stratégie** :
  > *« Lis `strategy/PROMPT_CREER_MA_STRATEGIE.md` et pose-moi les questions pour que nous concevions ensemble ma stratégie dans `strategy/my_strategy.mjs` ainsi que son backtest dans `backtest/my_strategy_backtest.py`. »*
- **Backtester & diagnostiquer avant déploiement** :
  > *« Lance `backtest/my_strategy_backtest.py`, analyse le Sharpe, le Max Drawdown et le Deflated Sharpe Ratio, et propose-moi 2 améliorations concrètes sans surapprentissage. »*
- **Faire évoluer l'infrastructure technique** :
  > *« Ajoute un nouvel indicateur dans `cloudrun/indicators.mjs`, écris un test dans `cloudrun/selftest.mjs` et vérifie que tout passe avant que je déploie sur Cloud Run. »*
- **Sauvegarder proprement sur votre GitHub privé** :
  > *« Vérifie avec `git status` qu'aucun secret ni `.env` n'est suivi, puis fais un commit propre et un `git push` sur mon dépôt privé. »*

---

## 4. Cycle de travail recommandé (Itérer comme un pro)

```text
  1. Discuter avec Antigravity   ->   Modifier strategy/my_strategy.mjs & backtest/
  2. Backtester sur 5 ans        ->   python3 backtest/my_strategy_backtest.py
  3. Valider les garde-fous      ->   node cloudrun/selftest.mjs
  4. Sauvegarder sur GitHub      ->   git add ... && git commit -m "..." && git push
  5. Mettre à jour Cloud Run     ->   Dans Cloud Shell : git pull && ./scripts/deploy_gcp.sh
```

> 💡 **Récupérer plus tard une amélioration du kit d'origine (optionnel)** :
> Si le dépôt `PetitGateauTrading` reçoit des améliorations techniques, vous pouvez les consulter sans écraser votre stratégie via `git fetch upstream`.

---

✅ **Étape 0 terminée !** Passez à l'[**Étape 1 — Créer son compte Alpaca Paper & ses clés API**](01_ALPACA_COMPTE_ET_CLES.md).
