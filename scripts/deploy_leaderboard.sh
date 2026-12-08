#!/usr/bin/env bash
# ==============================================================================
# PetitGateauTrading — Déploiement du service Classement Partagé Discord
# À exécuter UNE SEULE FOIS par l'organisateur dans Google Cloud Shell.
# 100 % compatible Always Free Tier GCP (0 € / mois).
#
# Prérequis : créer un fichier `.env.leaderboard` à la racine (jamais commité !) :
#   GCP_PROJECT_ID="mon-projet-gcp"
#   GCP_REGION="europe-west1"
#   STATE_GCS_BUCKET=""                          # optionnel
#   LEADERBOARD_TITLE="Classement PetitGateau"   # optionnel
#   LEADERBOARD_DISCORD_WEBHOOK="https://discord.com/api/webhooks/..."
#   LEADERBOARD_TOKENS="alice:secret1,bob:secret2,antony:secret3"
#   LEADERBOARD_PUBLISH_SECRET="un-code-secret-aleatoire"
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

ENV_FILE="${1:-.env.leaderboard}"
if [ ! -f "$ENV_FILE" ]; then
  echo "❌ Fichier ${ENV_FILE} introuvable."
  echo "   Consultez docs/07_CLASSEMENT_PARTAGE_DISCORD.md pour le modèle à créer."
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

PROJECT_ID="${GCP_PROJECT_ID:-}"
REGION="${GCP_REGION:-europe-west1}"
BUCKET_NAME="${STATE_GCS_BUCKET:-${PROJECT_ID}-trading-state}"
SERVICE_NAME="${LEADERBOARD_SERVICE_NAME:-petitgateau-leaderboard}"
IMAGE_URI="gcr.io/${PROJECT_ID}/petit-gateau-trading:latest"

if [ -z "$PROJECT_ID" ] || [ -z "${LEADERBOARD_DISCORD_WEBHOOK:-}" ] || [ -z "${LEADERBOARD_TOKENS:-}" ]; then
  echo "❌ Variables requises dans ${ENV_FILE} : GCP_PROJECT_ID, LEADERBOARD_DISCORD_WEBHOOK et LEADERBOARD_TOKENS."
  exit 1
fi

PUBLISH_SECRET="${LEADERBOARD_PUBLISH_SECRET:-$(openssl rand -hex 16 2>/dev/null || echo 'change-me-publish-secret')}"

echo "=================================================================="
echo "  🏆 Déploiement Classement Partagé Discord — ${SERVICE_NAME}"
echo "=================================================================="

gcloud config set project "$PROJECT_ID" --quiet
gcloud services enable run.googleapis.com cloudscheduler.googleapis.com cloudbuild.googleapis.com storage.googleapis.com

if ! gcloud storage buckets describe "gs://${BUCKET_NAME}" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://${BUCKET_NAME}" --location="$REGION" --uniform-bucket-level-access
fi

echo "🐳 [1/3] Build de l'image Docker (+ tests selftest.mjs)..."
gcloud builds submit --tag "$IMAGE_URI" .

ENV_YAML="$(mktemp /tmp/petitgateau-lb-XXXXXX.yaml)"
trap 'rm -f "$ENV_YAML"' EXIT
add_env() {
  local key="$1" val="${2:-}"
  if [ -n "$val" ]; then
    local escaped="${val//\\/\\\\}"
    escaped="${escaped//\"/\\\"}"
    printf '%s: "%s"\n' "$key" "$escaped" >> "$ENV_YAML"
  fi
}

add_env "STATE_GCS_BUCKET" "$BUCKET_NAME"
add_env "LEADERBOARD_DISCORD_WEBHOOK" "$LEADERBOARD_DISCORD_WEBHOOK"
add_env "LEADERBOARD_TOKENS" "${LEADERBOARD_TOKENS:-}"
add_env "LEADERBOARD_GROUP_TOKEN" "${LEADERBOARD_GROUP_TOKEN:-}"
add_env "LEADERBOARD_PUBLISH_SECRET" "$PUBLISH_SECRET"
add_env "LEADERBOARD_TITLE" "${LEADERBOARD_TITLE:-Classement Partagé PetitGateauTrading}"

echo "🚀 [2/3] Déploiement Cloud Run Service (${SERVICE_NAME})..."
gcloud run deploy "$SERVICE_NAME" \
  --image "$IMAGE_URI" \
  --region "$REGION" \
  --command "node" --args "leaderboard.mjs" \
  --memory 512Mi --cpu 1 --min-instances 0 --max-instances 2 \
  --allow-unauthenticated \
  --env-vars-file "$ENV_YAML"

SERVICE_URL="$(gcloud run services describe "$SERVICE_NAME" --region "$REGION" --format='value(status.url)')"

# Accès GCS pour le compte de service par défaut de Cloud Run
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
DEFAULT_COMPUTE_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
gcloud storage buckets add-iam-policy-binding "gs://${BUCKET_NAME}" \
  --member="serviceAccount:${DEFAULT_COMPUTE_SA}" \
  --role="roles/storage.objectAdmin" \
  --quiet >/dev/null || true

echo "⏰ [3/3] Configuration du cron quotidien à 16h25 New York (22h25 Paris)..."
CRON_NAME="cron-${SERVICE_NAME}-publish"
if gcloud scheduler jobs describe "$CRON_NAME" --location "$REGION" >/dev/null 2>&1; then
  gcloud scheduler jobs update http "$CRON_NAME" \
    --location "$REGION" \
    --schedule "25 16 * * 1-5" \
    --time-zone "America/New_York" \
    --uri "${SERVICE_URL}/publish" \
    --http-method POST \
    --headers "Content-Type=application/json,X-Publish-Secret=${PUBLISH_SECRET}" \
    --message-body '{}'
else
  gcloud scheduler jobs create http "$CRON_NAME" \
    --location "$REGION" \
    --schedule "25 16 * * 1-5" \
    --time-zone "America/New_York" \
    --uri "${SERVICE_URL}/publish" \
    --http-method POST \
    --headers "Content-Type=application/json,X-Publish-Secret=${PUBLISH_SECRET}" \
    --message-body '{}'
fi

echo ""
echo "✅ CLASSEMENT PARTAGÉ DÉPLOYÉ !"
echo "=================================================================="
echo "  URL à partager à vos amis (LEADERBOARD_URL) :"
echo "    ${SERVICE_URL}"
echo ""
echo "  Vérification rapide :"
echo "    curl ${SERVICE_URL}/health"
echo ""
echo "  Forcer une publication test sur Discord :"
echo "    curl -X POST '${SERVICE_URL}/publish?force=1' -H 'X-Publish-Secret: ${PUBLISH_SECRET}'"
echo "=================================================================="
