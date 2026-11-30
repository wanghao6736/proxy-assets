#!/bin/sh
set -eu

if [ "$#" -ne 1 ]; then
    printf '%s\n' '用法：sh surge/refresh-substore.sh <活动 Surge 配置文件>' >&2
    exit 2
fi

profile=$1
surge_cli=$(command -v surge-cli || true)
surge_cli=${surge_cli:-/Applications/Surge.app/Contents/Applications/surge-cli}
password=$(/usr/bin/sed -nE 's/^[[:blank:]]*external-controller-access[[:blank:]]*=[[:blank:]]*([^@[:space:]]+)@127\.0\.0\.1:6165[[:space:]]*$/\1/p' "$profile")
if [ -z "$password" ]; then
    printf '%s\n' '活动配置缺少 127.0.0.1:6165 控制器设置。' >&2
    exit 1
fi

surge() {
    printf '%s\n' "$password" | "$surge_cli" --remote 127.0.0.1:6165 --password-stdin "$@"
}

resources=$(surge external-resource list)
for collection in surge-ai surge-general; do
    url="https://sub.store/download/collection/$collection?target=Surge&noFlow=true"
    key=$(printf '%s\n' "$resources" | awk -v url="$url" '
        /^[^[:space:]]/ { key = $0 ~ /\[policy-group, remote,/ ? $1 : "" }
        key && $1 == url { print key; exit }
    ')
    if [ -z "$key" ]; then
        printf 'Surge 当前配置没有加载 %s。\n' "$collection" >&2
        exit 1
    fi
    if result=$(surge external-resource update "$key" 2>&1) && [ "$result" = "$key: success" ]; then
        printf '%s 已刷新。\n' "$collection"
    else
        printf '%s 刷新失败，请在 Surge 的外部资源中查看状态。\n' "$collection" >&2
        exit 1
    fi
done
