# docker/Dockerfile — C64 Workshop containerized environment (devbox, web, server)

FROM node:24-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    TZ=UTC \
    C64WS_IN_CONTAINER=1

# Enable contrib for vice (c1541) and install system dependencies
RUN if [ -f /etc/apt/sources.list.d/debian.sources ]; then \
        sed -i 's/^Components: main$/Components: main contrib/' /etc/apt/sources.list.d/debian.sources; \
    fi && \
    apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates \
        curl \
        git \
        make \
        python3 \
        xz-utils \
        vice \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace

COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

EXPOSE 8000 3009

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["/bin/bash"]
