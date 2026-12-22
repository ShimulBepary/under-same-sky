import { defineConfig, loadEnv } from 'vite';

// In dev, serve api/ai.js the way Vercel does in production.
export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  return {
    build: { rollupOptions: { input: { main: 'index.html', play: 'play.html', world: 'world.html' } } },
    plugins: [
      {
        name: 'local-api',
        configureServer(server) {
          server.middlewares.use('/api/ai', async (req, res) => {
            res.status = (c) => ((res.statusCode = c), res);
            res.json = (o) => (res.setHeader('Content-Type', 'application/json'), res.end(JSON.stringify(o)));
            try {
              let body = '';
              for await (const c of req) body += c;
              req.body = body ? JSON.parse(body) : {};
            } catch {
              return res.status(400).json({ error: 'Bad JSON' });
            }
            const { default: handler } = await server.ssrLoadModule('/api/ai.js');
            return handler(req, res);
          });
        },
      },
    ],
  };
});
