FROM node:20-bullseye

RUN apt-get update && apt-get install -y libreoffice && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json tsconfig*.json nest-cli.json ./
RUN npm install

COPY src ./src

RUN npm run build

EXPOSE 5000

CMD ["node", "dist/main.js"]
