&#x20;\<div align="center">   \<img src="public/atalaia-mark.svg" alt="Símbolo do Atalaia" width="104">   \<h1>Atalaia\</h1>   \<p>\<strong>Seu companion local de League of Legends, no computador e no celular.\</strong>\</p>   \<p>Consulte informações do client, acompanhe a partida e use um guia contextual pelo celular na mesma rede Wi-Fi.\</p>   \<p>     \<a href="[https://ijonalee.github.io/Atalaia/](https://ijonalee.github.io/Atalaia/)">\<strong>Página de download\</strong>\</a>     ·     \<a href="[https://patreon.com/ProjetAtalaia?utm_medium=unknown&utm_source=join_link&utm_campaign=creatorshare_creator&utm_content=copyLink](https://patreon.com/ProjetAtalaia?utm_medium=unknown\&utm_source=join_link\&utm_campaign=creatorshare_creator\&utm_content=copyLink)">\<strong>Apoie no Patreon\</strong>\</a>     ·     \<a href="[https://github.com/iJonaLee/Atalaia/releases/download/v0.1.2/release-0.1.2.zip](https://github.com/iJonaLee/Atalaia/releases/download/v0.1.2/release-0.1.2.zip)">\<strong>Baixar Atalaia (.zip)\</strong>\</a>     ·     \<a href="[https://github.com/iJonaLee/Atalaia/releases](https://github.com/iJonaLee/Atalaia/releases)">Todas as versões\</a>   \</p>   \<p>     \<a href="[https://github.com/iJonaLee/Atalaia/actions/workflows/ci.yml](https://github.com/iJonaLee/Atalaia/actions/workflows/ci.yml)">       \<img src="[https://github.com/iJonaLee/Atalaia/actions/workflows/ci.yml/badge.svg?branch=main](https://github.com/iJonaLee/Atalaia/actions/workflows/ci.yml/badge.svg?branch=main)" alt="Verificações automatizadas">     \</a>     \<a href="[https://github.com/iJonaLee/Atalaia/releases/latest](https://github.com/iJonaLee/Atalaia/releases/latest)">       \<img src="[https://img.shields.io/github/v/release/iJonaLee/Atalaia?label=vers%C3%A3o](https://img.shields.io/github/v/release/iJonaLee/Atalaia?label=vers%C3%A3o)" alt="Última versão publicada">     \</a>   \</p> \</div>

---

## O que é o Atalaia?

O **Atalaia** é um companion local para *League of Legends*. Ele conecta o client do jogo no computador a uma interface web adaptada para celular. Assim, você pode consultar informações e acompanhar recursos do companion usando outro dispositivo na mesma rede Wi-Fi, sem instalar um aplicativo no celular.

O servidor e a interface rodam no seu computador. O pareamento com o celular é feito por um QR code com token local; mantenha esse código privado e use o Atalaia apenas em uma rede confiável.

> **Importante:** o Atalaia é um projeto independente, sem afiliação, patrocínio ou aprovação da Riot Games. Recursos de recomendação são heurísticas e não garantem resultados.

## O que você encontra

- **Acompanhamento do client:** fila, alertas de partida, seleção de campeões, carregamento, perfil e outras informações disponíveis no League Client.
- **Interface para celular:** pareie pelo QR code e use o painel no navegador do celular conectado à mesma rede Wi-Fi do computador.
- **Coach contextual:** sugestões de matchup, plano por fase da partida, itens e próximas compras, calculadas localmente no PC.
- **Meu client:** informações do perfil, elo, partidas recentes, grupo e fila, amigos online, campeões disponíveis e saldos que o client disponibiliza.
- **Modo demonstração:** explore a interface sem conectar ao client do League.
- **Privacidade local:** token de pareamento, configurações e logs ficam na pasta `data/`, que não é enviada ao GitHub.

O Atalaia só envia ao client a ação que você solicitar. Confirmações de partida, escolhas e travas de campeão e compras continuam sob seu controle.

## Download

Baixe o Atalaia em formato ZIP diretamente pelo GitHub.

[**Baixar Atalaia (.zip) — versão 0.1.2**](https://github.com/iJonaLee/Atalaia/releases/download/v0.1.2/release-0.1.2.zip)

Para consultar outras versões e atualizações, acesse a página de [Releases](https://github.com/iJonaLee/Atalaia/releases).

## Começar no Windows

1. Baixe o arquivo ZIP pelo link disponibilizado acima.
2. Extraia os arquivos em uma pasta de sua preferência.
3. Instale o [Node.js 18 ou mais recente](https://nodejs.org/en/download/), caso ainda não tenha.
4. Execute o arquivo `Atalaia.bat` para abrir a central visual do Atalaia.
5. Na central do Atalaia, selecione **Iniciar Atalaia**. Para testar sem o League, ative o modo demonstração nos ajustes.
6. Abra o pareamento pelo ícone de QR code e escaneie com o celular. O computador e o celular precisam estar na mesma rede Wi-Fi.
7. Deixe o Atalaia e o client do League abertos enquanto usar o companion.

As opções de porta e modo demonstração são salvas localmente em `data/` e aplicadas na próxima inicialização. Desinstalar ou excluir os arquivos do Atalaia não remove automaticamente essa pasta nem seus dados locais.

## Como o coach funciona

Durante a partida, o guia é calculado no PC e pode mostrar:

- **Matchup:** estilo agressivo, equilibrado ou passivo, plano por fase e alertas relacionados ao adversário. O estilo pode se atualizar com dados ao vivo; se a rota inimiga não for identificada, você pode selecioná-la manualmente.
- **Itens:** sugestões conforme o estilo do campeão, próxima compra com componentes descontados, ouro que falta e itens situacionais com o motivo da recomendação.
- **Runas:** lê as páginas recomendadas pelo próprio client para o campeão e a rota. O botão **Usar no LoL** cria ou atualiza uma página temporária chamada `Atalaia - Runas` e a seleciona no client; essa ação só ocorre quando você toca no botão.

As sugestões são **heurísticas**, combinando traços de campeões, dados do Data Dragon e informações disponíveis durante o jogo. Não são estatísticas globais de vitória nem garantias de desempenho. Os itens são associados ao patch atual; se o client estiver sem espaço para páginas de runas, libere uma antes de usar esse recurso.

### Histórico pessoal via Riot Match-V5 (opcional)

O coach pode comparar o campeão e a função atuais com até 10 partidas recentes de Ranqueada Solo/Duo do próprio jogador, filtradas para a mesma versão principal/secundária do patch. A amostra é pequena: taxa pessoal observada e itens finais não representam o meta, a ordem de compra ou causalidade. Sem chave, rede ou dados suficientes, o coach mantém as heurísticas locais.

Para ativar:

1. Copie `.env.example` para `.env` na pasta do projeto.

2. Insira sua chave Riot local e a região de roteamento:

   ```env
   RIOT_API_KEY=RGAPI-sua-chave-local
   RIOT_ROUTING_REGION=americas
   ```

3. Reinicie o Atalaia.

Regiões aceitas: `americas`, `asia`, `europe` e `sea`. Para o Brasil, use `americas`. A chave não é enviada ao celular nem registrada nos logs; nunca a publique ou compartilhe.

O Atalaia não raspa sites de terceiros. O uso das APIs Riot e do League Client API está sujeito às [políticas de desenvolvedor da Riot](https://developer.riotgames.com/policies/general), incluindo registro e auditoria do produto.

## Desenvolvimento

Requer Node.js 18 ou mais recente.

```sh
npm ci          # instala as dependências fixadas
npm start       # inicia o servidor conectado ao client do League
npm run demo    # inicia a demonstração sem conectar ao client
npm run check   # verifica a sintaxe do servidor
npm test        # executa os testes
```

O servidor e o coach ficam em `src/`; a interface mobile e a marca ficam em `public/`; os testes ficam em `test/`. Os scripts auxiliares do Windows estão em `scripts/windows/`. `Atalaia.bat` é o atalho principal para abrir a central visual.

O GitHub Actions executa verificações automatizadas do projeto. Consulte a página de [Releases](https://github.com/iJonaLee/Atalaia/releases) para acessar os arquivos efetivamente publicados em cada versão.

## Privacidade e dados locais

O QR code contém o token local de pareamento. Não publique nem compartilhe o QR code. O token, o PID do servidor, os logs e as configurações locais ficam em `data/`, diretório ignorado pelo Git.

Se configurar a API opcional da Riot, mantenha a chave em `.env`. Esse arquivo também é ignorado pelo Git. As respostas brutas do Match-V5 não são gravadas em disco; os dados pessoais necessários ao coach permanecem em memória por até seis horas.

## Licença

Este projeto não concede uma licença de uso. A disponibilidade pública no GitHub não concede automaticamente permissão para reutilizar, modificar ou redistribuir o código.
