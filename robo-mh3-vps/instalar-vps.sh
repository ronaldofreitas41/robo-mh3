#!/usr/bin/env bash
# Instala e deixa o Robo MH3 rodando 24h na VPS (Ubuntu/Debian).
# Uso, dentro da pasta do robo na VPS:   bash instalar-vps.sh
set -euo pipefail
cd "$(dirname "$0")"

SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"

echo "==> Instalando Node.js 22 (se necessario)"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  $SUDO apt-get update
  $SUDO apt-get install -y curl ca-certificates
  curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO -E bash -
  $SUDO apt-get install -y nodejs
fi
node -v

echo "==> Fuso horario de Sao Paulo (horario de atendimento)"
$SUDO timedatectl set-timezone America/Sao_Paulo 2>/dev/null || true

echo "==> Instalando dependencias do robo"
npm install --omit=dev

echo "==> Instalando PM2"
command -v pm2 >/dev/null || $SUDO npm install -g pm2

echo "==> Iniciando o robo"
pm2 delete robo-mh3 >/dev/null 2>&1 || true
pm2 start ecosystem.config.js
pm2 save

echo "==> Ligando o robo automaticamente quando a VPS reiniciar"
$SUDO env PATH="$PATH:$(dirname "$(command -v node)")" "$(command -v pm2)" startup systemd -u "$(whoami)" --hp "$HOME"
pm2 save

echo
echo "PRONTO. Comandos uteis:"
echo "  pm2 logs robo-mh3      (ver o robo / QR Code no terminal)"
echo "  pm2 restart robo-mh3   (reiniciar)"
echo "  pm2 status             (ver se esta rodando)"
