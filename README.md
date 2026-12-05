# Atalaia

Companion local de League of Legends: mostra fila, alerta de partida, acompanha seleção/carregamento e exibe contexto de build no celular.

Atalaia é um projeto independente, sem afiliação, patrocínio ou aprovação da Riot Games.

## Iniciar

1. Instale o Node.js 18 ou mais recente e abra o cliente do League.
2. Execute `Atalaia.bat` para abrir a central visual. Na tela inicial, use **Iniciar Atalaia** ou **Parar Atalaia**.
3. Use o ícone de QR para abrir o pareamento dentro da central e escaneie-o com o celular na mesma rede Wi-Fi.
4. Use o ícone de ajustes para alterar a porta, ativar o modo demonstração ou criar um atalho na área de trabalho.
5. Mantenha o Atalaia e o cliente do League abertos no PC enquanto usa o companion.

As opções de porta e modo demonstração são salvas em `data/porta.txt` e `data/atalaia-config.json` e valem na próxima inicialização.

O QR code contém o token local de pareamento. O token, o PID, o log e outras configurações locais ficam em `data/` e não devem ser publicados. A pasta é ignorada pelo Git.

## Filas

O seletor consulta as filas liberadas pelo cliente e mantém opções conhecidas como Ranqueada Solo/Duo, Flex, Normal Alternada, Swiftplay e ARAM. A disponibilidade depende da região, conta, grupo e estado do lobby. No Swiftplay, escolha campeões e rotas no lobby do cliente antes de iniciar a busca pelo celular.

O Atalaia envia ao cliente apenas a ação solicitada. Confirmações de partida, escolha/trava de campeão e compras permanecem sob controle do jogador.

## Desenvolvimento

```sh
npm ci          # instala as dependências fixadas
npm start       # servidor conectado ao cliente do League
npm run demo    # demonstração sem conectar ao cliente
npm run check   # verifica a sintaxe do servidor
npm test        # testes do provider Match-V5
```

O código do servidor e do coach fica em `src/`; a interface mobile e a marca ficam em `public/`; os testes ficam em `test/`. Scripts auxiliares do Windows estão em `scripts/windows/`, enquanto `Atalaia.bat` permanece na raiz como atalho principal para abrir a central visual. Os nomes antigos dos outros lançadores na raiz continuam disponíveis como encaminhadores compatíveis. Ao atualizar uma instalação antiga, as configurações locais da raiz são migradas automaticamente para `data/`.

Na seleção do campeão, o Atalaia lê as páginas de runas recomendadas pelo próprio client do LoL para o campeão e rota. **Usar no LoL** cria ou atualiza uma página temporária chamada `Atalaia - Runas` e a seleciona no client; essa ação só acontece quando você toca no botão. Se o client estiver sem espaço para páginas, será preciso liberar uma antes.

Durante a partida, o guia (calculado no PC por `src/coach.js`) mostra:

- **Matchup agressivo / equilibrado / passivo** contra o seu oponente de rota, com um medidor, plano por fase (níveis 1–3, ondas, nível 6), alertas do adversário (CC, explosão, poke, cura) e a lista de motivos ("Por que agressivo?"). O estilo se atualiza ao vivo com placar, nível e ouro em itens contra o oponente. Se a rota do inimigo não for identificada, toque no campeão inimigo em **Contra** para escolhê-lo (toque de novo para voltar ao automático).
- **Itens**: build por estilo do campeão (Atirador, Mago, Assassino, Lutador, Tanque, Suporte), **próxima compra** com custo já descontando componentes que você tem e quanto falta de ouro, botas ajustadas ao dano/CC inimigo e **situacionais** (anti-cura, penetração, resistência mágica/armadura, defensivos) com o motivo de cada um.
- Os itens são resolvidos pelo nome no patch atual do Data Dragon; nomes que mudarem são descartados e o catálogo completa a lista.

Tudo isso é **heurística** (traços curados de campeões + estatísticas do Data Dragon + dados ao vivo do jogo). A Riot não publica taxa de vitória por matchup nem builds ranqueadas; trate como bússola. Para ajustar o conhecimento curado, edite `TRAITS` e `BUILDS` no topo de `src/coach.js`.

### Histórico pessoal via Riot Match-V5 (opcional)

O coach pode comparar o campeão e a função atuais com até 10 partidas recentes de Ranqueada Solo/Duo do próprio jogador, filtradas para a mesma versão principal/secundária do patch. Ele mostra a taxa pessoal observada, confrontos encontrados e itens finais que apareceram nas vitórias; itens finais não representam ordem de compra nem provam causalidade. A amostra é pequena e não é uma estatística global do meta. Sem chave, falha de rede ou dados suficientes, o coach mantém as heurísticas acima.

Para ativar, crie um arquivo `.env` na pasta do projeto (ele já é ignorado pelo Git) e configure uma chave Riot local:

```env
RIOT_API_KEY=RGAPI-sua-chave-local
RIOT_ROUTING_REGION=americas
```

Você pode começar copiando `.env.example` para `.env`. Regiões aceitas: `americas`, `asia`, `europe` e `sea`. Para o Brasil, use `americas`. Reinicie o Atalaia após alterar o arquivo. A chave não é enviada ao celular nem registrada nos logs; o PUUID é consultado localmente no client e usado apenas na chamada HTTPS ao Match-V5. As respostas brutas não são mantidas: apenas os resultados pessoais necessários para o coach ficam em memória por até seis horas e não são gravados em disco. Nunca publique nem envie sua chave.

Data Dragon fornece dados estáticos, não estatísticas de desempenho. Ainda não há integração com sites de terceiros: só deve ser adicionada uma fonte com API/dataset e licença de uso confirmados; o Atalaia não raspa sites. O uso das APIs Riot e do League Client API está sujeito às [políticas de desenvolvedor da Riot](https://developer.riotgames.com/policies/general), incluindo registro e auditoria do produto.

A aba **Meu client** lê do LCU o perfil, elos, partidas recentes, grupo e fila atuais, amigos online, campeões disponíveis e saldos de essência azul/RP e rerolls ARAM. Ela atualiza os dados enquanto fica aberta; ações de fila e seleção continuam na aba **Ao vivo**.

## Ajustes da interface mobile

A versão revisada melhora o dimensionamento do seletor de campeões no celular, normaliza os IDs retornados pelo LCU antes de filtrar a lista de bans/picks e simplifica o visual das abas sem remover recursos. Se o client retornar IDs em formato diferente do catálogo, a lista não fica em branco; a confirmação continua sendo validada pelo League.

O painel abre em modo escuro por padrão; o botão de tema no topo alterna entre escuro e claro e salva a preferência neste navegador. A marca circular combina um “A” abstrato com feixes de farol e ondas; ela é compartilhada pelo painel, pela tela de pareamento, pelo ícone do navegador e pela central do Windows.

## Licença

Este projeto não concede uma licença de uso. Torná-lo público no GitHub não concede automaticamente permissão para reutilizar, modificar ou redistribuir o código.

