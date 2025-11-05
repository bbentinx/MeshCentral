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

- `--node` / `--id`: identificador completo do dispositivo (`node/<domínio>/<id>`). Repita a opção para monitorar vários nós.
- `--nodes`: lista separada por vírgulas com vários nós (ex.: `--nodes node/default/abc,node/default/def`).
- `--config`: arquivo JSON com parâmetros padrão e a lista de nós.
- `--url`: WebSocket de controle. Use o mesmo endereço exibido no MeshCtrl (`wss://host[:porta]/[domínio/]control.ashx`).
- `--loginuser` e `--loginpass`: credenciais administrativas. A senha também pode ser fornecida pelas variáveis `MC_GHOSTVIEWER_PASSWORD` ou `passwordEnv` definido no arquivo de configuração.
- `--token`: código 2FA, quando necessário.
- `--loginkey` / `--loginkeyfile` / `--logincookie`: alternativas de autenticação com chaves ou cookies pré-gerados.
- `--logindomain`: domínio usado com chaves de login.
- `--proxy`: URL de proxy HTTP/HTTPS.
- `--retry`: intervalo (ms) entre tentativas de reconexão; padrão 10000.
- `--insecure`: aceita certificados TLS autoassinados.
- `--debug`: liga mensagens detalhadas de controle e relay para diagnóstico.
- `--logfile`: registra toda a saída do Ghost Viewer em um arquivo (criado automaticamente se não existir).

## Arquivo de configuração

Para monitorar múltiplos dispositivos ou evitar passar credenciais pela linha de comando, crie um JSON simples:

```json
{
  "url": "wss://host/control.ashx",
  "loginuser": "gravador",
  "passwordEnv": "MC_GHOSTVIEWER_PASSWORD",
  "nodes": [
    "node/default/XXXXXXXX",
    "node/default/YYYYYYYY"
  ],
  "retry": 15000,
  "insecure": true
}
```

Em seguida execute:

```bash
MC_GHOSTVIEWER_PASSWORD=minha_senha \
node tools/ghostviewer/ghostviewer.js --config tools/ghostviewer/config.json
```

Qualquer argumento da linha de comando substitui o valor do arquivo. Também é possível misturar `--node` adicionais junto ao JSON.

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
- Para múltiplos nós, rode uma única instância com `--nodes` ou com um arquivo de configuração contendo a lista de dispositivos.
- Para investigações aprofundadas sobre por que o agente não entra no relay, consulte o guia `PROBLEMA-FINAL.md` na mesma pasta e ative `--debug`/`--logfile` para cruzar os logs do Ghost Viewer com os registros do servidor e do agente.

