#!/usr/bin/env bash
# Upgrade (or install) Heeler on a Rancher to a published version.
#
#   RANCHER_URL=https://rancher.example RANCHER_TOKEN=token-xxxxx:yyyy scripts/upgrade.sh 0.1.2
#
# Waits for the version to be in the chart index on Pages, makes sure the ClusterRepo `heeler` points
# there, refreshes it, then runs the catalog install (first time) or upgrade action. The token needs
# admin rights on the local cluster.
set -euo pipefail

VERSION=${1:?usage: upgrade.sh <version>}
: "${RANCHER_URL:?set RANCHER_URL}" "${RANCHER_TOKEN:?set RANCHER_TOKEN}"
INDEX=https://marcelofukumoto.github.io/heeler
API="$RANCHER_URL/v1/catalog.cattle.io.clusterrepos"
H=(-sS -H "Authorization: Bearer $RANCHER_TOKEN" -H 'Content-Type: application/json')

for _ in $(seq 1 30); do
  curl -sS "$INDEX/index.yaml?$(date +%s)" | grep -qE "^[[:space:]]+version: ${VERSION}$" && break
  echo "waiting for $VERSION on $INDEX ..."; sleep 10
done

repo=$(curl "${H[@]}" "$API/heeler" || true)
if ! grep -q '"id":"heeler"' <<<"$repo"; then
  curl "${H[@]}" -X POST "$API" -d "{\"type\":\"catalog.cattle.io.clusterrepo\",\"metadata\":{\"name\":\"heeler\"},\"spec\":{\"url\":\"$INDEX\"}}" >/dev/null
  repo=$(curl "${H[@]}" "$API/heeler")
fi
# forceUpdate: the repo re-reads its index now instead of on its own schedule.
python3 -c 'import json,sys,datetime; r=json.loads(sys.argv[1]); r["spec"]["forceUpdate"]=datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"); print(json.dumps(r))' "$repo" |
  curl "${H[@]}" -X PUT "$API/heeler" --data @- >/dev/null
sleep 8

installed=$(curl "${H[@]}" "$RANCHER_URL/v1/catalog.cattle.io.apps/cattle-ui-plugin-system/heeler" | grep -c '"id":"cattle-ui-plugin-system/heeler"' || true)
action=$([ "$installed" = 1 ] && echo upgrade || echo install)
body="{\"charts\":[{\"chartName\":\"heeler\",\"version\":\"$VERSION\",\"releaseName\":\"heeler\",\"annotations\":{\"catalog.cattle.io/ui-source-repo-type\":\"cluster\",\"catalog.cattle.io/ui-source-repo\":\"heeler\"},\"resetValues\":false}],\"namespace\":\"cattle-ui-plugin-system\",\"noHooks\":false,\"timeout\":\"600s\",\"wait\":true}"
curl "${H[@]}" -X POST "$API/heeler?action=$action" -d "$body" | grep -o '"operationName":"[^"]*"' || { echo "$action failed"; exit 1; }

for _ in $(seq 1 30); do
  v=$(curl "${H[@]}" "$RANCHER_URL/v1/catalog.cattle.io.uiplugins/cattle-ui-plugin-system/heeler" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["spec"]["plugin"]["version"], d.get("status",{}).get("cacheState",""))' 2>/dev/null || true)
  echo "uiplugin: $v"
  [[ "$v" == "$VERSION cached" ]] && exit 0
  sleep 5
done
echo "the UIPlugin did not reach $VERSION cached"; exit 1
