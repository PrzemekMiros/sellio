#!/usr/bin/env bash
# Installed by the administrator, invoked by a forced SSH command only.
set -Eeuo pipefail
umask 077
root=/opt/sellnexo
command=${SSH_ORIGINAL_COMMAND:-}
if [[ ! "$command" =~ ^deploy\ ([0-9a-f]{40})$ ]]; then
  echo 'Expected: deploy <40-character commit SHA>' >&2
  exit 64
fi
sha=${BASH_REMATCH[1]}
exec 9>"$root/deploy.lock"
flock -w 900 9
previous=$(readlink -f "$root/current")
release="$root/releases/$sha"
if [[ "$previous" == "$release" ]]; then echo "Already deployed: $sha"; exit 0; fi
[[ -f "$previous/release.env" && -f "$previous/deploy/hostinger/compose.yaml" ]]
IFS= read -r registry_token
[[ "$registry_token" =~ ^[A-Za-z0-9_]+$ ]]
temporary=$(mktemp -d)
export DOCKER_CONFIG="$temporary/docker"
mkdir -p "$DOCKER_CONFIG" "$release/deploy/hostinger"
changed=0
compose() { docker compose --env-file "$1/release.env" -f "$1/deploy/hostinger/compose.yaml" "${@:2}"; }
finish() {
  status=$?
  trap - EXIT
  if (( status != 0 && changed == 1 )); then
    echo "Deployment failed; restoring $previous" >&2
    if compose "$previous" up -d --no-build --remove-orphans --wait --wait-timeout 180; then
      echo 'Previous release restored.' >&2
    else
      echo 'ROLLBACK FAILED: administrator intervention required.' >&2
    fi
  fi
  rm -rf -- "$temporary"
  exit "$status"
}
trap finish EXIT
printf 'header = "Authorization: Bearer %s"\nheader = "Accept: application/vnd.github.raw+json"\n' "$registry_token" > "$temporary/curl.conf"
curl --fail --silent --show-error --connect-timeout 15 --max-time 60 --config "$temporary/curl.conf" \
  "https://api.github.com/repos/PrzemekMiros/sellio/contents/deploy/hostinger/compose.yaml?ref=$sha" \
  -o "$release/deploy/hostinger/compose.yaml"
printf '%s\n' "$registry_token" | docker login ghcr.io -u PrzemekMiros --password-stdin
unset registry_token
printf 'RELEASE=%s\n' "$sha" > "$release/release.env"
ln -sfn "$root/shared/runtime.env" "$release/deploy/hostinger/runtime.env"
compose "$release" config --quiet
compose "$release" pull
changed=1
compose "$release" up -d --no-build --remove-orphans --wait --wait-timeout 180
curl --fail --silent --show-error --max-time 15 --retry 5 --retry-delay 3 --retry-all-errors https://app.sellnexo.pl/api/health
curl --fail --silent --show-error --max-time 15 --retry 5 --retry-delay 3 --retry-all-errors -o /dev/null https://app.sellnexo.pl/logowanie
curl --fail --silent --show-error --max-time 15 --retry 5 --retry-delay 3 --retry-all-errors -o /dev/null https://sellnexo.pl/
ln -sfn "$release" "$root/current.next"
mv -Tf "$root/current.next" "$root/current"
changed=0
echo "Deployed: $sha"
