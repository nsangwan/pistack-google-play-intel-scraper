FROM apify/actor-node:22 AS build
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM apify/actor-node:22
ENV NODE_ENV=production NODE_OPTIONS=--max-old-space-size=144
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /usr/src/app/dist ./dist
COPY .actor ./.actor
CMD ["npm", "start"]
