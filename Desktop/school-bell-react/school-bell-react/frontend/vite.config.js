import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function faviconIcoRedirect() {
  const sendIcoRedirect = (res) => {
    res.statusCode = 302;
    res.setHeader('Location', '/favicon.svg');
    res.end();
  };
  return {
    name: 'favicon-ico-redirect',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === '/favicon.ico') {
          sendIcoRedirect(res);
          return;
        }
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === '/favicon.ico') {
          sendIcoRedirect(res);
          return;
        }
        next();
      });
    },
  };
}

function attachApiProxyError(proxy) {
  proxy.on('error', (_err, _req, res) => {
    if (res.headersSent || typeof res.writeHead !== 'function') return;
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error:
          'API backend is not running on port 4000. Run start-dev.bat or: cd school-bell-react && npm run dev',
      }),
    );
  });
}

export default defineConfig({
  plugins: [
    react(),
    faviconIcoRedirect(),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
        secure: false,
        configure: (proxy) => attachApiProxyError(proxy),
      },
    },
  },
  preview: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
        secure: false,
        configure: (proxy) => attachApiProxyError(proxy),
      },
    },
  },
});
