#!/usr/bin/env bash
set -euo pipefail
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
export TEST_ROOT="$fixture" TEST_SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
mkdir -p "$fixture/bin" "$fixture/shared" "$fixture/releases/previous/deploy/hostinger"
touch "$fixture/shared/runtime.env" "$fixture/releases/previous/deploy/hostinger/compose.yaml"
cat > "$fixture/shared/runtime.env" <<'ENV'
PUBLIC_SUPABASE_PUBLISHABLE_KEY=test_public_key
SUPABASE_ANON_KEY=test_legacy_public_key
SELLIO_INTEGRATION_ENCRYPTION_KEY=test_integration_key
MAILBOX_ENCRYPTION_KEY=test_mailbox_key
ENV
echo RELEASE=previous > "$fixture/releases/previous/release.env"
ln -s "$fixture/releases/previous" "$fixture/current"
sed "s|^root=/opt/sellnexo$|root=$fixture|" deploy/hostinger/deploy-release.sh > "$fixture/deploy.sh"
cat > "$fixture/bin/docker" <<'MOCK'
#!/usr/bin/env bash
echo "$*" >> "$TEST_ROOT/docker.log"
if [[ "$1" == login ]]; then cat >/dev/null; exit 0; fi
if [[ "$*" == *"$TEST_SHA"* && "$*" == *' up '* && "${FAIL_DEPLOY:-0}" == 1 ]]; then exit 1; fi
MOCK
cat > "$fixture/bin/curl" <<'MOCK'
#!/usr/bin/env bash
while (( $# )); do
  if [[ "$1" == -o ]]; then shift; echo 'name: sellnexo' > "$1"; fi
  shift
done
MOCK
chmod +x "$fixture/bin/"*
export PATH="$fixture/bin:$PATH"
if SSH_ORIGINAL_COMMAND=whoami bash "$fixture/deploy.sh" </dev/null; then exit 1; fi
if printf 'invalid token\n' | SSH_ORIGINAL_COMMAND="deploy $TEST_SHA" bash "$fixture/deploy.sh"; then exit 1; fi
[[ ! -e "$fixture/docker.log" ]]
if printf 'test_token\n' | FAIL_DEPLOY=1 SSH_ORIGINAL_COMMAND="deploy $TEST_SHA" bash "$fixture/deploy.sh"; then exit 1; fi
[[ $(readlink -f "$fixture/current") == "$fixture/releases/previous" ]]
grep -q 'previous/release.env.* up ' "$fixture/docker.log"
printf 'test_token.part-with-hyphen.signature' | SSH_ORIGINAL_COMMAND="deploy $TEST_SHA" bash "$fixture/deploy.sh"
[[ $(readlink -f "$fixture/current") == "$fixture/releases/$TEST_SHA" ]]
maintenance_env="$fixture/releases/$TEST_SHA/deploy/hostinger/maintenance.env"
worker_env="$fixture/releases/$TEST_SHA/deploy/hostinger/worker.env"
grep -qx 'PUBLIC_SUPABASE_PUBLISHABLE_KEY=test_public_key' "$maintenance_env"
grep -qx 'SUPABASE_ANON_KEY=test_legacy_public_key' "$maintenance_env"
! grep -q '^SELLIO_INTEGRATION_ENCRYPTION_KEY=' "$maintenance_env"
! grep -q '^MAILBOX_ENCRYPTION_KEY=' "$maintenance_env"
grep -qx 'SELLIO_INTEGRATION_ENCRYPTION_KEY=test_integration_key' "$worker_env"
! grep -q '^MAILBOX_ENCRYPTION_KEY=' "$worker_env"
SSH_ORIGINAL_COMMAND="deploy $TEST_SHA" bash "$fixture/deploy.sh" </dev/null
echo 'PASS: rejected arbitrary command, restored failed deployment, promoted healthy release, skipped duplicate.'
