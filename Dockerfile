FROM ghcr.io/sturdystubs/aioegg:production
COPY wrapper.js /wrapper.js
COPY wrapper-helpers.js /wrapper-helpers.js
COPY engine.js /engine.js
COPY engine-preload.js /engine-preload.js
CMD ["node", "/engine-preload.js"]
