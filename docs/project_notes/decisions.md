# 🧠 Journal des Stratégies & Décisions (Mon Bot)

Ce carnet conserve la mémoire de **pourquoi** vous avez choisi chaque règle de votre stratégie (et pourquoi vous en avez écarté d'autres). Dans 3 mois, vous serez ravi de retrouver exactement votre raisonnement !

> 💡 **Astuce :** dans l'Atelier IA (bouton **⑤ Mettre à jour mes notes GitHub**) ou dans votre assistant IA, demandez simplement *"Ajoute cette décision dans `docs/project_notes/decisions.md`"* après chaque évolution importante.

---

### DEC-001 (Initialisation) — Garde-fous de départ 100 % Cash-Only & Paper Trading
- **Contexte :** Démarrage du projet avec le kit `PetitGateauTrading` sur un compte simulateur Alpaca Paper (argent virtuel, montant de départ au choix).
- **Décision :** Conserver les verrous de sécurité natifs (0 % levier, 0 % vente à découvert, ordres d'achat Limit +0,30 %, Kill Switch actif) et observer toute stratégie au moins **4 semaines en Paper Trading** après backtest 5 ans.
- **Pourquoi :** Apprendre en toute sécurité, sans risquer d'argent réel ni subir de mauvaises surprises techniques.

---

<!-- Modèle à copier-coller (ou laisser votre IA le remplir) pour chaque nouvelle stratégie :

### DEC-002 (AAAA-MM-JJ) — Nom de ma stratégie v1.0
- **Idée / Philosophie :** (Expliquée en 2–3 phrases simples, sans jargon)
- **Règles clés :**
  - Univers : (ex. 72 actions US / ETFs macro / liste perso)
  - Filtre de marché (quand acheter / quand se protéger) : ...
  - Sélection & taille des positions : ...
  - Règles de sortie / protection : ...
  - Rôle de l'IA en séance : (aucun / veto news / re-ranking)
- **Résultats du Backtest 5 ans (ML4T) :**
  - Rendement total / CAGR vs S&P 500 : ...
  - Pire baisse (Max Drawdown) : ...
  - Sharpe global & par régime (Calme / Normal / Agité) : ...
  - Deflated Sharpe Ratio (DSR) & nombre d'essais : ...
- **Points de vigilance à surveiller en Paper Trading :** ...

-->
