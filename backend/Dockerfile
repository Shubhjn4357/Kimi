FROM node:22-bookworm-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*

COPY package.json ./
RUN npm install --omit=dev && npm install tsx

# Download Obscura headless binary
RUN node node_modules/obscura-node/dist/utils/postinstall.js || true

COPY src ./src
COPY tsconfig.json ./

# Hugging Face Spaces exposes port 7860
ENV PORT=7860
EXPOSE 7860

CMD ["npx", "tsx", "src/index.ts"]
