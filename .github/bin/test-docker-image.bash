#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
#
# test-docker-image.bash - postDockerTests hook: check each built image holds
# the package, and that the package holds what a host needs.
#
# The image has nothing in it to run. The package is copied out of a
# container that is made and never started, which is also how a build that
# uses the image gets at it.
#
# Inputs (environment variables):
#   DOCKER_IMAGE_FULL_URI - The image built, without its platform suffix
#   DOCKER_PLATFORM       - The platforms built, comma separated
#   IMAGE_BUILD_COMMAND   - podman or docker (default: docker)
#   OUTPUT_SUB_PATH       - Build output directory (default: kaptain-out)
#
set -euo pipefail

DOCKER_IMAGE_FULL_URI="${DOCKER_IMAGE_FULL_URI:?DOCKER_IMAGE_FULL_URI is required}"
DOCKER_PLATFORM="${DOCKER_PLATFORM:?DOCKER_PLATFORM is required}"
IMAGE_BUILD_COMMAND="${IMAGE_BUILD_COMMAND:-docker}"
OUTPUT_SUB_PATH="${OUTPUT_SUB_PATH:-kaptain-out}"

PACKAGE_FILE="dashboard-kaptain-ui-components.tgz"

fail() {
  echo "FAILED: $1" >&2
  exit 1
}

IFS=',' read -r -a platforms <<< "${DOCKER_PLATFORM}"

for platform in "${platforms[@]}"; do
  suffix="${platform//\//-}"
  image="${DOCKER_IMAGE_FULL_URI}-${suffix}"
  work_dir="${OUTPUT_SUB_PATH}/test-docker-image/${suffix}"
  mkdir -p "${work_dir}"

  echo "--- ${image}"
  # The image has no command of its own, and create wants one named
  container=$("${IMAGE_BUILD_COMMAND}" create --platform "${platform}" "${image}" /nothing)
  "${IMAGE_BUILD_COMMAND}" cp "${container}:/${PACKAGE_FILE}" "${work_dir}/${PACKAGE_FILE}"
  "${IMAGE_BUILD_COMMAND}" rm "${container}" > /dev/null

  listing=$(tar -tzf "${work_dir}/${PACKAGE_FILE}")
  for wanted in package/package.json package/dist/index.js package/dist/style.css package/dist/types/index.d.ts; do
    grep -qx "${wanted}" <<< "${listing}" || fail "${wanted} is not in the package of ${image}"
  done
  # Nothing but the built package belongs in it
  if grep -q -e '^package/src/' -e '^package/test/' -e 'node_modules' <<< "${listing}"; then
    fail "the package of ${image} holds more than what was built"
  fi
  echo "  package holds its module, stylesheet and types"
done

echo "Image tests passed"
