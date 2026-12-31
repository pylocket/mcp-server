# Runs the PyLocket MCP server from npm over standard input and output:
#   docker build -t pylocket-mcp .
#   docker run -i --rm -e PYLOCKET_API_KEY pylocket-mcp
# It sees only the files in the container. To protect a file of yours, start the
# server on your own computer as the README says, or mount the file's folder.
FROM node:22-slim
RUN npm install -g @pylocket/mcp-server@1.3.1
USER node
ENTRYPOINT ["pylocket-mcp"]
