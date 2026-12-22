#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
# Chromium's sandbox needs unprivileged user namespaces, which some distributions switch off (Ubuntu 24.04
# and newer, hardened kernels). An AppImage cannot fall back to the setuid helper, so the game would not
# start there at all. It only ever shows its own files: run it without the sandbox on such systems only.
here="$(dirname "$(readlink -f "$0")")"
sandbox=""
restricted="$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)"
if [ "$restricted" = 1 ] || ! unshare -Ur true 2>/dev/null; then sandbox="--no-sandbox"; fi
exec "$here/pac-party-bin" $sandbox "$@"
