FROM node:22.22.1-bookworm-slim
WORKDIR /opt/builder
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund && npm cache clean --force && ln -s /opt/builder/node_modules /node_modules
COPY vite.config.mjs ./
ENV HOME=/tmp NODE_OPTIONS=--max-old-space-size=220
ENTRYPOINT ["/bin/sh","-ec","cp -R /source/. /work/ && cd /work && node /opt/builder/node_modules/vite/bin/vite.js build --base=./ --config /opt/builder/vite.config.mjs --configLoader native --outDir /out --emptyOutDir"]
