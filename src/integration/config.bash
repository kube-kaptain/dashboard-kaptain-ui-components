#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
#
# What the integration checks run on. Sourced by run, on the host, so nothing
# here that bash 3.2 does not have.
# shellcheck disable=SC2034 # Every one of these is read by run

# Where the stand-in listens. The checks reach it on this machine alone. A
# demo listens wherever it is told to.
PORT="${INTEGRATION_PORT:-8870}"

# The image the page is built in. Left empty, it is the one the last build
# of the package ran in, which that build wrote down: so the page is built by
# the same node and beside the same packages as the package itself.
BUILDER_IMAGE="${INTEGRATION_BUILDER_IMAGE:-}"

# A built site to look at in place of the page built here: the standalone
# site's, say, to check the components as they are shipped, fonts and all.
# Left empty, the page is built from the components' source.
SITE="${INTEGRATION_SITE:-}"
