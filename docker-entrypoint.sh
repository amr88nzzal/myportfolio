#!/bin/sh
# Volumes created by older images belong to root: hand them to the unprivileged user,
# then run the server as "node" so a compromised process cannot modify the image or the host mounts as root.
set -e
if [ "$(id -u)" = "0" ]; then
  chown -R node:node /app/data /app/src/assets/images
  exec su-exec node "$@"
fi
exec "$@"
