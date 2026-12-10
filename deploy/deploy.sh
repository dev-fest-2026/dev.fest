#!/usr/bin/env bash
# GuideLens → Google Cloud: Cloud Run (api + web), Cloud SQL Postgres, Cloud Storage, Secret Manager,
# Firebase Hosting in front (one domain, so the session cookie works). See deploy/README.md.
#
#   PROJECT_ID=my-project bash deploy/deploy.sh          # everything (safe to run again)
#   PROJECT_ID=my-project bash deploy/deploy.sh images   # rebuild + redeploy only
#
# Needs: gcloud signed in (gcloud auth login), billing on the project, and the Gemini key in
# apps/api/.env.development.local (GEMINI_API_KEY=...). No secret is printed.
set -euo pipefail

: "${PROJECT_ID:?Set PROJECT_ID}"
REGION="${REGION:-asia-south1}"
REPO=guidelens
SQL=guidelens-db
DB=guidelens
DB_USER=guidelens
BUCKET="${BUCKET:-${PROJECT_ID}-guidelens-media}"
SA_NAME=guidelens-api
SA="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
IMG="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
g() { gcloud --project "$PROJECT_ID" --quiet "$@"; }
secret() { # name, value on stdin: creates or adds a version
  if g secrets describe "$1" >/dev/null 2>&1; then g secrets versions add "$1" --data-file=- >/dev/null
  else g secrets create "$1" --replication-policy=automatic --data-file=- >/dev/null; fi
}

infra() {
  echo "== APIs"
  g services enable run.googleapis.com sqladmin.googleapis.com sql-component.googleapis.com secretmanager.googleapis.com \
    artifactregistry.googleapis.com cloudbuild.googleapis.com storage.googleapis.com firebasehosting.googleapis.com

  echo "== Artifact Registry"
  g artifacts repositories describe "$REPO" --location "$REGION" >/dev/null 2>&1 ||
    g artifacts repositories create "$REPO" --repository-format=docker --location "$REGION"

  echo "== Service account"
  g iam service-accounts describe "$SA" >/dev/null 2>&1 || g iam service-accounts create "$SA_NAME" --display-name "GuideLens API"
  for role in roles/cloudsql.client roles/secretmanager.secretAccessor; do
    g projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:$SA" --role "$role" --condition=None >/dev/null
  done

  echo "== Cloud SQL (first run takes ~10 min)"
  if ! g sql instances describe "$SQL" >/dev/null 2>&1; then
    g sql instances create "$SQL" --database-version=POSTGRES_16 --edition=ENTERPRISE --tier=db-f1-micro --region "$REGION"
  fi
  g sql databases describe "$DB" --instance "$SQL" >/dev/null 2>&1 || g sql databases create "$DB" --instance "$SQL"
  if ! g secrets describe db-password >/dev/null 2>&1; then
    PW="$(openssl rand -hex 24)"
    g sql users create "$DB_USER" --instance "$SQL" --password "$PW" >/dev/null
    printf %s "$PW" | secret db-password
  fi

  echo "== Cloud Storage (uploads, through its S3-compatible API)"
  g storage buckets describe "gs://$BUCKET" >/dev/null 2>&1 || g storage buckets create "gs://$BUCKET" --location "$REGION" --uniform-bucket-level-access
  g storage buckets add-iam-policy-binding "gs://$BUCKET" --member "serviceAccount:$SA" --role roles/storage.objectAdmin >/dev/null
  if ! g secrets describe s3-secret-key >/dev/null 2>&1; then
    KEY="$(g storage hmac create "$SA" --format='value(metadata.accessId,secret)')"
    printf %s "$(cut -f1 <<<"$KEY")" | secret s3-access-key
    printf %s "$(cut -f2 <<<"$KEY")" | secret s3-secret-key
  fi

  echo "== Secrets: Gemini key and demo-user password (from the local env files)"
  grep -h '^GEMINI_API_KEY=' "$ROOT/apps/api/.env.development.local" | tail -1 | cut -d= -f2- | tr -d '\r\n' | secret gemini-api-key
  if ! g secrets describe seed-user-password >/dev/null 2>&1; then
    openssl rand -base64 12 | tr -d '/+=\r\n' | secret seed-user-password
  fi
}

images() {
  echo "== Build (Cloud Build, ~8 min)"
  [ -n "${SKIP_BUILD:-}" ] || (cd "$ROOT" && g builds submit --config deploy/cloudbuild.yaml --substitutions "_REGION=$REGION,_REPO=$REPO" .)

  CONN="$(g sql instances describe "$SQL" --format='value(connectionName)')"
  SITE="https://${PROJECT_ID}.web.app,https://${PROJECT_ID}.firebaseapp.com"
  API_ENV="NODE_ENV=production,DATABASE_HOST=/cloudsql/${CONN},DATABASE_PORT=5432,DATABASE_USER=${DB_USER},DATABASE_NAME=${DB}"
  API_ENV+=",DATABASE_SSL=false,DATABASE_MIGRATIONS_RUN=true,SESSION_COOKIE_NAME=__session,SESSION_COOKIE_SECURE=true"
  API_ENV+=",STORAGE_DRIVER=s3,S3_ENDPOINT=https://storage.googleapis.com,S3_REGION=auto,S3_BUCKET=${BUCKET},S3_FORCE_PATH_STYLE=true"
  SECRETS="DATABASE_PASSWORD=db-password:latest,GEMINI_API_KEY=gemini-api-key:latest,S3_ACCESS_KEY_ID=s3-access-key:latest,S3_SECRET_ACCESS_KEY=s3-secret-key:latest,SEED_USER_PASSWORD=seed-user-password:latest"

  echo "== Deploy api"
  g run deploy guidelens-api --image "$IMG/api:latest" --region "$REGION" --service-account "$SA" \
    --add-cloudsql-instances "$CONN" --set-env-vars "^@^${API_ENV//,/@}@CORS_ORIGIN=${SITE}" --set-secrets "$SECRETS" \
    --allow-unauthenticated --port 4000 --memory 1Gi --timeout 300 --min-instances 0 --max-instances 3

  echo "== Seed demo users (once; safe to repeat)"
  g run jobs deploy guidelens-seed --image "$IMG/api:latest" --region "$REGION" --service-account "$SA" \
    --set-cloudsql-instances "$CONN" --set-env-vars "^@^${API_ENV//,/@}@ALLOW_PROD_SEED=true" --set-secrets "$SECRETS" \
    --command node --args dist/database/seeds/seed.js
  g run jobs execute guidelens-seed --region "$REGION" --wait

  echo "== Deploy web"
  g run deploy guidelens-web --image "$IMG/web:latest" --region "$REGION" \
    --allow-unauthenticated --port 3000 --memory 512Mi --min-instances 0 --max-instances 3

  echo "== Firebase Hosting (one domain for web + /api)"
  npx -y firebase-tools@latest projects:addfirebase "$PROJECT_ID" >/dev/null 2>&1 || true # already a Firebase project
  (cd "$ROOT" && npx -y firebase-tools@latest deploy --only hosting --project "$PROJECT_ID" --non-interactive)
  echo "Live: https://${PROJECT_ID}.web.app  (demo users: see deploy/README.md)"
}

case "${1:-all}" in
  infra) infra ;;
  images) images ;;
  all) infra; images ;;
  *) echo "usage: deploy.sh [all|infra|images]"; exit 1 ;;
esac
