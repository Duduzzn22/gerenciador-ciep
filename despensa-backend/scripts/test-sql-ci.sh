#!/usr/bin/env bash
# Somente o container local iniciado pelo job GitHub Actions.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${POSTGRES_CI_CONTAINER:?Informe o ID do container descartável do job}"
if [[ ! "$POSTGRES_CI_CONTAINER" =~ ^[a-f0-9]{12,64}$ ]]; then
  echo "ID de container inválido" >&2; exit 1
fi
test "$(docker inspect --format '{{.Config.Image}}' "$POSTGRES_CI_CONTAINER")" = "postgres:16"
failures=()
shopt -s nullglob
tests=(test-*.sql)
(("${#tests[@]}" > 0)) || { echo "Nenhum teste SQL"; exit 1; }
for i in "${!tests[@]}"; do
  file="${tests[$i]}"
  db="despensa_ci_$i"
  echo "::group::$file"
  if docker exec "$POSTGRES_CI_CONTAINER" createdb -U postgres "$db" &&
     docker exec -i "$POSTGRES_CI_CONTAINER" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$db" < stub-auth.sql &&
     docker exec -i "$POSTGRES_CI_CONTAINER" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$db" < schema.sql &&
     docker exec -i "$POSTGRES_CI_CONTAINER" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$db" < fix-unidades-tabela.sql &&
     docker exec -i "$POSTGRES_CI_CONTAINER" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$db" < "$file"; then
    echo "PASSOU: $file"
  else
    failures+=("$file")
    echo "::error::Falhou: $file"
  fi
  echo "::endgroup::"
done
echo "$((${#tests[@]}-${#failures[@]}))/${#tests[@]} testes SQL aprovados."
if (("${#failures[@]}" > 0)); then printf 'Falhas: %s\n' "${failures[@]}"; exit 1; fi
