<div align="center">
  <img src="public/atalaia-mark.svg" alt="Símbolo do Atalaia" width="104">
  <h1>Atalaia</h1>
  <p><strong>Seu companion local de League of Legends, no computador e no celular.</strong></p>
  <p>Consulte informações do client, acompanhe a partida e use um guia contextual pelo celular na mesma rede Wi-Fi.</p>
  <p>
    <a href="https://ijonalee.github.io/Atalaia/"><strong>Página de download</strong></a>
    ·
    <a href="https://patreon.com/ProjetAtalaia?utm_medium=unknown&utm_source=join_link&utm_campaign=creatorshare_creator&utm_content=copyLink"><strong>Apoie no Patreon</strong></a>
    ·
    <a href="https://github.com/iJonaLee/Atalaia/releases/latest/download/Atalaia-Portable.exe"><strong>Baixar portátil</strong></a>
    ·
    <a href="https://github.com/iJonaLee/Atalaia/releases/latest/download/Atalaia-Setup.exe">Baixar instalador para Windows</a>
    ·
    <a href="https://github.com/iJonaLee/Atalaia/releases">Todas as versões</a>
  </p>
  <p>
    <a href="https://github.com/iJonaLee/Atalaia/actions/workflows/ci.yml">
      <img src="https://github.com/iJonaLee/Atalaia/actions/workflows/ci.yml/badge.svg?branch=main" alt="Verificações automatizadas">
    </a>
    <a href="https://github.com/iJonaLee/Atalaia/releases/latest">
      <img src="https://img.shields.io/github/v/release/iJonaLee/Atalaia?label=vers%C3%A3o" alt="Última versão publicada">
    </a>
  </p>
</div>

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

### Instalador para Windows

Baixe o [Atalaia-Setup.exe](https://github.com/iJonaLee/Atalaia/releases/latest/download/Atalaia-Setup.exe) na página de [Releases](https://github.com/iJonaLee/Atalaia/releases). O instalador para Windows 64-bit inclui os runtimes do Node.js e da central desktop, cria um atalho no menu Iniciar e oferece um atalho opcional na área de trabalho. Não é necessário instalar Node.js nem Python separadamente. A central usa o Microsoft Edge WebView2 Runtime; ele já vem com o Windows 11 e está instalado na maioria dos computadores com Windows 10. Se não estiver disponível, instale-o pelo [site da Microsoft](https://developer.microsoft.com/microsoft-edge/webview2/).

### Portátil (um só arquivo)

O [Atalaia-Portable.exe](https://github.com/iJonaLee/Atalaia/releases/latest/download/Atalaia-Portable.exe) não instala nada: é um único ícone com o pacote inteiro dentro. Na primeira execução ele extrai os arquivos para `%LOCALAPPDATA%\Atalaia` (a pasta `data/` com token, porta e configurações é preservada) e abre a central desktop. Nas próximas vezes ele detecta a versão e vai direto para a central. Não é preciso instalar Node.js: o runtime já vem embutido; só é necessário o Microsoft Edge WebView2 Runtime. Se o QR não abrir no celular, use o botão **Liberar firewall** na aba de pareamento. Os arquivos HTML, CSS e JavaScript da central ficam em `%LOCALAPPDATA%\Atalaia\Atalaia-Desktop\ui\` e podem ser editados sem recompilar.

## Começar no Windows

1. Baixe e execute o [instalador do Atalaia](https://github.com/iJonaLee/Atalaia/releases/latest/download/Atalaia-Setup.exe).
2. Abra o Atalaia pelo menu Iniciar ou pelo atalho da área de trabalho.
3. Na central do Atalaia, selecione **Iniciar Atalaia**. Para testar sem o League, ative o modo demonstração nos ajustes.
4. Abra o pareamento pelo ícone de QR code e escaneie com o celular. O computador e o celular precisam estar na mesma rede Wi-Fi.
5. Deixe o Atalaia e o client do League abertos enquanto usar o companion.

As opções de porta e modo demonstração são salvas localmente em `data/` e aplicadas na próxima inicialização. Desinstalar o Atalaia não remove essa pasta nem seus dados locais.

Para executar sem instalar nada, baixe e execute o [portátil](https://github.com/iJonaLee/Atalaia/releases/latest/download/Atalaia-Portable.exe); ele mesmo extrai os arquivos e abre a central. Caso ainda não esteja no computador, instale o [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).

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

O servidor requer Node.js 18 ou mais recente. Para executar a central desktop a partir do código-fonte, use Python 3.12 e o Microsoft Edge WebView2 Runtime.

```sh
npm ci          # instala as dependências fixadas
npm start       # inicia o servidor conectado ao client do League
npm run demo    # inicia a demonstração sem conectar ao client
npm run check   # verifica a sintaxe do servidor
npm test        # executa os testes
python -m pip install -r desktop/requirements.txt
python desktop/launcher.py
```

### Estrutura do projeto

- `src/` — servidor e lógica do companion.
- `public/` — interface web usada no celular.
- `desktop/` — launcher, dependências e interface da janela desktop (`ui/`).
- `test/` e `desktop/tests/` — testes do servidor e do launcher desktop.
- `scripts/windows/` — inicialização, encerramento e empacotamento para Windows.
- `docs/` — página pública do projeto.
- `.github/workflows/` — automações de CI e publicação do GitHub.
- `data/` — configurações, token e logs locais; ignorada pelo Git.
- `build/` e `dist/` — arquivos temporários e pacotes gerados; ignorados pelo Git.

No repositório, `Atalaia.bat` continua sendo o atalho de desenvolvimento para abrir a central; no pacote distribuído, o ponto de entrada é `Atalaia-Desktop\Atalaia-Desktop.exe`. Os scripts internos de Windows ficam em `scripts/windows/` (`.ps1`), e os `.bat` da raiz são apenas wrappers para uso local. O executável distribuído mantém as licenças de Python e das dependências em `Atalaia-Desktop/THIRD-PARTY-LICENSES/`. Para gerar o executável local da central, instale as dependências acima e rode `powershell -ExecutionPolicy Bypass -File .\scripts\windows\build-desktop.ps1`.

## Publicar uma versão

O workflow de [release](.github/workflows/release-portable.yml) é iniciado quando uma tag `v*` é enviada. Ele exige que a tag corresponda à versão em `package.json` e aponte para um commit já presente em `main`. O job de build roda os testes, gera o instalador e o portátil `Atalaia-Portable.exe` e publica esses arquivos como artefato temporário, usando somente permissão de leitura.

Depois do build, o job de publicação pausa para aprovação no Environment `release`. Após a aprovação, ele usa o `GITHUB_TOKEN` automático — com permissão de escrita restrita a esse job — para criar a Release e anexar os pacotes. As GitHub Actions de CI e release estão fixadas por SHA.

**Configuração necessária no GitHub antes da primeira tag de release:**

1. Em **Settings → Environments**, crie `release`, adicione um reviewer diferente de quem iniciou a publicação, habilite a prevenção de autoaprovação e restrinja deployments a tags `v*`. Sem essa proteção configurada, um Environment sozinho não pausa a publicação.
2. Em **Settings → Rules → Rulesets**, crie uma regra para tags `v*` que restrinja criação a mantenedores e impeça atualização ou exclusão das tags.
3. Proteja `main` para exigir pull request e o workflow de verificações aprovado antes do merge.

Para publicar, atualize a versão do app, integre as mudanças em `main` e envie uma tag anotada correspondente — por exemplo:

```sh
git tag -a v0.1.0 -m "Atalaia v0.1.0"
git push origin v0.1.0
```

Se os testes falharem, a tag não corresponder ou o commit não estiver em `main`, o build para e nenhuma Release é publicada.

## Privacidade e dados locais

O QR code contém o token local de pareamento. Não publique nem compartilhe o QR code. O token, o PID do servidor, os logs e as configurações locais ficam em `data/`, diretório ignorado pelo Git.

Se configurar a API opcional da Riot, mantenha a chave em `.env`. Esse arquivo também é ignorado pelo Git. As respostas brutas do Match-V5 não são gravadas em disco; os dados pessoais necessários ao coach permanecem em memória por até seis horas.

## Licença

Este projeto não concede uma licença de uso. A disponibilidade pública no GitHub não concede automaticamente permissão para reutilizar, modificar ou redistribuir o código.
