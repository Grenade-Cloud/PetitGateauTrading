# Étape 6 — FAQ, Kill Switch, Sécurité & Dépannage

---

## 🛡️ Comment fonctionne le Kill Switch ?

Le Kill Switch (`cloudrun/risk_guard.mjs`) surveille automatiquement votre portefeuille à chaque cycle :

| Niveau | Déclencheur par défaut | Effet sur le bot |
|--------|------------------------|------------------|
| 🟢 **GREEN** | Fonctionnement normal | Taille de positions normale (`100 %`) |
| 🟡 **YELLOW** | Drawdown sous le plus haut historique (HWM) ≤ `-10 %` | Taille des nouveaux achats réduite automatiquement à `75 %` |
| 🔴 **HALT** | Perte sur la séance ≤ `-3 %` **OU** Drawdown HWM ≤ `-15 %` | **Bloque immédiatement tous les nouveaux achats** + envoie une alerte rouge sur Discord. Les stops de protection sur positions existantes restent actifs. |

### Comment déverrouiller un Kill Switch en `HALT` ?
Après avoir compris pourquoi le marché ou votre stratégie a baissé :
- **Méthode 1 (si vous avez l'assistant Discord)** : tapez `/unlock MAIN <votre_KILL_SWITCH_RESET_CODE>` dans Discord.
- **Méthode 2 (depuis Google Cloud Shell, 1 commande)** : supprimez le fichier d'état du Kill Switch sur votre bucket GCS pour repartir en `GREEN` :
  ```bash
  source .env
  BUCKET="${STATE_GCS_BUCKET:-${GCP_PROJECT_ID}-trading-state}"
  gcloud storage rm "gs://${BUCKET}/state/kill_switch.json"
  ```

---

## 🕒 Horaires de fonctionnement (Heure de Paris vs New York)

La Bourse américaine (NYSE / NASDAQ) est ouverte du **lundi au vendredi de 09h30 à 16h00 heure de New York (`America/New_York`)** :
- **En heure normale** (hiver & été) : **15h30 → 22h00 heure de Paris** (audit Discord à **22h15 Paris**).
- **Pendant les ~3 semaines de décalage de changement d'heure** (mars et fin octobre) : **14h30 → 21h00 heure de Paris** (audit à **21h15 Paris**).
- **Jours fériés US** (Thanksgiving, 4 Juillet, Memorial Day, Noël…) : le bot interroge l'horloge officielle Alpaca (`/v2/clock`) et s'arrête proprement en 1 seconde sans rien faire.
- **Protection d'ouverture** : le bot n'ouvre aucune nouvelle position avant `minOpenMinutesET` (`09h45 ET` = `15h45 Paris` par défaut) pour éviter la volatilité erratique des 15 premières minutes.

---

## ❓ Problèmes fréquents & solutions rapides

### 1. « Mon bot ne passe aucun ordre aujourd'hui, est-ce normal ? »
Oui, plusieurs raisons normales peuvent l'expliquer :
- Vous n'avez pas encore remplacé le canevas vierge dans `strategy/my_strategy.mjs` (par défaut, le bot est en mode observation et retourne `orders: []`).
- Le marché US est fermé (week-end, jour férié, avant 15h45 Paris).
- Votre portefeuille a déjà atteint `maxPositions`, ou les conditions d'entrée définies dans votre stratégie ne sont pas réunies aujourd'hui.
- Le Kill Switch est en `HALT` (vérifiez vos alertes Discord).

Vérifiez dans les logs Cloud Run :
```bash
gcloud logging read 'resource.type="cloud_run_job"' --limit=20 --format='value(textPayload)'
```

### 2. « Erreur `HTTP 401` ou `HTTP 403` sur Alpaca »
- Vos clés `ALPACA_API_KEY_ID` / `ALPACA_API_SECRET_KEY` sont invalides, inversées, ou ont été régénérées sur Alpaca.
- Ou vous avez mis des clés Paper (`PK...`) avec l'URL Live (`api.alpaca.markets`) au lieu de `https://paper-api.alpaca.markets`.

### 3. « Erreur `429` ou quota dépassé sur Gemini / Groq / OpenAI »
- Le bot mémorise le modèle en quota atteint dans `state/ai_quota_state.json` et teste automatiquement le modèle de secours de votre fournisseur.
- Si tous les modèles sont temporairement indisponibles, `ctx.ai.generateJson(...)` renvoie `{ ok: false }` : pensez à prévoir un comportement de secours propre dans `strategy/my_strategy.mjs` !
- Le compteur se réinitialise automatiquement le lendemain.

### 4. « `gcloud builds submit` échoue sur `RUN node selftest.mjs` »
- C'est une sécurité ! Cela veut dire que votre `strategy/my_strategy.mjs` contient une erreur de syntaxe JavaScript ou ne retourne pas `{ orders: [...] }`.
- Lancez `node cloudrun/selftest.mjs` dans Cloud Shell : le message d'erreur vous dira exactement quelle ligne corriger (vous pouvez même coller l'erreur à votre IA pour qu'elle la corrige !).

### 5. « Le rapport Discord ne s'affiche pas le soir »
- Vérifiez que `DISCORD_WEBHOOK_URL` est bien rempli dans `.env` et relancez `./scripts/deploy_gcp.sh`.
- Testez manuellement :
  ```bash
  gcloud run jobs execute audit-discord-us --region europe-west1 --update-env-vars "FORCE_RUN=1" --wait
  ```

---

## 🔒 Règles d'or de sécurité

1. **Ne commitez JAMAIS `.env`** sur GitHub (même dans un dépôt privé). Le fichier `.gitignore` le bloque par défaut — vérifiez toujours `git status` avant un `git push`.
2. **Ne collez jamais vos clés API** dans ChatGPT, Claude ou un serveur Discord public.
3. **Gardez toujours votre alerte budget à 1 €** sur Google Cloud et une limite mensuelle (ex : `5 $`) si vous utilisez une API IA payante (OpenAI / Anthropic).
4. **Conservez votre `KILL_SWITCH_RESET_CODE` secret**.

---

## ⚠️ Et si un jour je veux passer en argent réel ?

**Ne vous précipitez jamais.** Avant d'envisager quoi que ce soit en argent réel :
- Faites tourner votre stratégie en **Paper Trading pendant au moins 3 à 6 mois** (idéalement à travers une hausse ET une baisse de marché).
- Analysez chaque soir vos graphiques Discord : drawdown réel, nombre d'ordres, frais/slippage, comportement lors des journées rouges.
- Renseignez-vous sur la **fiscalité applicable dans votre pays** (en France : PFU / flat tax, déclaration des comptes détenus à l'étranger formulaire 3916, plus-values en USD converties en EUR).
- N'investissez **jamais** de l'argent dont vous avez besoin à court terme ou que vous ne pouvez pas vous permettre de perdre.
