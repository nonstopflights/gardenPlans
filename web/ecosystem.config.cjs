// pm2 processes for the garden web app. Secrets come from web/.env.local,
// which server/index.ts loads itself, so none are listed here.
//
//   Develop (API on :8787 + Vite on :5173, both reload on change):
//     pm2 start ecosystem.config.cjs --only garden-api,garden-vite
//
//   Run the built app (npm run build first), serving everything on :8787:
//     pm2 start ecosystem.config.cjs --only garden-web
//
//   pm2 logs garden-api   ·   pm2 stop all   ·   pm2 delete all

module.exports = {
  apps: [
    {
      name: 'garden-api',
      cwd: __dirname,
      script: 'node_modules/.bin/tsx',
      args: 'watch server/index.ts',
      interpreter: 'none',
      autorestart: true,
    },
    {
      name: 'garden-vite',
      cwd: __dirname,
      script: 'node_modules/.bin/vite',
      interpreter: 'none',
      autorestart: true,
    },
    {
      name: 'garden-web',
      cwd: __dirname,
      script: 'dist-server/index.js',
      env: { NODE_ENV: 'production' },
      autorestart: true,
      max_restarts: 10,
    },
  ],
}
