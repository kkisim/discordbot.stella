FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends fonts-noto-cjk ca-certificates && apt-get clean
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && mkdir -p /app/data && chown node:node /app/data
COPY assets/ ./assets/
COPY src/ ./src/
ENV NODE_ENV=production STELLA_DATA_DIR=/app/data
USER node
CMD ["node","src/index.js"]
