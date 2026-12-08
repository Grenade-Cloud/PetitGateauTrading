# Étape 1 — Créer son compte Alpaca Markets (Paper Trading gratuit)

**Alpaca Markets** est le courtier américain API-first utilisé par votre bot pour :
1. Lire les cours de Bourse US (données historiques SIP + prix temps réel IEX).
2. Lire les actualités financières (Benzinga News).
3. Passer vos ordres d'achat et de vente sur un compte **Paper Trading** d'argent virtuel (**100 000 \$ par défaut, mais vous choisissez exactement le montant de départ souhaité** : 1 000 \$, 5 000 \$, 10 000 \$, 100 000 \$…) — **100 % gratuit et sans carte bancaire**.

---

## 1. Créer votre compte gratuit (2 minutes)

1. Rendez-vous sur **[app.alpaca.markets/signup](https://app.alpaca.markets/signup)**.
2. Créez un compte avec votre adresse email et un mot de passe fort (ou via Google).
3. Validez votre adresse email via le lien reçu.
4. À la première connexion, Alpaca peut vous proposer d'ouvrir un compte de trading réel ("Live Account") : **vous n'êtes PAS obligé !** Cliquez directement sur **Paper Trading** (en haut à gauche, vérifiez que le bandeau indique bien **Paper** en jaune/orange).

> 💡 **Bon à savoir** : En Paper Trading, aucune pièce d'identité, aucun justificatif de domicile et aucune carte bancaire ne sont requis.

---

## 2. Générer vos 2 clés API Paper

1. Sur le tableau de bord **Paper Trading** ([app.alpaca.markets/paper/dashboard/overview](https://app.alpaca.markets/paper/dashboard/overview)) :
   - Regardez la boîte **API Keys** sur la droite (ou cliquez sur **API Keys** dans le menu de gauche).
2. Cliquez sur **Generate New Key** (ou **Regenerate**).
3. Deux clés s'affichent immédiatement :
   - **API Key** (commence par `PK...` pour un compte Paper) → c'est votre **`ALPACA_API_KEY_ID`**.
   - **Secret Key** (une longue chaîne aléatoire) → c'est votre **`ALPACA_API_SECRET_KEY`**.

> 🚨 **CRUCIAL** : La **Secret Key** ne s'affiche **QU'UNE SEULE FOIS**. Copiez-les immédiatement dans un gestionnaire de mots de passe (Bitwarden, 1Password, Apple Mots de passe…) ou directement dans votre fichier `.env` sur Cloud Shell. Si vous la perdez, il suffit de cliquer sur *Regenerate* pour en créer une nouvelle paire.

---

## 3. Vérifier les 3 valeurs pour votre `.env`

Dans votre fichier `.env` (à l'Étape 5), vous renseignerez :

```env
ALPACA_TRADING_URL="https://paper-api.alpaca.markets"
ALPACA_API_KEY_ID="PKxxxxxxxxxxxxxxxxxx"
ALPACA_API_SECRET_KEY="xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
```

| Vérification | Valeur attendue en Paper Trading |
|--------------|----------------------------------|
| Préfixe de la clé | Commence par `PK...` *(si elle commence par `AK...`, c'est un compte Live réel !)* |
| URL de trading | `https://paper-api.alpaca.markets` |
| Capital virtuel initial | Montant au choix (100 000 \$ par défaut, réglable à tout moment via *Account → Reset Account* ou à la création) |

---

## 4. (Optionnel) Réinitialiser son capital ou créer 3 comptes Paper

### Changer son capital de départ (ex : simuler 10 000 \$ ou 25 000 \$)
Sur le tableau de bord Paper → cliquez sur **Reset** (ou la roue crantée en haut à droite de votre solde) et saisissez le montant souhaité.
> ⚠️ Note : Le bot bloque les ordres inférieurs à `minOrderNotional` (`500 $` par défaut dans `strategy/my_strategy.mjs`). Si vous choisissez un petit capital de départ (ex : `1 000 $` ou `5 000 $`), demandez à votre IA à l'Étape 4 d'abaisser `minOrderNotional` (ex : `100` ou `200`) pour que vos positions puissent s'ouvrir normalement.

### Plusieurs comptes Paper (optionnel / avancé)
Si vous souhaitez tester **plusieurs stratégies personnelles en parallèle** sur des portefeuilles séparés :
1. Dans Alpaca Paper, cliquez sur le menu déroulant de votre compte en haut à gauche → **+ Create New Paper Account**.
2. Alpaca vous permet de créer gratuitement jusqu'à **3 comptes Paper séparés**, chacun avec sa propre paire de clés API !
3. Déclarez vos portefeuilles supplémentaires dans `STRATEGY_META.portfolios` (`strategy/my_strategy.mjs`) avec `envPrefix: "BOT2"` / `"BOT3"`, puis renseignez dans `.env` :
   - `ALPACA_API_KEY_ID` / `ALPACA_API_SECRET_KEY` (portefeuille principal `MAIN`)
   - `ALPACA_KEY_BOT2` / `ALPACA_SECRET_BOT2`
   - `ALPACA_KEY_BOT3` / `ALPACA_SECRET_BOT3`

---

✅ **Étape 1 terminée !** Passez à l'[**Étape 2 — Obtenir sa clé API selon l'IA choisie**](02_CLES_API_IA.md).
