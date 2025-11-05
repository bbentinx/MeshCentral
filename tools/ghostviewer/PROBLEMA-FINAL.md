# Guia de diagnóstico para o Ghost Viewer

Este roteiro ajuda a confirmar por que o agente não está ingressando no relay mesmo com o Ghost Viewer conectado ao canal de controle.

## 1. Confirmar que o servidor encaminha o pedido de túnel
1. Execute o MeshCentral com depuração específica para o relay (por exemplo `node node_modules/meshcentral --debug relay,webrequest,agent`).
2. Reproduza o cenário tentando abrir a área de trabalho do nó enquanto o Ghost Viewer está ativo.
3. Procure pelas entradas `Relay:` no console para validar se o comando `meshrelay.ashx?p=2` foi enviado ao agente. A ausência dessas linhas indica que o pedido nem chegou a ser roteado.

> Dica: se não puder reiniciar o serviço, ajuste o campo `debug` em `config.json` para `"relay,webrequest,agent"` e recarregue a configuração.

## 2. Validar recebimento no agente
1. Habilite o despejo automático de logs adicionando `"agentLogDump": true` na seção `settings` do `config.json`.
2. Após reproduzir o problema, inspecione `meshcentral-data/agenterrorlogs.txt` e confirme se há mensagens do túnel para o node monitorado.
3. Quando possível, abra o console do agente e execute `meshagent -state` para verificar se o canal de desktop está sendo criado e interrompido imediatamente.

## 3. Manter uma sessão Desktop real como comparação
1. Abra a sessão de desktop pelo portal web com um operador real.
2. Confirme nos logs do servidor e do agente que o relay foi estabelecido corretamente.
3. Compare os blocos gerados durante a sessão humana com aqueles produzidos quando somente o Ghost Viewer está ativo, buscando diferenças nos parâmetros `usage`, `rights` e `consent` presentes nas mensagens.

## 4. Usar o Ghost Viewer em modo detalhado
1. Execute o utilitário com `--debug` para imprimir cada mensagem de controle e relay tratada pelo script.
2. Use `--logfile /caminho/ghostviewer.log` para persistir os registros e facilitar o cruzamento com os logs do servidor e do agente.
3. Revise o arquivo gerado para confirmar se a mensagem `Controle -> {"action":"msg","type":"tunnel",...}` foi enviada e se o retorno `Relay <- c` ou `Relay <- cr` chegou a ocorrer.

Seguindo estas etapas é possível identificar se o bloqueio está no encaminhamento feito pelo servidor, na recepção do agente ou no protocolo de handshake do relay.
