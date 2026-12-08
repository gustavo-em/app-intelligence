# Imagem do MCP server HTTP. Usada por qualquer host que aceite Docker.
# No Render usamos o runtime Node direto (ver render.yaml); este Dockerfile é a
# porta de saida pra Fly, Koyeb, Cloud Run ou a sua propria maquina.
FROM node:25-slim

WORKDIR /app
ENV NODE_ENV=production

# Dependencias primeiro: camada que so muda quando o package-lock muda.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY web ./web
# O indice vetorial vai DENTRO da imagem. Sem ele o server sobe vazio.
COPY data/reviews.json data/app-meta.json data/vectors.db ./data/

# Baixa e cacheia o modelo de embedding no BUILD, nao no primeiro request.
# Sem esta linha o primeiro usuario espera o download de ~60MB.
RUN node -e "import('./src/embeddings.ts').then(m => m.warmUp()).then(ms => console.log('modelo em cache em', ms, 'ms'))"

# Uma thread de inferencia: host pequeno tem pouca CPU e pouca RAM.
ENV EMBED_THREADS=1
EXPOSE 8787
CMD ["node", "src/http.ts"]
