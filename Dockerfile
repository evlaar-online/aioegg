# Ferrite's linux-x64 build needs glibc 2.38. libferrite_tracy.so fails on
# Debian 12 (glibc 2.36), which is what ghcr.io/sturdystubs/aioegg:production
# is. Debian 13 has glibc 2.41. The egg scripts still come from that image.
FROM ghcr.io/sturdystubs/aioegg:production AS egg

FROM debian:trixie-slim

ENV DEBIAN_FRONTEND=noninteractive

RUN dpkg --add-architecture i386 \
	&& apt-get update \
	&& apt-get install -y --no-install-recommends \
		ca-certificates \
		curl \
		unzip \
		jq \
		tzdata \
		iproute2 \
		util-linux \
		lib32gcc-s1 \
		lib32stdc++6 \
		libgdiplus \
		libsdl2-2.0-0:i386 \
	&& rm -rf /var/lib/apt/lists/*

ARG NODE_VERSION=20.20.2
RUN curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.gz" \
		| tar -xz -C /usr/local --strip-components=1 \
	&& node --version

COPY --from=egg /usr/local/lib/libkeepstdio.so /usr/local/lib/libkeepstdio.so
COPY --from=egg /node_modules/ws /node_modules/ws
COPY --from=egg /entrypoint.js /entrypoint.js
COPY --from=egg /js /js

COPY wrapper.js /wrapper.js
COPY wrapper-helpers.js /wrapper-helpers.js
COPY engine.js /engine.js
COPY engine-preload.js /engine-preload.js

RUN useradd -d /home/container -m container
USER container
ENV USER=container HOME=/home/container
WORKDIR /home/container

CMD ["node", "/engine-preload.js"]
