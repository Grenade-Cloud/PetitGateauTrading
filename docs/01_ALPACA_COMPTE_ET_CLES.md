# Étape 1 : créer son compte Alpaca Markets (Paper Trading gratuit)

Alpaca Markets est le courtier américain utilisé par le bot pour lire les cours de Bourse US (historique SIP et prix temps réel IEX), récupérer les actualités Benzinga News et passer les ordres sur un compte Paper Trading d'argent virtuel. Le compte est gratuit, sans carte bancaire, avec 100 000 \$ par défaut (montant modifiable librement : 1 000 \$, 5 000 \$, 10 000 \$, 100 000 \$...).

## 1. Créer votre compte gratuit (2 minutes)

1. Allez sur [app.alpaca.markets/signup](https://app.alpaca.markets/signup).
2. Créez un compte avec votre adresse email et un mot de passe (ou via Google).
3. Validez votre adresse email via le lien reçu.
4. À la première connexion, Alpaca peut proposer d'ouvrir un compte réel (*Live Account*). Vous n'êtes pas obligé de le faire : cliquez directement sur *Paper Trading* et vérifiez en haut à gauche que le bandeau jaune/orange indique bien *Paper*.

> En Paper Trading, aucune pièce d'identité, aucun justificatif de domicile et aucune carte bancaire ne sont demandés.

## 2. Générer vos 2 clés API Paper

1. Sur le tableau de bord Paper Trading ([app.alpaca.markets/paper/dashboard/overview](https://app.alpaca.markets/paper/dashboard/overview)), ouvrez le bloc *API Keys* sur la droite (ou cliquez sur *API Keys* dans le menu de gauche).
2. Cliquez sur *Generate New Key* (ou *Regenerate*).
3. Deux clés s'affichent :
   - *API Key* (commence par `PK...` pour un compte Paper) : correspond à `ALPACA_API_KEY_ID`.
   - *Secret Key* (une longue chaîne aléatoire) : correspond à `ALPACA_API_SECRET_KEY`.

> La *Secret Key* ne s'affiche qu'une seule fois. Copiez les deux clés tout de suite dans votre gestionnaire de mots de passe (Bitwarden, 1Password, Apple Mots de passe...) ou directement dans votre fichier `.env` sur Cloud Shell. En cas de perte, cliquez sur *Regenerate* pour en créer une nouvelle paire.

## 3. Vérifier les 3 valeurs pour votre `.env`

Dans votre fichier `.env` (Étape 5), vous renseignerez :

```env
ALPACA_TRADING_URL="https://paper-api.alpaca.markets"
ALPACA_API_KEY_ID="PKxxxxxxxxxxxxxxxxxx"
ALPACA_API_SECRET_KEY="xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
```

| Vérification | Valeur attendue en Paper Trading |
|--------------|----------------------------------|
| Préfixe de la clé | Commence par `PK...` (si elle commence par `AK...`, c'est un compte Live réel) |
| URL de trading | `https://paper-api.alpaca.markets` |
| Capital virtuel initial | Montant au choix (100 000 \$ par défaut, réglable à tout moment via *Account > Reset Account* ou à la création) |

## 4. Réinitialiser son capital ou créer jusqu'à 3 comptes Paper (optionnel)

### Changer son capital de départ

Sur le tableau de bord Paper, cliquez sur *Reset* (ou la roue crantée en haut à droite de votre solde) et saisissez le montant voulu (par exemple 10 000 \$ ou 25 000 \$).

> Le bot bloque les ordres inférieurs à `minOrderNotional` (500 \$ par défaut dans `strategy/my_strategy.mjs`). Si vous choisissez un petit capital de départ (1 000 \$ ou 5 000 \$), demandez à votre IA à l'Étape 4 d'abaisser `minOrderNotional` (par exemple à `100` ou `200`) pour que les positions puissent s'ouvrir.

### Utiliser plusieurs comptes Paper

Si vous voulez tester plusieurs stratégies en parallèle sur des portefeuilles séparés :

1. Dans Alpaca Paper, ouvrez le menu déroulant de votre compte en haut à gauche puis cliquez sur *+ Create New Paper Account*.
2. Alpaca autorise gratuitement jusqu'à 3 comptes Paper séparés, chacun avec sa propre paire de clés API.
3. Déclarez vos portefeuilles supplémentaires dans `STRATEGY_META.portfolios` (`strategy/my_strategy.mjs`) avec `envPrefix: "BOT2"` ou `"BOT3"`, puis renseignez dans `.env` :
   - `ALPACA_API_KEY_ID` et `ALPACA_API_SECRET_KEY` (portefeuille principal `MAIN`)
   - `ALPACA_KEY_BOT2` et `ALPACA_SECRET_BOT2`
   - `ALPACA_KEY_BOT3` et `ALPACA_SECRET_BOT3`

Suite : [Étape 2 : obtenir sa clé API selon l'IA choisie](02_CLES_API_IA.md).
