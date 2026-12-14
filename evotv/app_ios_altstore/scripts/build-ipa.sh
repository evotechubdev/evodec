#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
REPOSITORY_DIR="$(cd "${PROJECT_DIR}/../.." && pwd)"
OUTPUT_DIR="${PROJECT_DIR}/output"
TEMP_BASE="${RUNNER_TEMP:-${TMPDIR:-/tmp}}"
BUILD_DIR="${TEMP_BASE%/}/evotv-ios-altstore-build"
APP_DIR="${BUILD_DIR}/Payload/EVOTV.app"
OUTPUT_IPA="${OUTPUT_DIR}/EVOTV-iOS-AltStore.ipa"
ICON_SOURCE="${REPOSITORY_DIR}/evotv/app/assets/icon-512.png"
RELEASE_FILE="${PROJECT_DIR}/release.properties"

IOS_VERSION="$(awk -F= '$1 == "app_ios" { print $2 }' "${RELEASE_FILE}" | tr -d '\r[:space:]')"
IOS_VERSION_CODE="$(awk -F= '$1 == "app_ios_cod_versao" { print $2 }' "${RELEASE_FILE}" | tr -d '\r[:space:]')"
if [[ ! "${IOS_VERSION}" =~ ^[0-9]{1,3}\.[0-9]{1,2}\.[0-9]{1,2}$ ]]; then
  echo "app_ios inválido em release.properties." >&2
  exit 1
fi
if [[ ! "${IOS_VERSION_CODE}" =~ ^[a-f0-9]{64}$ ]]; then
  echo "app_ios_cod_versao inválido em release.properties." >&2
  exit 1
fi

case "${BUILD_DIR}" in
  "${TEMP_BASE%/}"/*) ;;
  *) echo "Diretório temporário inesperado: ${BUILD_DIR}" >&2; exit 1 ;;
esac

rm -rf "${BUILD_DIR}"
mkdir -p "${APP_DIR}" "${OUTPUT_DIR}"

SDK_PATH="$(xcrun --sdk iphoneos --show-sdk-path)"
SWIFT_SOURCES=("${PROJECT_DIR}/Sources/"*.swift)
if [[ ! -e "${SWIFT_SOURCES[0]}" ]]; then
  echo "Nenhum arquivo Swift encontrado." >&2
  exit 1
fi

xcrun --sdk iphoneos swiftc \
  -sdk "${SDK_PATH}" \
  -target arm64-apple-ios16.0 \
  -swift-version 5 \
  -parse-as-library \
  -O \
  -module-name EVOTV \
  -emit-executable \
  "${SWIFT_SOURCES[@]}" \
  -framework AVFoundation \
  -framework AVKit \
  -framework Combine \
  -framework CryptoKit \
  -framework Foundation \
  -framework Security \
  -framework SwiftUI \
  -framework UIKit \
  -Xlinker -rpath \
  -Xlinker '@executable_path/Frameworks' \
  -o "${APP_DIR}/EVOTV"

cp "${PROJECT_DIR}/Info.plist" "${APP_DIR}/Info.plist"
plutil -replace CFBundleShortVersionString -string "${IOS_VERSION}" "${APP_DIR}/Info.plist"
plutil -replace EVOAppVersionCode -string "${IOS_VERSION_CODE}" "${APP_DIR}/Info.plist"
plutil -lint "${APP_DIR}/Info.plist"
chmod 755 "${APP_DIR}/EVOTV"

if [[ -f "${ICON_SOURCE}" ]]; then
  sips -z 120 120 "${ICON_SOURCE}" --out "${APP_DIR}/AppIcon60@2x.png" >/dev/null
  sips -z 180 180 "${ICON_SOURCE}" --out "${APP_DIR}/AppIcon60@3x.png" >/dev/null
  sips -z 152 152 "${ICON_SOURCE}" --out "${APP_DIR}/AppIcon76@2x.png" >/dev/null
  sips -z 167 167 "${ICON_SOURCE}" --out "${APP_DIR}/AppIcon83.5@2x.png" >/dev/null
fi

LOGO_SOURCE="${REPOSITORY_DIR}/evotv/app/assets/logo_evotv.png"
if [[ -f "${LOGO_SOURCE}" ]]; then
  cp "${LOGO_SOURCE}" "${APP_DIR}/logo_evotv.png"
fi

rm -f "${OUTPUT_IPA}"
(
  cd "${BUILD_DIR}"
  zip -qry "${OUTPUT_IPA}" Payload
)

unzip -tq "${OUTPUT_IPA}"
shasum -a 256 "${OUTPUT_IPA}" | tee "${OUTPUT_IPA}.sha256"
echo "IPA sem assinatura criado em ${OUTPUT_IPA}"
