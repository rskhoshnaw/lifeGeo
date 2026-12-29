#!/usr/bin/env bash
# Runs one part of the database tests, so CI can run the parts side by side: db-test-shard.sh <part> <parts> <results folder>.
# Every test method belongs to exactly one part (its place in the sorted list). The number of test cases of the whole suite is written to
# <results folder>/listed-<part>.txt; CI checks that the parts together ran exactly that many. The tests of one part still run one by one, against its own database.
set -euo pipefail
part=$1 parts=$2 out=$3
project=tests/LifeDrop.Database.Tests/LifeDrop.Database.Tests.csproj
mkdir -p "$out"
dotnet build "$project" --nologo -v quiet
listed=$(dotnet test "$project" --no-build --list-tests | sed -n 's/^    //p')
[ -n "$listed" ] || { echo "no tests listed" >&2; exit 1; }
echo "$listed" | wc -l | tr -d ' ' > "$out/listed-$part.txt"
# A theory is listed once per case; it is picked by its method, with all its cases.
filter=$(echo "$listed" | sed 's/(.*//' | LC_ALL=C sort -u | awk -v p="$part" -v n="$parts" 'NR % n == p % n' | sed 's/^/FullyQualifiedName=/' | paste -sd'|' -)
dotnet test "$project" --no-build --filter "$filter" --logger "trx;LogFileName=test_results_$part.trx" --results-directory "$out"
