#!/usr/bin/env bash
# ==============================================================================
# PetitGateauTrading — Script de déploiement clé en main sur Google Cloud Run
# À exécuter dans Google Cloud Shell (https://console.cloud.google.com -> >_)
# 100% compatible Always Free Tier GCP (0 € / mois).
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "=================================================================="
echo "  🧁 PetitGateauTrading — Déploiement Google Cloud Run (0 €/mois)"
echo "=================================================================="

if [ ! -f ".env" ]; then
  echo "❌ Fichier .env introuvable à la racine du dépôt."
  echo "   Copiez d'abord le modèle puis éditez-le :"
  echo "     cp .env.example .env && nano .env"
  exit 1
fi

# Charger les variables de .env sans les exposer dans Git
set -a
# shellcheck disable=SC1091
source ".env"
set +a

PROJECT_ID="${GCP_PROJECT_ID:-}"
REGION="${GCP_REGION:-europe-west1}"

if [ -z "$PROJECT_ID" ] || [ "$PROJECT_ID" = "mon-projet-trading-ia" ]; then
  echo "❌ Renseignez votre vrai GCP_PROJECT_ID dans .env !"
  exit 1
fi

if [ -z "${ALPACA_API_KEY_ID:-}" ] || [[ "${ALPACA_API_KEY_ID}" == *"REMPLACEZ"* ]]; then
  echo "❌ Renseignez vos vraies clés ALPACA_API_KEY_ID / ALPACA_API_SECRET_KEY dans .env !"
  exit 1
fi

BUCKET_NAME="${STATE_GCS_BUCKET:-${PROJECT_ID}-trading-state}"
IMAGE_URI="gcr.io/${PROJECT_ID}/petit-gateau-trading:latest"
SA_NAME="scheduler-petitgateau"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

echo ""
echo "📋 Récapitulatif :"
echo "   • Projet GCP   : ${PROJECT_ID}"
echo "   • Région       : ${REGION}"
echo "   • Bucket GCS   : ${BUCKET_NAME}"
echo "   • Fournisseur IA : ${AI_PROVIDER:-auto}"
echo "   • Alpaca URL   : ${ALPACA_TRADING_URL:-https://paper-api.alpaca.markets}"
echo ""

echo "🔧 [1/6] Configuration du projet & activation des API Google Cloud..."
gcloud config set project "$PROJECT_ID" --quiet
gcloud services enable \
  run.googleapis.com \
  cloudscheduler.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  storage.googleapis.com

echo "🪣 [2/6] Vérification / création du bucket d'état GCS (${BUCKET_NAME})..."
if ! gcloud storage buckets describe "gs://${BUCKET_NAME}" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://${BUCKET_NAME}" --location="$REGION" --uniform-bucket-level-access
  echo "   ✅ Bucket créé : gs://${BUCKET_NAME}"
else
  echo "   ✅ Bucket déjà existant : gs://${BUCKET_NAME}"
fi

echo "🐳 [3/6] Construction de l'image Docker + Exécution des tests automatiques..."
gcloud builds submit --tag "$IMAGE_URI" .

# Construction propre de la liste de variables d'environnement (via fichier YAML temporaire sécurisé)
ENV_YAML="$(mktemp /tmp/petitgateau-env-XXXXXX.yaml)"
trap 'rm -f "$ENV_YAML"' EXIT

add_env() {
  local key="$1"
  local val="${2:-}"
  if [ -n "$val" ]; then
    # Échappement simple pour YAML
    local escaped="${val//\\/\\\\}"
    escaped="${escaped//\"/\\\"}"
    printf '%s: "%s"\n' "$key" "$escaped" >> "$ENV_YAML"
  fi
}

add_env "STATE_GCS_BUCKET" "$BUCKET_NAME"
add_env "ALPACA_TRADING_URL" "${ALPACA_TRADING_URL:-https://paper-api.alpaca.markets}"
add_env "ALPACA_API_KEY_ID" "${ALPACA_API_KEY_ID:-}"
add_env "ALPACA_API_SECRET_KEY" "${ALPACA_API_SECRET_KEY:-}"
add_env "ALPACA_KEY_BOT2" "${ALPACA_KEY_BOT2:-}"
add_env "ALPACA_SECRET_BOT2" "${ALPACA_SECRET_BOT2:-}"
add_env "ALPACA_KEY_BOT3" "${ALPACA_KEY_BOT3:-}"
add_env "ALPACA_SECRET_BOT3" "${ALPACA_SECRET_BOT3:-}"
add_env "AI_PROVIDER" "${AI_PROVIDER:-auto}"
add_env "AI_MODEL" "${AI_MODEL:-}"
add_env "AI_BASE_URL" "${AI_BASE_URL:-}"
add_env "AI_API_KEY" "${AI_API_KEY:-}"
add_env "GEMINI_API_KEY" "${GEMINI_API_KEY:-}"
add_env "GROQ_API_KEY" "${GROQ_API_KEY:-}"
add_env "MISTRAL_API_KEY" "${MISTRAL_API_KEY:-}"
add_env "OPENAI_API_KEY" "${OPENAI_API_KEY:-}"
add_env "ANTHROPIC_API_KEY" "${ANTHROPIC_API_KEY:-}"
add_env "OPENROUTER_API_KEY" "${OPENROUTER_API_KEY:-}"
add_env "DISCORD_WEBHOOK_URL" "${DISCORD_WEBHOOK_URL:-}"
add_env "DISCORD_WEBHOOK_BOT2" "${DISCORD_WEBHOOK_BOT2:-}"
add_env "DISCORD_WEBHOOK_BOT3" "${DISCORD_WEBHOOK_BOT3:-}"
add_env "DISCORD_WEBHOOK_BENCHMARK" "${DISCORD_WEBHOOK_BENCHMARK:-}"
add_env "FINNHUB_API_KEY" "${FINNHUB_API_KEY:-}"
add_env "KILL_SWITCH_RESET_CODE" "${KILL_SWITCH_RESET_CODE:-}"
add_env "SEC_USER_AGENT" "${SEC_USER_AGENT:-PetitGateauTrading/1.0 (contact@petitgateautrading.local)}"
add_env "LEADERBOARD_URL" "${LEADERBOARD_URL:-}"
add_env "LEADERBOARD_TOKEN" "${LEADERBOARD_TOKEN:-}"
add_env "LEADERBOARD_NAME" "${LEADERBOARD_NAME:-}"
add_env "LEADERBOARD_PORTFOLIO_ID" "${LEADERBOARD_PORTFOLIO_ID:-}"

echo "🚀 [4/6] Déploiement des 2 Cloud Run Jobs (bot-trading-us & audit-discord-us)..."
gcloud run jobs deploy bot-trading-us \
  --image "$IMAGE_URI" \
  --region "$REGION" \
  --command "node" --args "bot.mjs" \
  --memory 512Mi --cpu 1 --max-retries 0 --task-timeout 180s \
  --env-vars-file "$ENV_YAML"

gcloud run jobs deploy audit-discord-us \
  --image "$IMAGE_URI" \
  --region "$REGION" \
  --command "node" --args "audit.mjs" \
  --memory 512Mi --cpu 1 --max-retries 1 --task-timeout 600s \
  --env-vars-file "$ENV_YAML"

echo "⏰ [5/6] Configuration du compte de service & des 2 crons gratuits (Cloud Scheduler)..."
if ! gcloud iam service-accounts describe "$SA_EMAIL" >/dev/null 2>&1; then
  gcloud iam service-accounts create "$SA_NAME" --display-name "Scheduler PetitGateauTrading"
fi

gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/run.invoker" \
  --quiet >/dev/null

# Donner accès lecture/écriture au bucket d'état au compte de service par défaut de Cloud Run
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
DEFAULT_COMPUTE_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
gcloud storage buckets add-iam-policy-binding "gs://${BUCKET_NAME}" \
  --member="serviceAccount:${DEFAULT_COMPUTE_SA}" \
  --role="roles/storage.objectAdmin" \
  --quiet >/dev/null || true

upsert_cron() {
  local name="$1"
  local schedule="$2"
  local job="$3"
  local uri="https://${REGION}-run.googleapis.com/apis/run.googleapis.com/v1/namespaces/${PROJECT_ID}/jobs/${job}:run"
  if gcloud scheduler jobs describe "$name" --location "$REGION" >/dev/null 2>&1; then
    gcloud scheduler jobs update http "$name" \
      --location "$REGION" \
      --schedule "$schedule" \
      --time-zone "America/New_York" \
      --uri "$uri" \
      --http-method POST \
      --oauth-service-account-email "$SA_EMAIL"
  else
    gcloud scheduler jobs create http "$name" \
      --location "$REGION" \
      --schedule "$schedule" \
      --time-zone "America/New_York" \
      --uri "$uri" \
      --http-method POST \
      --oauth-service-account-email "$SA_EMAIL"
  fi
}

# Cron 1 : Toutes les 10 min en séance US (Lun-Ven 09h-15h59 heure de New York)
upsert_cron "cron-bot-trading-us" "*/10 9-15 * * 1-5" "bot-trading-us"

# Cron 2 : Audit Quotidien Discord à 16h15 New York (22h15 Paris)
upsert_cron "cron-audit-discord-us" "15 16 * * 1-5" "audit-discord-us"

# Optionnel : Service Discord Q&A si DISCORD_APP_ID et DISCORD_PUBLIC_KEY sont remplis
if [ -n "${DISCORD_APP_ID:-}" ] && [ -n "${DISCORD_PUBLIC_KEY:-}" ]; then
  echo "💬 [5b/6] Déploiement optionnel de l'assistant Discord (/ask, /status, /unlock)..."
  add_env "DISCORD_APP_ID" "$DISCORD_APP_ID"
  add_env "DISCORD_PUBLIC_KEY" "$DISCORD_PUBLIC_KEY"
  add_env "DISCORD_CHANNEL_MAIN" "${DISCORD_CHANNEL_MAIN:-}"
  add_env "DISCORD_CHANNEL_BOT2" "${DISCORD_CHANNEL_BOT2:-}"
  add_env "DISCORD_CHANNEL_BOT3" "${DISCORD_CHANNEL_BOT3:-}"
  add_env "DISCORD_CHANNEL_BENCHMARK" "${DISCORD_CHANNEL_BENCHMARK:-}"
  gcloud run deploy bot-discord-qa \
    --image "$IMAGE_URI" \
    --region "$REGION" \
    --command "node" --args "discord_qa.mjs" \
    --memory 512Mi --cpu 1 --min-instances 0 --max-instances 2 \
    --allow-unauthenticated \
    --env-vars-file "$ENV_YAML"
fi

echo ""
echo "✅ [6/6] DÉPLOIEMENT TERMINÉ !"
echo "=================================================================="
echo "Prochaines commandes pour tester immédiatement :"
echo ""
echo "  1) Simulation sans ordre réel (DRY RUN) :"
echo "     gcloud run jobs execute bot-trading-us --region ${REGION} --update-env-vars \"DRY_RUN=1,FORCE_RUN=1\" --wait"
echo ""
echo "  2) Envoyer un premier rapport quotidien PNG dans Discord :"
echo "     gcloud run jobs execute audit-discord-us --region ${REGION} --update-env-vars \"FORCE_RUN=1\" --wait"
echo ""
echo "  3) Consulter les logs :"
echo "     gcloud logging read 'resource.type=\"cloud_run_job\"' --limit=30 --format='value(textPayload)'"
echo "=================================================================="
