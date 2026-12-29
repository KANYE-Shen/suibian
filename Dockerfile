FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# 只传入会公开到网页的选项，不复制运行时密钥。
ARG SUIBIAN_PROD=true
ARG SUIBIAN_API_BASE=
ARG BETA_FREE=true
ARG BETA_DAILY_REPORT_LIMIT=1
ARG ICP_BEIAN=
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 TZ=Asia/Shanghai
COPY --from=build /app/package.json /app/index.html /app/invite-recovery.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server ./server
COPY --from=build /app/src ./src
RUN mkdir -p server/data server/logs && chown node:node server/data server/logs
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/v3/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/server.mjs"]
