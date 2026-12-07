FROM node:22-alpine
RUN apk add --no-cache font-dejavu
WORKDIR /app
COPY cloudrun/package.json ./
RUN npm install --omit=dev
COPY cloudrun/*.mjs ./
COPY strategy/my_strategy.mjs ./my_strategy.mjs
RUN node selftest.mjs
ENTRYPOINT ["node"]
CMD ["bot.mjs"]
