// PM2 (alternativa a systemd): pm2 start deploy/ecosystem.config.cjs && pm2 save
module.exports = {
  apps: [
    { name: 'intranet-api', cwd: './apps/api', script: 'dist/index.js', node_args: '--env-file=../../.env', max_memory_restart: '512M' },
    { name: 'intranet-web', cwd: './apps/web', script: 'node_modules/next/dist/bin/next', args: 'start --port 3000 --hostname 127.0.0.1', env: { NODE_ENV: 'production' }, max_memory_restart: '512M' },
  ],
};
