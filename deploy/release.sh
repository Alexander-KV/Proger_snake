#!/usr/bin/env bash
set -euo pipefail

project=/root/project
release=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
[[ $(dirname -- "$release") == "$project/releases" ]]
umask 077
exec 9>"$project/.deploy.lock"
flock 9

export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d)
trap 'rm -rf -- "$DOCKER_CONFIG"' EXIT

compose() {
    local directory=$1
    shift
    docker compose --project-name snake-arena \
        --env-file "$project/runtime.env" --env-file "$directory/images.env" \
        --file "$directory/compose.yaml" "$@"
}

ready() {
    compose "$1" up --detach --wait --wait-timeout 75 &&
        curl --noproxy '*' --fail --silent --show-error --retry 5 --retry-connrefused \
            --max-time 8 http://172.30.58.2/api/health &&
        curl --noproxy '*' --fail --silent --show-error --max-time 8 \
            http://172.30.58.2/ >/dev/null
}

previous=$(readlink -f "$project/current" || true)
docker login ghcr.io --username "$1" --password-stdin
compose "$release" config --quiet
compose "$release" pull

if ready "$release"; then
    ln -sfn -- "$release" "$project/.current-next"
    mv -Tf -- "$project/.current-next" "$project/current"
    printf '\nРелиз установлен.\n'
    exit 0
fi

printf '\nРелиз не прошёл проверку.\n' >&2
compose "$release" ps >&2 || true
if [[ -n "$previous" && -f "$previous/compose.yaml" ]]; then
    if ready "$previous"; then
        printf '\nПредыдущий релиз восстановлен.\n' >&2
    else
        printf '\nПроверка предыдущего релиза завершилась ошибкой.\n' >&2
    fi
else
    compose "$release" down
fi
exit 1
