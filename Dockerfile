FROM node:lts-alpine

WORKDIR /app

COPY package.json server.js index.html styles.css ./
COPY src ./src

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

USER node

CMD ["npm", "start"]
