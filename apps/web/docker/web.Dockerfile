# The website. Build from the repository root: docker build -f apps/web/docker/web.Dockerfile .
FROM node:24-alpine AS build
WORKDIR /web
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY apps/web/index.html apps/web/vite.config.ts apps/web/tsconfig*.json ./
COPY apps/web/public public
COPY apps/web/src src
# /api is on the same address as the page, so localhost and 127.0.0.1 both work.
RUN VITE_API_URL=/api npx vite build

FROM nginx:1.29-alpine
COPY apps/web/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /web/dist /usr/share/nginx/html
HEALTHCHECK --interval=10s --timeout=4s --start-period=20s --start-interval=1s CMD ["wget", "-qO", "/dev/null", "http://127.0.0.1/"]
