// Configuracao do PM2 para rodar o Robo MH3 24h na VPS.
module.exports = {
  apps: [{
    name: 'robo-mh3',
    script: 'bot.js',
    cwd: __dirname,
    instances: 1,            // NUNCA mais de 1: duas copias derrubam a sessao (440)
    exec_mode: 'fork',
    autorestart: true,
    restart_delay: 10000,
    max_restarts: 1000,
    max_memory_restart: '600M',
    time: true,
    env: {
      NODE_ENV: 'production',
      TZ: 'America/Sao_Paulo',
      PORTA: '3000',
      PAINEL_HOST: '127.0.0.1',
    },
  }],
}
