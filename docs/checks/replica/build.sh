#!/bin/bash
# 로컬 PG 에 마이그레이션 전부 재생 — 운영과 같은 틀(표 · 정책 · 함수 · 트리거)의 복제본을 만든다. 사용: build.sh [db이름]
# PG 는 pgup.sh 가 켠다 (소켓 /var/run/postgresql · 포트 54329).
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../../.." && pwd)"; DB=${1:-replica}
P="psql -h /var/run/postgresql -p 54329 -U postgres -q -v ON_ERROR_STOP=1"
"$HERE/pgup.sh" >/dev/null
$P -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB" 2>&1 | grep -v NOTICE
sed "s/:DBNAME/$DB/" "$HERE/00_stubs.sql" | $P -d $DB 2>&1 | grep -v "NOTICE\|^$" | head -5
n=0
for f in $(ls "$REPO"/supabase/migrations/*.sql | sort); do
  # pg_cron · pg_net 확장 줄만 뺀다 (대역 함수가 대신한다)
  out=$(sed -E '/^[[:space:]]*create extension if not exists (pg_cron|pg_net)/Id' "$f" | $P -d $DB --single-transaction 2>&1 | grep -v "NOTICE\|^$\|DETAIL\|HINT\|CONTEXT\|^LINE\|^ *\^\|QUERY\|PL/pgSQL")
  n=$((n+1))
  if echo "$out" | grep -qE "ERROR|FATAL|connection|server closed"; then echo "FAIL #$n $(basename $f)"; echo "$out" | head -6; exit 1; fi
done
echo "OK: $n 개 재생"
