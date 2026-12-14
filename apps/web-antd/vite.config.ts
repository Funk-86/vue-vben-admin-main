import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from '@vben/vite-config';

function isSsePath(url?: string, method?: string) {
  if (!url) return false;
  // 仅真正的 SSE：/notifications/stream（不要误伤 /stream-ticket）
  if (/\/notifications\/stream(\?|$)/.test(url)) return true;
  if (url.includes('/opening')) return true;
  // POST /interviews/{id}/messages 才是 SSE；GET 同路径是普通 JSON
  if (/\/interviews\/\d+\/messages/.test(url) && method?.toUpperCase() === 'POST') {
    return true;
  }
  return false;
}

export default defineConfig(async () => {
  return {
    application: {},
    vite: {
      plugins: [basicSsl()],
      server: {
        // HTTPS + host:true → 局域网可用 https://10.36.98.96:5666（摄像头需安全上下文）
        host: true,
        port: 5666,
        strictPort: true,
        // Chrome 默认禁用 unload；部分依赖仍会注册，同源放行避免面试间控制台 Violation
        headers: {
          'Permissions-Policy': 'unload=(self)',
        },
        proxy: {
          '/api': {
            changeOrigin: true,
            target: 'http://127.0.0.1:8080',
            ws: true,
            // SSE 长连接：禁止代理缓冲，避免 HTTPS/HTTP2 下 ERR_HTTP2_PROTOCOL_ERROR
            configure: (proxy) => {
              proxy.on('proxyReq', (proxyReq, req) => {
                if (isSsePath(req.url, req.method)) {
                  proxyReq.setHeader('Accept', 'text/event-stream');
                }
              });
              proxy.on('proxyRes', (proxyRes, req) => {
                if (!isSsePath(req.url, req.method)) return;
                proxyRes.headers['cache-control'] = 'no-cache, no-transform';
                proxyRes.headers['x-accel-buffering'] = 'no';
                proxyRes.headers['connection'] = 'keep-alive';
                // 流式响应不能带 content-length，否则 HTTP/2 会 PROTOCOL_ERROR
                delete proxyRes.headers['content-length'];
              });
            },
          },
        },
      },
    },
  };
});
