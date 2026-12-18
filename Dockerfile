FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --chown=node:node . .
RUN mkdir -p /app/database && chown -R node:node /app/database
USER node
VOLUME ["/app/database"]
EXPOSE 8000
CMD ["node", "server.js"]
