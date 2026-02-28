FROM node:22

WORKDIR /app

# Install dependencies (including devDeps for tsx + vite build)
COPY package.json package-lock.json ./
RUN npm ci

# Copy source and build frontend
COPY . .
RUN npm run build

# Data directory for SQLite DB and bunq context
RUN mkdir -p /data

ENV NODE_ENV=production
ENV DB_PATH=/data/finance.db
ENV BUNQ_CONTEXT_PATH=/data/.bunq-context.json
ENV PORT=3001

EXPOSE 3001

CMD ["npm", "start"]
