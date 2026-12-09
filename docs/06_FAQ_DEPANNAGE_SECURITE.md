# Étape 6 : FAQ, Kill Switch, sécurité et dépannage

## Fonctionnement du Kill Switch

Le Kill Switch (`cloudrun/risk_guard.mjs`) surveille votre portefeuille à chaque cycle :

| Niveau | Déclencheur par défaut | Effet sur le bot |
|--------|------------------------|------------------|
| `GREEN` | Fonctionnement normal | Taille de positions normale (`100 %`) |
| `YELLOW` | Drawdown sous le plus haut historique (HWM) <= `-10 %` | Taille des nouveaux achats réduite à `75 %` |
| `HALT` | Perte sur la séance <= `-3 %` ou Drawdown HWM <= `-15 %` | Bloque tous les nouveaux achats et envoie une alerte sur Discord. Les stops de protection sur positions existantes restent actifs. |

### Déverrouiller un Kill Switch en `HALT`

Après avoir vérifié pourquoi le marché ou la stratégie a baissé, vous avez deux options :

- Avec l'assistant Discord : tapez `/unlock MAIN <votre_KILL_SWITCH_RESET_CODE>` dans Discord.
- Depuis Google Cloud Shell : supprimez le fichier d'état du Kill Switch sur votre bucket GCS pour repartir en `GREEN` :
  ```bash
  source .env
  BUCKET="${STATE_GCS_BUCKET:-${GCP_PROJECT_ID}-trading-state}"
  gcloud storage rm "gs://${BUCKET}/state/kill_switch.json"
  ```

## Horaires de fonctionnement (Paris vs New York)

La Bourse américaine (NYSE / NASDAQ) est ouverte du lundi au vendredi de 09h30 à 16h00 heure de New York (`America/New_York`) :

- En période normale (hiver et été) : 15h30 à 22h00 heure de Paris (audit Discord à 22h15 Paris).
- Pendant les 3 semaines de décalage au changement d'heure (mars et fin octobre) : 14h30 à 21h00 heure de Paris (audit à 21h15 Paris).
- Jours fériés US (Thanksgiving, 4 Juillet, Memorial Day, Noël...) : le bot interroge l'horloge Alpaca (`/v2/clock`) et s'arrête en une seconde sans rien faire.
- Protection d'ouverture : aucune nouvelle position n'est ouverte avant `minOpenMinutesET` (`09h45 ET`, soit `15h45 Paris` par défaut) pour éviter la volatilité des 15 premières minutes.

## Problèmes fréquents

### 1. « Mon bot ne passe aucun ordre aujourd'hui, est-ce normal ? »

Oui, plusieurs causes normales existent :
- Vous utilisez encore le canevas vierge dans `strategy/my_strategy.mjs` (par défaut, le bot reste en mode observation et renvoie `orders: []`).
- Le marché US est fermé (week-end, jour férié ou avant 15h45 Paris).
- Votre portefeuille a déjà atteint `maxPositions`, ou les conditions d'entrée de votre stratégie ne sont pas réunies.
- Le Kill Switch est en `HALT` (vérifiez vos alertes Discord).

Pour vérifier dans les logs Cloud Run :

```bash
gcloud logging read 'resource.type="cloud_run_job"' --limit=20 --format='value(textPayload)'
```

### 2. « Erreur `HTTP 401` ou `HTTP 403` sur Alpaca »

Vos clés `ALPACA_API_KEY_ID` et `ALPACA_API_SECRET_KEY` sont invalides, inversées ou ont été régénérées sur Alpaca, ou bien vous avez associé des clés Paper (`PK...`) à l'URL Live (`api.alpaca.markets`) au lieu de `https://paper-api.alpaca.markets`.

### 3. « Erreur `429` ou quota dépassé sur Gemini / Groq / OpenAI »

Le bot mémorise le modèle saturé dans `state/ai_quota_state.json` et bascule sur le modèle de secours de votre fournisseur. Si tous les modèles sont indisponibles, `ctx.ai.generateJson(...)` renvoie `{ ok: false }` : prévoyez un comportement de secours dans `strategy/my_strategy.mjs`. Le compteur se réinitialise le lendemain.

### 4. « `gcloud builds submit` échoue sur `RUN node selftest.mjs` »

Votre fichier `strategy/my_strategy.mjs` contient une erreur de syntaxe JavaScript ou ne renvoie pas `{ orders: [...] }`. Lancez `node cloudrun/selftest.mjs` dans Cloud Shell pour afficher la ligne exacte à corriger.

### 5. « Le rapport Discord ne s'affiche pas le soir »

Vérifiez que `DISCORD_WEBHOOK_URL` est bien rempli dans `.env`, relancez `./scripts/deploy_gcp.sh`, puis testez manuellement :

```bash
gcloud run jobs execute audit-discord-us --region europe-west1 --update-env-vars "FORCE_RUN=1" --wait
```

## Règles de sécurité

1. Ne commitez jamais `.env` sur GitHub, même dans un dépôt privé. Le fichier `.gitignore` le bloque par défaut, mais vérifiez toujours `git status` avant un `git push`.
2. Ne collez jamais vos clés API dans ChatGPT, Claude ou un serveur Discord public.
3. Gardez votre alerte budget à 1 € sur Google Cloud et un plafond mensuel (par exemple `5 $`) si vous utilisez une API IA payante (OpenAI ou Anthropic).
4. Gardez votre `KILL_SWITCH_RESET_CODE` secret.

## Passer un jour en argent réel

Avant d'envisager l'argent réel :
- Faites tourner votre stratégie en Paper Trading pendant au moins 3 à 6 mois, idéalement sur une phase haussière et une phase baissière.
- Examinez chaque soir vos graphiques Discord : drawdown réel, nombre d'ordres, frais et slippage, comportement lors des journées de baisse.
- Renseignez-vous sur la fiscalité applicable dans votre pays (en France : PFU / flat tax, déclaration des comptes détenus à l'étranger via le formulaire 3916, plus-values en USD converties en EUR).
- N'investissez jamais d'argent dont vous avez besoin à court terme ou que vous ne pouvez pas vous permettre de perdre.
