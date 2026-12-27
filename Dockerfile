# L'interface se construit à part : ses outils n'entrent pas dans l'image finale.
FROM node:24-slim AS web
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
RUN npm ci --omit=dev -w core -w server && npm cache clean --force
COPY core/src core/src
COPY server/src server/src
COPY --from=web /app/web/dist web/dist
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:8080/api/sante').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--disable-warning=ExperimentalWarning", "server/src/index.ts"]
