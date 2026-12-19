#!/usr/bin/env bash
set -euo pipefail

# Skrip persiapan satu kali untuk VM Ubuntu 22.04/24.04 di Oracle Cloud (OCI) Always Free
# Mendukung arsitektur ARM64 (Ampere A1) maupun AMD64 (E2.1.Micro).

if [ "$(id -u)" -ne 0 ]; then
  echo "[setup-oci] Jalankan dengan sudo: sudo bash infra/cloud/setup-oci-vm.sh" >&2
  exit 1
fi

TARGET_USER="${SUDO_USER:-ubuntu}"

echo "[1/4] Memeriksa RAM & menambahkan swap 2 GB bila RAM < 2 GB..."
TOTAL_RAM_MB=$(awk '/MemTotal/ { printf "%d", $2/1024 }' /proc/meminfo)
if [ "$TOTAL_RAM_MB" -lt 2048 ] && [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  if ! grep -q '^/swapfile ' /etc/fstab; then
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
  echo "[OK] Swap 2 GB aktif (RAM terdeteksi ${TOTAL_RAM_MB} MB)."
else
  echo "[OK] RAM terdeteksi ${TOTAL_RAM_MB} MB (swap tidak perlu dibuat ulang)."
fi

echo "[2/4] Memasang Docker Engine & Docker Compose plugin..."
apt-get update -y
apt-get install -y ca-certificates curl gnupg git iptables-persistent
install -m 0755 -d /etc/apt/keyrings
if [ ! -f /etc/apt/keyrings/docker.asc ]; then
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
fi

ARCH=$(dpkg --print-architecture)
CODENAME=$(. /etc/os-release && echo "${VERSION_CODENAME}")
echo "deb [arch=${ARCH} signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${CODENAME} stable" \
  > /etc/apt/sources.list.d/docker.list

apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
if id "$TARGET_USER" >/dev/null 2>&1; then
  usermod -aG docker "$TARGET_USER"
fi
echo "[OK] Docker siap ($(docker --version))."

echo "[3/4] Membuka port HTTP (80) dan HTTPS (443) pada firewall Ubuntu OCI..."
for port in 80 443; do
  if ! iptables -C INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null; then
    # Sisipkan tepat di atas aturan REJECT bawaan image Ubuntu OCI
    REJECT_LINE=$(iptables -L INPUT --line-numbers -n | awk '/REJECT/ { print $1; exit }')
    if [ -n "${REJECT_LINE:-}" ]; then
      iptables -I INPUT "$REJECT_LINE" -p tcp --dport "$port" -m state --state NEW -j ACCEPT
    else
      iptables -I INPUT 1 -p tcp --dport "$port" -m state --state NEW -j ACCEPT
    fi
  fi
done
netfilter-persistent save || true
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp
  ufw allow 443/tcp
fi
echo "[OK] Port 80 & 443 terbuka di firewall OS."

echo "[4/4] Selesai!"
echo "Langkah berikutnya:"
echo "  1. Keluar lalu login SSH ulang (atau jalankan 'newgrp docker') agar grup docker aktif."
echo "  2. Pastikan port 80 & 443 juga dibuka di OCI Console -> VCN -> Security List -> Ingress Rules."
echo "  3. Salin infra/cloud/.env.cloud (termasuk APP_DOMAIN=<IP-strip>.sslip.io) lalu jalankan:"
echo "     docker compose -f infra/cloud/docker-compose.oci.yml --env-file infra/cloud/.env.cloud up -d --build"

