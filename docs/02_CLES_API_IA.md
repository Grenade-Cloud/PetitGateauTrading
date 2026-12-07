# Étape 2 — Obtenir sa clé API selon l'IA choisie

**PetitGateauTrading** est 100 % agnostique : vous choisissez **une seule IA** parmi celles ci-dessous (ou même **aucune IA** pour un bot 100 % mathématique gratuit).

Le bot peut utiliser l'IA de deux façons :
1. **En séance *(si vous choisissez de l'appeler dans `strategy/my_strategy.mjs` via `ctx.ai`)* ** : analyser les indicateurs, les bilans SEC EDGAR, les résultats (Earnings) et les actualités Benzinga selon vos propres règles.
2. **À la clôture (22h15 Paris)** : rédiger le commentaire quotidien de gestion dans votre salon Discord.

> 💡 **Protection automatique** : Si votre quota gratuit est atteint ou si l'API de votre IA subit une panne, `ctx.ai` renvoie proprement `{ ok: false }` afin que votre stratégie puisse basculer sur votre logique mathématique de secours sans jamais planter !

---

## 📊 Tableau comparatif rapide

| Fournisseur | Coût estimé / mois | Difficulté | Variable `.env` | Modèle par défaut |
|-------------|-------------------|------------|-----------------|-------------------|
| ⭐ **Google Gemini** *(Recommandé)* | **0 €** *(tier gratuit)* | Très facile (2 min) | `GEMINI_API_KEY` | `gemini-2.5-flash` |
| ⚡ **Groq** *(Llama 3.3)* | **0 €** *(tier gratuit)* | Très facile (2 min) | `GROQ_API_KEY` | `llama-3.3-70b-versatile` |
| 🇫🇷 **Mistral AI** | **0 €** *(Experiment)* ou ~1 € | Facile (3 min) | `MISTRAL_API_KEY` | `mistral-small-latest` |
| 🟢 **OpenAI** *(ChatGPT API)* | **~2 à 4 €** | Facile (CB requise) | `OPENAI_API_KEY` | `gpt-4.1-mini` |
| 🟠 **Anthropic** *(Claude API)* | **~3 à 8 €** | Facile (CB requise) | `ANTHROPIC_API_KEY` | `claude-sonnet-4-20250514` |
| 🌐 **OpenRouter** *(DeepSeek, etc.)* | **0 €** *(modèles `:free`)* ou ~1 € | Moyenne | `OPENROUTER_API_KEY` | `google/gemini-2.5-flash` |
| 🧮 **Aucune IA (`none`)** | **0 €** | Instantané | `AI_PROVIDER="none"` | Stratégie 100 % mathématique |

> 📌 **Volume réel d'appels** : Le bot tourne environ 35–40 fois par jour de Bourse (21 jours/mois = ~800 appels/mois) + 21 résumés Discord. Les modèles rapides (`flash`, `mini`, `small`, `llama-3.3-70b`) restent gratuits ou coûtent quelques euros maximum par mois.

---

## Option 1 — Google Gemini (Recommandée, 100 % gratuite)

1. Allez sur **[aistudio.google.com/apikey](https://aistudio.google.com/apikey)** et connectez-vous avec votre compte Google.
2. Cliquez sur **Create API key** (Créer une clé API).
3. Choisissez un projet (ou laissez Google en créer un automatiquement) → cliquez sur **Create API key in new project**.
4. Copiez la clé (elle commence par `AIza...`).
5. Dans votre `.env` :
   ```env
   AI_PROVIDER="gemini"
   GEMINI_API_KEY="AIzaSyxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
   ```

> 💡 **Zéro surprise** : Le tier gratuit de Google AI Studio ne nécessite **pas** de carte bancaire. Si le quota journalier est atteint, le bot passe automatiquement sur le modèle Flash de secours puis sur son moteur quantitatif autonome.

---

## Option 2 — Groq Cloud (100 % gratuit & ultra-rapide)

1. Allez sur **[console.groq.com](https://console.groq.com)** et créez un compte gratuit (avec Google ou GitHub).
2. Dans le menu de gauche, cliquez sur **API Keys**.
3. Cliquez sur **Create API Key**, donnez-lui un nom (ex : `petitgateau`) et copiez la clé (elle commence par `gsk_...`).
4. Dans votre `.env` :
   ```env
   AI_PROVIDER="groq"
   GROQ_API_KEY="gsk_xxxxxxxxxxxxxxxxxxxxxxxxxxxx"
   ```

---

## Option 3 — Mistral AI (Français, tier gratuit disponible)

1. Allez sur **[console.mistral.ai](https://console.mistral.ai)** et créez un compte.
2. Allez dans **Workspace → Billing** et activez le plan gratuit **Experiment** (vérification téléphone) ou ajoutez un petit crédit.
3. Dans le menu de gauche, cliquez sur **API Keys** → **Create new key**.
4. Copiez la clé et renseignez votre `.env` :
   ```env
   AI_PROVIDER="mistral"
   MISTRAL_API_KEY="xxxxxxxxxxxxxxxxxxxxxxxxxxxx"
   ```

---

## Option 4 — OpenAI (API ChatGPT / GPT-4.1-mini)

> ⚠️ **Attention** : Un abonnement *ChatGPT Plus (20 \$/mois)* ne donne **pas** accès à l'API ! L'API OpenAI est facturée séparément à l'usage sur `platform.openai.com`.

1. Allez sur **[platform.openai.com](https://platform.openai.com)** et connectez-vous.
2. Allez dans **Settings → Billing** et ajoutez un petit crédit prépayé (ex : **5 \$** suffisent pour 1 à 2 mois avec `gpt-4.1-mini`).
3. **Très important** : dans **Settings → Limits**, configurez une limite mensuelle (ex : `Monthly budget = $5`) et désactivez *Auto-recharge* pour éviter toute mauvaise surprise.
4. Allez dans **Dashboard → API keys** → **+ Create new secret key** (nom : `petitgateau`).
5. Copiez la clé (commence par `sk-proj-...`) et renseignez votre `.env` :
   ```env
   AI_PROVIDER="openai"
   OPENAI_API_KEY="sk-proj-xxxxxxxxxxxxxxxxxxxxxxxxxxxx"
   # Modèle par défaut : gpt-4.1-mini (rapide et très économique)
   ```

---

## Option 5 — Anthropic (API Claude)

> ⚠️ **Attention** : Comme OpenAI, un abonnement *Claude Pro* sur claude.ai est distinct de l'API sur `console.anthropic.com`.

1. Allez sur **[console.anthropic.com](https://console.anthropic.com)** et connectez-vous.
2. Allez dans **Settings → Billing** et achetez un petit crédit prépayé (ex : **5 \$**).
3. Dans **Settings → Limits**, fixez un plafond mensuel (ex : `5 $`).
4. Allez dans **API Keys** → **+ Create Key** (nom : `petitgateau`).
5. Copiez la clé (commence par `sk-ant-...`) et renseignez votre `.env` :
   ```env
   AI_PROVIDER="anthropic"
   ANTHROPIC_API_KEY="sk-ant-xxxxxxxxxxxxxxxxxxxxxxxxxxxx"
   # Astuce budget : pour diviser la facture par 4, décommentez la ligne suivante :
   # AI_MODEL="claude-3-5-haiku-latest"
   ```

---

## Option 6 — OpenRouter ou API compatible OpenAI (DeepSeek, Qwen, etc.)

### Via OpenRouter (accès à des dizaines de modèles dont des gratuits)
1. Créez un compte sur **[openrouter.ai](https://openrouter.ai)** → **Keys** → **Create Key** (`sk-or-v1-...`).
2. Dans votre `.env` :
   ```env
   AI_PROVIDER="openrouter"
   OPENROUTER_API_KEY="sk-or-v1-xxxxxxxxxxxxxxxxxxxxxxxx"
   # Optionnel : choisir un modèle précis sur openrouter.ai/models
   AI_MODEL="google/gemini-2.5-flash"
   ```

### Via DeepSeek (ou toute API compatible OpenAI)
```env
AI_PROVIDER="openai_compatible"
AI_BASE_URL="https://api.deepseek.com/v1"
AI_API_KEY="sk-xxxxxxxxxxxxxxxxxxxxxxxx"
AI_MODEL="deepseek-chat"
```

---

## Option 7 — Mode 0 € / 0 IA (`AI_PROVIDER="none"`)

Si vous concevez une stratégie **100 % mathématique / quantitative** qui n'appelle pas d'IA en séance :

```env
AI_PROVIDER="none"
```

Votre bot tourne alors sans aucune clé IA (0 quota, 0 facture) et génère tout de même vos graphiques PNG HD et vos comptes rendus Discord quotidiens en français !

---

✅ **Étape 2 terminée !** Passez à l'[**Étape 3 — Créer son serveur Discord & son Webhook**](03_DISCORD_ALERTES_ET_BOT.md).
