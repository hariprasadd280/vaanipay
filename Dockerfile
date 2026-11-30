FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000

# No npm dependencies: the app uses only Node's standard library.
COPY package.json ./
COPY server.js ./
COPY src ./src
COPY data ./data
COPY public ./public

USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "server.js"]
