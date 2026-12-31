# Builds the PyLocket MCP server from this source and runs it over standard input and output:
#   docker build -t pylocket-mcp .
#   docker run -i --rm -e PYLOCKET_API_KEY pylocket-mcp
# It sees only the files in the container. To protect a file of yours, start the
# server on your own computer as the README says, or mount the file's folder.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci --ignore-scripts
COPY src ./src
RUN npx --no-install tsc && npm prune --omit=dev --ignore-scripts

FROM node:22-slim
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
ENTRYPOINT ["node", "/app/dist/index.js"]
