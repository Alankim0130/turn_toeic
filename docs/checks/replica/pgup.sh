#!/bin/bash
# 로컬 검증용 PG 를 켠다 (꺼져 있을 때만). 자료 폴더는 postgres 사용자가 늘 열 수 있는 곳에 둔다 — 세션 임시 폴더는 권한이 다시 잠겨 서버가 죽었다.
D=/var/lib/postgresql/verify; S=/var/run/postgresql
mkdir -p $S && chown postgres:postgres $S
if [ ! -d $D/data ]; then su postgres -c "mkdir -p $D && /usr/lib/postgresql/16/bin/initdb -D $D/data -E UTF8 --locale=C.UTF-8 -U postgres >/dev/null"; fi
if ! psql -h $S -p 54329 -U postgres -Atc "select 1" postgres >/dev/null 2>&1; then
  rm -f $D/data/postmaster.pid
  su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D $D/data -o '-p 54329 -k $S -c listen_addresses= -c fsync=off' -l $D/log -w start" >/dev/null 2>&1
fi
psql -h $S -p 54329 -U postgres -Atc "select 'pg ok'" postgres
