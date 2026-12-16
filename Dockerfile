FROM node:24-bookworm-slim AS base
WORKDIR /app
COPY package.json package-lock.json ./
FROM base AS build
RUN npm ci --ignore-scripts --no-fund --no-audit
COPY index.html tsconfig.json playwright.config.ts vite.config.ts ./
COPY shared ./shared
COPY web ./web
COPY examples/rc-1.27/demo-8.json ./examples/rc-1.27/demo-8.json
COPY public ./public
RUN npm run build

FROM base AS deps
RUN npm ci --omit=dev --ignore-scripts --no-fund --no-audit && npm cache clean --force

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4317
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY shared ./shared
COPY server ./server
COPY vendor ./vendor
USER node
EXPOSE 4317
HEALTHCHECK --interval=20s --timeout=4s --start-period=3s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:4317/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","server/index.js"]
