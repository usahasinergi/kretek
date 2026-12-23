FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY worker.js ./
ENV NODE_ENV=production
CMD ["npm", "start"]
