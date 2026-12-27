FROM node:24-alpine

WORKDIR /app

COPY package.json ./
COPY scripts ./scripts
COPY server ./server
COPY public ./public

RUN mkdir -p /app/data/uploads /app/data/backups

ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/app/data
ENV SHOW_DEMO_HINT=false

EXPOSE 3000

CMD ["node", "server/index.js"]
