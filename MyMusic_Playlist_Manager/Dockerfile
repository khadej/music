
FROM node:20-bookworm-slim

WORKDIR /app

RUN apt-get update && apt-get install -y g++ && rm -rf /var/lib/apt/lists/*

COPY . .

RUN g++ -std=c++17 -O2 playlist_engine.cpp -o playlist_engine

EXPOSE 3000

CMD ["node", "server.js"]
