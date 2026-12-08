# Phase 0 pinned Pi sandbox.
#
# Reproduces the local image used for every Phase 0 probe:
#   docker build -f docker/pi-sandbox.Dockerfile -t pi-sandbox:1.8.0 .
#
# Captured image identity (must match after rebuild):
#   pi-sandbox:1.8.0  sha256:c6d7d4ccec204a521131b49f61eec9d53338ef84be068ff0dccdd2c4cdf30746
#   0.8 GiB, created 2026-12-07T19:16:33Z
#
# The image is deliberately credential-free. API keys are passed at run time
# with `docker run --env-file .env`, never baked into a layer.
FROM node:24-bookworm-slim

ARG PI_VERSION=1.8.0
ENV PI_VERSION=${PI_VERSION}

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        bash \
        ca-certificates \
        curl \
        git \
        ripgrep \
        python3 \
    && rm -rf /var/lib/apt/lists/*

RUN npm install -g --ignore-scripts @earendil-works/pi-coding-agent@${PI_VERSION}

WORKDIR /workspace

ENTRYPOINT ["pi"]
