#!/usr/bin/env bash
# shellcheck disable=SC2016 # node -e programs are single-quoted on purpose
# -----------------------------------------------------------------------------
# GetirBakim dev environment (#1566): local access to the AWS dev database.
#
# Opens localhost:<port> (default 15433) to the dev RDS database through a small
# tunnel task in the dev ECS cluster (getirbakim-infra Dev stack, AWS Session
# Manager port forwarding). The tunnel heals itself: when the session drops
# (laptop sleep, network change) it reconnects, and when the task is gone (it
# stops itself after 12 hours) a new one is started. Ctrl-C closes the tunnel
# and stops the task this script started; a task another terminal started is
# reused and left running.
#
# --write-env [file] writes the dev settings into an env file (default
# .env.development.local, backed up first when it exists): DATABASE_URL (dev
# application role through the tunnel), the dev media bucket (S3_*, AWS_PROFILE)
# and the dev /yonetim admin (ADMIN_EMAIL, ADMIN_PASSWORD; db:setup needs them).
# Only `next dev` loads .env.development.local, over .env.local. .env.local stays
# the local configuration: the launchd enrichment and supplier jobs and the npm
# scripts read it with --env-file until enrichment runs in AWS (#1567, #1579).
# Secrets are never printed. --admin copies the dev /yonetim password to the
# clipboard.
#
# Requirements: AWS CLI v2, Session Manager plugin, Node.js; the AWS profile
# getirbakim-dev (access key of the getirbakim-dev IAM user) or any profile with
# access to the production account; pg_isready (libpq) for the health check.
#
# Usage:
#   bash scripts/aws/dev-db-tunnel.sh [--profile getirbakim-dev] [--port 15433]
#   bash scripts/aws/dev-db-tunnel.sh --write-env [.env.development.local]
#   bash scripts/aws/dev-db-tunnel.sh --admin
#   Setup and notes: docs/aws-dev-environment.md
# -----------------------------------------------------------------------------
set -euo pipefail

ACCOUNT_ID=221484883374
REGION=eu-central-1
STACK=GetirbakimProduction-Dev
STARTED_BY=dev-db-tunnel

# AWS_* values from the shell must not override the profile given here.
unset AWS_REGION AWS_DEFAULT_REGION AWS_PROFILE AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN

die() { echo "ERR: $*" >&2; exit 1; }
log() { echo "[dev-db-tunnel] $(date +%H:%M:%S) $*"; }
usage() {
  echo "Usage: $0 [--profile getirbakim-dev] [--port 15433] | --write-env [file] | --admin"
  exit 64
}

PROFILE=getirbakim-dev; LOCAL_PORT=15433; ACTION=tunnel; ENV_FILE=.env.development.local
while [[ $# -gt 0 ]]; do
  case "$1" in
    --profile|--port)
      [[ $# -ge 2 && "$2" != -* ]] || die "$1 needs a value"
      if [[ "$1" == --profile ]]; then PROFILE="$2"; else LOCAL_PORT="$2"; fi
      shift ;;
    --write-env)
      ACTION=write-env
      if [[ $# -ge 2 && "$2" != -* ]]; then ENV_FILE="$2"; shift; fi ;;
    --admin) ACTION="admin" ;;
    -h|--help) usage ;;
    *) die "unknown flag '$1'" ;;
  esac
  shift
done
[[ "${LOCAL_PORT}" =~ ^[0-9]+$ ]] || die "--port must be a number"

command -v aws >/dev/null || die "AWS CLI not installed"
command -v node >/dev/null || die "Node.js not installed"

aws() { command aws "$@" --profile "${PROFILE}" --region "${REGION}"; }

ACTIVE="$(aws sts get-caller-identity --query Account --output text 2>/dev/null)" \
  || die "profile '${PROFILE}' is not configured or not logged in (docs/aws-dev-environment.md, \"Mac setup\")"
[[ "${ACTIVE}" == "${ACCOUNT_ID}" ]] || die "profile '${PROFILE}' is in account ${ACTIVE}, expected ${ACCOUNT_ID}"

OUTPUTS="$(aws cloudformation describe-stacks --stack-name "${STACK}" --query 'Stacks[0].Outputs' --output json 2>/dev/null)" \
  || die "cannot read the ${STACK} stack (not deployed, or the profile lacks access)"
output() { OUT="${OUTPUTS}" node -e 'const o=JSON.parse(process.env.OUT).find(x=>x.OutputKey===process.argv[1]);process.stdout.write(o?o.OutputValue:"")' "$1"; }
# Reads one key of a JSON secret without printing it anywhere but stdout of the caller.
secret_key() {
  aws secretsmanager get-secret-value --secret-id "$1" --query SecretString --output text \
    | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(String(JSON.parse(s)[process.argv[1]]??"")))' "$2"
}

case "${ACTION}" in
  admin)
    command -v pbcopy >/dev/null || die "pbcopy not found (macOS only)"
    ADMIN_SECRET="$(output AdminSecretArn)"
    [[ -n "${ADMIN_SECRET}" ]] || die "could not read the stack outputs"
    secret_key "${ADMIN_SECRET}" password | pbcopy
    echo "Dev /yonetim: $(secret_key "${ADMIN_SECRET}" email) — password copied to the clipboard"
    exit 0 ;;

  write-env)
    APP_SECRET="$(output AppUserSecretArn)"; BUCKET="$(output MediaBucketName)"; DB_NAME="$(output DatabaseName)"
    ADMIN_SECRET="$(output AdminSecretArn)"
    [[ -n "${APP_SECRET}" && -n "${BUCKET}" && -n "${DB_NAME}" && -n "${ADMIN_SECRET}" ]] || die "could not read the stack outputs"
    if [[ "$(basename "${ENV_FILE}")" == .env.local ]]; then
      log "warning: .env.local is read by the local launchd jobs and npm scripts too; they will use the dev database"
    fi
    BACKUP=""
    if [[ -s "${ENV_FILE}" ]]; then BACKUP="${ENV_FILE}.bak-$(date +%Y%m%d-%H%M%S)"; cp -p "${ENV_FILE}" "${BACKUP}"; fi
    touch "${ENV_FILE}"
    # Values travel through the environment of node, never through argv or the terminal.
    { IFS= read -r DB_USER && IFS= read -r DB_PASSWORD; } < <(
      aws secretsmanager get-secret-value --secret-id "${APP_SECRET}" --query SecretString --output text \
        | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const u=JSON.parse(s);process.stdout.write(`${u.username}\n${u.password}\n`)})') \
      || die "could not read the dev application role secret"
    ADMIN_EMAIL="$(secret_key "${ADMIN_SECRET}" email)"; ADMIN_PASSWORD="$(secret_key "${ADMIN_SECRET}" password)"
    U="${DB_USER}" P="${DB_PASSWORD}" DB="${DB_NAME}" PORT="${LOCAL_PORT}" BUCKET="${BUCKET}" PROFILE="${PROFILE}" \
      ADMIN="${ADMIN_EMAIL}" ADMIN_PW="${ADMIN_PASSWORD}" REGION="${REGION}" FILE="${ENV_FILE}" node -e '
        const fs = require("fs"); const e = process.env;
        // sslmode=no-verify: the RDS certificate names the RDS host, not localhost; the traffic runs inside the SSM tunnel.
        const values = {
          DATABASE_URL: `postgresql://${e.U}:${encodeURIComponent(e.P)}@localhost:${e.PORT}/${e.DB}?sslmode=no-verify`,
          S3_ENDPOINT: "", S3_REGION: e.REGION, S3_BUCKET: e.BUCKET, S3_ACCESS_KEY_ID: "", S3_SECRET_ACCESS_KEY: "",
          AWS_PROFILE: e.PROFILE, ADMIN_EMAIL: e.ADMIN, ADMIN_PASSWORD: e.ADMIN_PW,
        };
        const lines = fs.readFileSync(e.FILE, "utf8").split("\n");
        const seen = new Set();
        const out = lines.map(line => {
          const m = /^([A-Z0-9_]+)=/.exec(line);
          if (!m || !(m[1] in values)) return line;
          if (seen.has(m[1])) return `# ${line}`;
          seen.add(m[1]);
          return `${m[1]}=${values[m[1]]}`;
        });
        const missing = Object.keys(values).filter(k => !seen.has(k));
        if (missing.length) {
          if (out.length && out[out.length - 1] === "") out.pop();
          out.push("", "# AWS dev environment (scripts/aws/dev-db-tunnel.sh --write-env)", ...missing.map(k => `${k}=${values[k]}`), "");
        }
        fs.writeFileSync(e.FILE, out.join("\n"), { mode: 0o600 });
        console.log(`updated ${e.FILE}: ${Object.keys(values).join(", ")}`);'
    chmod 600 "${ENV_FILE}"
    if [[ -n "${BACKUP}" ]]; then chmod 600 "${BACKUP}"; echo "backup: ${BACKUP}"; fi
    echo "Open the tunnel (npm run db:tunnel:dev) before npm run dev; restart a running npm run dev"
    exit 0 ;;
esac

command -v session-manager-plugin >/dev/null || die "Session Manager plugin not installed (brew install --cask session-manager-plugin)"
HAVE_PG_ISREADY=0; command -v pg_isready >/dev/null && HAVE_PG_ISREADY=1

CLUSTER="$(output ClusterName)"; FAMILY="$(output TunnelTaskFamily)"
SUBNETS="$(output PrivateSubnetIds)"; SG="$(output TunnelSecurityGroupId)"; DB_HOST="$(output DatabaseEndpoint)"
DB_PORT="$(output DatabasePort)"; DB_INSTANCE="$(output DatabaseInstanceId)"; DB_INSTANCE="${DB_INSTANCE:-${DB_HOST%%.*}}"
[[ -n "${CLUSTER}" && -n "${FAMILY}" && -n "${SUBNETS}" && -n "${SG}" && -n "${DB_HOST}" ]] || die "could not read the stack outputs"
if nc -z localhost "${LOCAL_PORT}" 2>/dev/null; then die "localhost:${LOCAL_PORT} is in use (another tunnel?); use --port"; fi

TASK_ARN=""; OWN_TASK=0; SESSION_PID=""; STOPPING=0

stop_own_task() {
  if [[ ${OWN_TASK} -eq 1 && -n "${TASK_ARN}" ]]; then
    log "stopping task ${TASK_ARN##*/}"
    aws ecs stop-task --cluster "${CLUSTER}" --task "${TASK_ARN}" --reason "dev-db-tunnel closed" >/dev/null 2>&1 || true
  fi
}
cleanup() {
  STOPPING=1
  if [[ -n "${SESSION_PID}" ]]; then kill -TERM -- "-${SESSION_PID}" 2>/dev/null || kill -TERM "${SESSION_PID}" 2>/dev/null || true; fi
  stop_own_task
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP

task_state() {
  aws ecs describe-tasks --cluster "${CLUSTER}" --tasks "$1" \
    --query 'tasks[0].[lastStatus,containers[0].managedAgents[0].lastStatus,containers[0].runtimeId]' --output text 2>/dev/null \
    || echo "UNKNOWN None None"
}

# The dev instance is stopped every night (Dev stack schedule) and started here on demand.
db_state() {
  aws rds describe-db-instances --db-instance-identifier "${DB_INSTANCE}" \
    --query 'DBInstances[0].DBInstanceStatus' --output text 2>/dev/null || echo unknown
}
start_db() {
  local state; state="$(db_state)"
  while [[ "${state}" == stopping ]]; do log "dev database is stopping, waiting to start it..."; sleep 20; state="$(db_state)"; done
  if [[ "${state}" == stopped ]]; then
    aws rds start-db-instance --db-instance-identifier "${DB_INSTANCE}" >/dev/null || die "could not start the dev database ${DB_INSTANCE}"
    log "dev database was stopped (nightly stop): starting it, this takes 5-10 minutes"
  fi
}
wait_db() {
  local state i
  for i in $(seq 1 90); do
    state="$(db_state)"
    # unknown: the profile cannot read the instance state (older Dev stack); the tunnel itself will tell.
    [[ "${state}" == available || "${state}" == unknown ]] && return 0
    (( i % 4 == 1 )) && log "dev database: ${state}, waiting..."
    sleep 15
  done
  die "dev database ${DB_INSTANCE} not available after 20 minutes"
}

# A running tunnel task (this script's or another terminal's), or a new one.
ensure_task() {
  if [[ -n "${TASK_ARN}" ]]; then
    read -r STATUS _ _ <<<"$(task_state "${TASK_ARN}")"
    [[ "${STATUS}" == STOPPED ]] && { log "task ${TASK_ARN##*/} stopped"; TASK_ARN=""; OWN_TASK=0; }
  fi
  if [[ -z "${TASK_ARN}" ]]; then
    TASK_ARN="$(aws ecs list-tasks --cluster "${CLUSTER}" --family "${FAMILY}" --desired-status RUNNING \
      --query 'taskArns[0]' --output text 2>/dev/null || true)"
    if [[ -n "${TASK_ARN}" && "${TASK_ARN}" != None ]]; then
      log "reusing running task ${TASK_ARN##*/}"
    else
      TASK_ARN="$(aws ecs run-task --cluster "${CLUSTER}" --task-definition "${FAMILY}" --launch-type FARGATE --count 1 \
        --network-configuration "awsvpcConfiguration={subnets=[${SUBNETS}],securityGroups=[${SG}],assignPublicIp=DISABLED}" \
        --started-by "${STARTED_BY}" --enable-execute-command --query 'tasks[0].taskArn' --output text)"
      [[ -n "${TASK_ARN}" && "${TASK_ARN}" != None ]] || die "the tunnel task did not start"
      OWN_TASK=1
      log "started task ${TASK_ARN##*/} (stops itself after 12 h), waiting for it to be ready..."
    fi
  fi
  RUNTIME_ID=""
  for _ in $(seq 1 60); do
    read -r STATUS AGENT RUNTIME_ID <<<"$(task_state "${TASK_ARN}")"
    [[ "${STATUS}" == STOPPED ]] && { TASK_ARN=""; OWN_TASK=0; return 1; }
    [[ "${STATUS}" == RUNNING && "${AGENT}" == RUNNING && "${RUNTIME_ID}" != None ]] && return 0
    RUNTIME_ID=""
    sleep 5
  done
  return 1
}

# Watches the forward: pg_isready through the tunnel; three failures in a row end the session so the loop reconnects.
watchdog() {
  local fails=0
  while kill -0 "${SESSION_PID}" 2>/dev/null; do
    sleep 20
    if pg_isready -q -h localhost -p "${LOCAL_PORT}" -t 5 >/dev/null 2>&1; then fails=0; else fails=$((fails + 1)); fi
    if [[ ${fails} -ge 3 ]]; then
      log "tunnel not answering, reconnecting"
      kill -TERM -- "-${SESSION_PID}" 2>/dev/null || kill -TERM "${SESSION_PID}" 2>/dev/null || true
      return
    fi
  done
}

echo "  localhost:${LOCAL_PORT} -> ${DB_HOST}:${DB_PORT:-5432} (dev database, account ${ACCOUNT_ID})"
echo "  settings: bash scripts/aws/dev-db-tunnel.sh --write-env (.env.development.local)   Ctrl-C closes the tunnel"
start_db
BACKOFF=3
while [[ ${STOPPING} -eq 0 ]]; do
  if ! ensure_task; then
    log "tunnel task not ready, retrying in ${BACKOFF}s"
    sleep "${BACKOFF}"; BACKOFF=$(( BACKOFF < 60 ? BACKOFF * 2 : 60 )); continue
  fi
  wait_db
  set -m
  aws ssm start-session --target "ecs:${CLUSTER}_${TASK_ARN##*/}_${RUNTIME_ID}" \
    --document-name AWS-StartPortForwardingSessionToRemoteHost \
    --parameters "host=${DB_HOST},portNumber=${DB_PORT:-5432},localPortNumber=${LOCAL_PORT}" </dev/null &
  SESSION_PID=$!
  set +m
  log "tunnel open on localhost:${LOCAL_PORT}"
  STARTED_AT=${SECONDS}
  WATCHDOG_PID=""
  if [[ ${HAVE_PG_ISREADY} -eq 1 ]]; then watchdog & WATCHDOG_PID=$!; fi
  wait "${SESSION_PID}" 2>/dev/null || true
  [[ -n "${WATCHDOG_PID}" ]] && kill "${WATCHDOG_PID}" 2>/dev/null || true
  SESSION_PID=""
  [[ ${STOPPING} -eq 1 ]] && break
  # Stopped under an open tunnel (nightly stop): close instead of starting it again; reopening starts it.
  case "$(db_state)" in
    stopping|stopped) log "dev database stopped (nightly stop); closing the tunnel. Run it again to start the database."; exit 0 ;;
  esac
  # A session that lasted a while resets the backoff; one that dies at once (e.g. offline) backs off.
  if (( SECONDS - STARTED_AT > 60 )); then BACKOFF=3; else BACKOFF=$(( BACKOFF < 60 ? BACKOFF * 2 : 60 )); fi
  log "session ended, reconnecting in ${BACKOFF}s"
  sleep "${BACKOFF}"
done
