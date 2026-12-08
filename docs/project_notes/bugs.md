# 🛠️ Carnet des Incidents & Retours d'Expérience

Chaque erreur, surprise de marché ou bug rencontré est une **leçon précieuse**. En notant ici ce qui s'est passé et comment vous l'avez corrigé, vous (et votre IA) éviterez de retomber dans le même piège !

---

### Leçon de départ — Les 4 pièges classiques déjà bloqués par le kit
1. **Achat à découvert ou à crédit (levier) :** bloqué nativement (`100 % Cash-Only`).
2. **Données de marché figées ou en retard :** bloqué par le *Data Guard* avant chaque cycle.
3. **Journée de krach incontrôlée :** le *Kill Switch* bloque automatiquement tout nouvel achat si la perte journalière atteint le seuil défini (`-3 %` par défaut).
4. **Piège informatique `0 || défaut` en JavaScript :** si un indicateur de santé du marché vaut `0 %` lors d'un krach, l'opérateur `||` le remplace par la valeur par défaut ; toujours utiliser `??` dans `strategy/my_strategy.mjs`.

<!-- Modèle à remplir dès qu'un incident ou un retour d'expérience survient :

### AAAA-MM-JJ — Titre court de l'incident ou de la leçon apprise
- **Ce qui s'est passé :** (ex. Le bot a vendu trop tôt sur un simple bruit journalier...)
- **Cause identifiée :** (ex. Stop-loss fixe trop serré à -4 % sur une action volatile...)
- **Correctif appliqué :** (ex. Passage à un stop adapté à la volatilité 3x ATR + vérifié au backtest 5 ans)

-->
