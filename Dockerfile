# The interface is built separately: its tools do not end up in the final image. It is the same for every processor, so it is built once, on the machine that builds.
FROM --platform=$BUILDPLATFORM node:24-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
COPY core/package.json core/
COPY server/package.json server/
COPY web/package.json web/
COPY bench/package.json bench/
RUN npm ci -w web --include-workspace-root=false
COPY web web
COPY core/src/shared core/src/shared
RUN npm run build

FROM node:24-slim
ENV NODE_ENV=production CARTAFOL_DATA=/data CARTAFOL_HOST=0.0.0.0 PORT=8080
WORKDIR /app
COPY package.json package-lock.json ./
COPY core/package.json core/
COPY server/package.json server/
COPY web/package.json web/
COPY bench/package.json bench/
# Search on this server only uses the processor: no CUDA, and nothing for other systems.
RUN ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci --omit=dev -w core -w server && npm cache clean --force \
  && cd node_modules/onnxruntime-node/bin/napi-v6 && find . -mindepth 1 -maxdepth 1 ! -name linux -exec rm -rf {} + \
  && find linux -mindepth 1 -maxdepth 1 ! -name "$(node -p process.arch)" -exec rm -rf {} +
COPY core/src core/src
COPY server/src server/src
COPY --from=web /app/web/dist web/dist
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:8080/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--disable-warning=ExperimentalWarning", "server/src/index.ts"]
