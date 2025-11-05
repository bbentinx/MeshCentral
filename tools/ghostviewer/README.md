# Ghost Viewer

Ferramenta em linha de comando que mantém um "espectador fantasma" conectado ao MeshCentral para um nó específico. O objetivo é evitar que a sessão de área de trabalho seja encerrada quando não há operadores, garantindo que a gravação automática permaneça ativa enquanto o agente estiver online.

## Requisitos

- Node.js (mesma versão utilizada pelo servidor MeshCentral).
- Dependências já fornecidas pelo projeto (`minimist`, `ws`).
- Caso utilize proxy, instale também `https-proxy-agent` (`npm install https-proxy-agent`).

## Uso básico

```bash
node tools/ghostviewer/ghostviewer.js \
  --url wss://seu-servidor/control.ashx \
  --loginuser admin \
  --loginpass sua_senha \
  --node node/dominio/identificador
```

Parâmetros principais:

- `--node` (obrigatório): identificador completo do dispositivo (`node/<domínio>/<id>`).
- `--url`: WebSocket de controle. Use o mesmo endereço exibido no MeshCtrl (`wss://host[:porta]/[domínio/]control.ashx`).
- `--loginuser` e `--loginpass`: credenciais administrativas. A senha também pode ser fornecida pela variável de ambiente `MC_GHOSTVIEWER_PASSWORD`.
- `--token`: código 2FA, quando necessário.
- `--loginkey` ou `--loginkeyfile`: alternativa a usuário/senha utilizando chaves pré-geradas.
- `--logindomain`: domínio usado com chaves de login.
- `--proxy`: URL de proxy HTTP/HTTPS.
- `--retry`: intervalo (ms) entre tentativas de reconexão; padrão 10000.
- `--insecure`: aceita certificados TLS autoassinados.

## Execução contínua

1. Crie uma conta de serviço no MeshCentral com permissão de acesso ao nó que deseja monitorar.
2. No arquivo `config.json`, habilite a gravação automática de desktop (`sessionrecording`) para o domínio.
3. Execute o Ghost Viewer usando a conta de serviço. O processo mantém a sessão ativa e reconecta automaticamente após falhas de rede ou reinícios do agente.
4. Para rodar em segundo plano no Linux, utilize ferramentas como `systemd`, `pm2` ou `screen`. Um exemplo de unidade `systemd`:

```
[Unit]
Description=MeshCentral Ghost Viewer
After=network-online.target

[Service]
WorkingDirectory=/opt/meshcentral
ExecStart=/usr/bin/node tools/ghostviewer/ghostviewer.js --url wss://host/control.ashx --loginuser gravador --loginpass ****** --node node/default/XXXXXXXX
Restart=always
RestartSec=5
Environment=MC_GHOSTVIEWER_PASSWORD=******

[Install]
WantedBy=multi-user.target
```

Habilite com `systemctl enable --now ghostviewer.service`.

## Dicas

- O script responde às mensagens de controle (ping/pong) e permanece em modo somente visualização, sem enviar mouse/teclado.
- Novas credenciais `auth` são solicitadas periodicamente para evitar expiração de cookies.
- Caso o servidor utilize certificados válidos, remova `--insecure` para habilitar a verificação TLS.
- Para múltiplos nós, execute uma instância por dispositivo.

