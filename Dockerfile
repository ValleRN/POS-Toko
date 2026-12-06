# Stage 1: Build React Frontend
FROM node:20-alpine AS builder

WORKDIR /app

COPY pos/package*.json ./
RUN npm ci --legacy-peer-deps || npm install --legacy-peer-deps

COPY pos/ ./
RUN PUBLIC_URL=/ npm run build

# Stage 2: Serve with Nginx
FROM nginx:alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/build /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
