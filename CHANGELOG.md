# Histórico de alterações

## Em desenvolvimento

### Atualizações

- **Verificação na abertura da central:** a janela agora consulta o GitHub sozinha ao abrir, seguindo o modo escolhido em Ajustes → Atualizações — `Apenas notificar` consulta e só avisa (sem baixar), `Verificar manualmente` continua exclusivo do botão e `Baixar e instalar automaticamente` baixa e aplica sozinho (reiniciando a central). A consulta roda uma vez por sessão, com 2,5s de atraso, e falha de rede na abertura não vira aviso de erro. Regra isolada em `desktop/ui/update-policy.js` com testes próprios.
- **Atualizador que funciona de verdade:** a verificação casava o asset errado (procurava `Atalaia-Desktop.exe`, mas o release só publica `Atalaia-Portable.exe` e `Atalaia-Setup.exe`), lia o SHA-256 de um `label` que o workflow nunca define e gravava o script de troca sem nunca executá-lo — na prática nada atualizava. Agora a central detecta a distribuição em execução (portátil, instalado ou desenvolvimento), escolhe o asset certo, valida o hash lendo o `SHA256SUMS.txt` da release, para o servidor e roda o script desanexado: instalador silencioso quando instalado e troca do `Atalaia-Portable.exe` (caminho registrado pelo próprio stub em `portable-source.txt`) quando portátil, reabrindo o Atalaia em seguida. Sem download direto (cópia de desenvolvimento), o botão abre a página de releases pelo novo método `open_url`, que só aceita endereços do repositório.
- **Avisos de versão em inglês:** "Nova versão disponível", o rótulo "atual" e o botão "Baixar atualização" passam pelo dicionário i18n (antes ficavam em português quando a janela estava em English, e os botões eram regravados sem acento).

### Documentação

- **README bilíngue:** o README virou dois arquivos com seletor de idioma no topo — `README.md` em inglês (padrão exibido no GitHub) e `README.pt-BR.md` em português, com o mesmo bloco de cabeçalho (símbolo, título, links de download e badges) traduzido em cada idioma. A descrição do repositório no GitHub (About) também passou a inglês e o campo homepage aponta pra página de download. Os links do site (`docs/index.html`) e do `Atalaia.bat` agora apontam para o README em português.

### Testes

- **Verificador de links e âncoras:** novo teste percorre os dois READMEs e o `docs/index.html` resolvendo cada referência local — arquivos relativos, âncoras de heading (slug no estilo GitHub, ignorando blocos de código), ids internos da página pública e símbolos SVG do sprite. Pega exatamente o bug de 0.1.8 em que o site apontava para uma seção do README que já não existia; validado por teste de mutação (renomear o heading faz o teste falhar).
- **Notas de release travadas:** o teste confere que o `CHANGELOG.md` está em LF puro (sem CR, sem espaço sobrando), que toda heading segue `## X.Y.Z`, que a seção da versão do `package.json` existe e está preenchida, que o `.gitattributes` mantém o arquivo em LF e que `ATALAIA_VERSION` e o tutorial mostram a versão publicada — exatamente as condições que deixaram a nota da v0.1.8 em branco.
- **Referências de workflow e documentação:** os caminhos citados nos `.github/workflows/*.yml` e nos READMEs (`scripts/`, `desktop/`, `src/`, `package.json`…) precisam existir de verdade, e o workflow de release continua apontando para os três empacotadores, o CHANGELOG e o `SHA256SUMS.txt` — um script renomeado só apareceria na hora de tagar.
- **Suíte do atualizador (30 casos Python):** detecção de distribuição, seleção de asset por modo, parse do `SHA256SUMS.txt` (inclusive CRLF e marcador binário), precedência e validação do `label`, falha suave ao ler os hashes, geração dos scripts de atualização por modo (instalador silencioso × troca do stub portátil), parada do servidor antes da troca e a allowlist do `open_url`. Cada um dos três bugs corrigidos foi reintroduzido em teste de mutação e derrubou os testes correspondentes.
- **Stub portátil executado de ponta a ponta nos testes:** o `portable-launcher.py` ganhou casos de primeira e segunda execução — extração preservando `data/`, reabertura da central, gravação e atualização do `portable-source.txt` que o atualizador lê — mais os caminhos de erro (payload ausente, central desktop ausente) e o fallback de `payload_requirements` com zip corrompido. A gravação do caminho do stub foi validada por teste de mutação.

## 0.1.8

### Interface

- **Feedback da fila visível:** `#msg` não é mais escondido nas views idle/queue (`display:none` no CSS) — "Busca iniciada no client!", "Busca cancelada." e erros do CTA principal agora aparecem. Novo `flashMsg()` deixa a mensagem transitória com cor (verde/vermelho) e devolve o texto da view atual após 4–6s, sem ser engolido pelo próximo push do SSE.
- **Estado offline explícito:** com o client fechado, o Perfil deixa os placeholders eternos de "Carregando…" e mostra "Client fechado" (sem shimmer de carregamento), e a Coleção exibe "Coleção indisponível com o client fechado." em vez de grade vazia com "0 campeões".
- **Role picker modal de verdade:** `#rolePicker` ganhou `aria-modal="true"` e entrou na cadeia de focus trap do Tab (antes o foco escapava para a página atrás do seletor de rotas).
- **Motion nas trocas de aba:** a tela recém-aberta entra com o mesmo `up` do resto da interface (classe `.screen-in` reiniciada a cada troca), desligado pelo `prefers-reduced-motion` global.
- **Clique no inimigo com feedback:** marcar/desmarcar o foco de ameaça agora é otimista (aplica na hora) e desfaz + avisa via `flashMsg` se o servidor falhar — antes o `.catch(() => {})` engolia qualquer erro.
- **Mensagem do sheet de draft por classes:** `sheetMsg()` usa `#sheetmsg.is-success/.is-error` (CSS) em vez de `style.color` inline; CSS morto (`.muted`, `.fs-11`, `.fs-12`) removido.
- **Painel largo no desktop:** em telas ≥1024px o `app-shell` cresce de 480px para 860px, o Perfil vira duas colunas (rótulo à esquerda, card à direita) e o lobby mostra modo de jogo lado a lado com o beacon da fila — validado em 360/480/1024/1440 sem estouro horizontal.
- **Central desktop:** "Abrir painel" avisa "Abrindo o painel…" antes da espera de até 4s do `get_dashboard_url`, o listener duplicado do seletor de idioma saiu, e o CSS ganhou bloco `prefers-reduced-motion` (igual ao público e ao site).
- **Status do launcher mais barato:** `get_status()` faz primeiro a sonda barata no loopback (evita spawnar PowerShell/tasklist a cada tick quando o servidor responde) e o cache de status subiu de 2s para 5s; subprocessos do launcher agora usam `encoding="utf-8", errors="replace"` (UnicodeDecodeError não escapa mais).

### Desempenho

- O `public/index.html` (102 KB, monólito) foi dividido em `public/styles.css` (41 KB) e `public/app.js` (54 KB), servidos pelas rotas já existentes com gzip, ETag e revalidação 304; o HTML caiu para 16 KB e CSS/JS agora são cacheados e parseados em paralelo, sem bloquear o HTML.
- `test/ui.test.js` passou a ler `public/app.js` diretamente e confere que o HTML referencia os arquivos externos — nenhum `<style>` inline volta a ser aceito.
- O `public/i18n.js` agora carrega com `defer`, deixando de bloquear o parse do HTML no fim do body.
- Rotas estáticas do frontend foram reunidas num mapa `STATIC_FILES` em `src/http.js` (inclui `theme.js`, `manifest.json` e os ícones PWA).
- **Cache de planos de build no coach:** `src/coach.js` agora armazena em memória (TTL 10s, limite 200 entradas LRU) o plano de itens de cada campeão, evitando recalcular build, botas e situacionais a cada tick de poll (1s). Expira automaticamente e limpa entradas antigas a cada minuto.
- **ThreatOf otimizado:** `src/coach.js` calcula dano AP/AD, curadores, CC pesado, explosão e tanques em uma única passagem sobre os inimigos, em vez de múltiplos filtros.
- **Data Dragon com fallback perpétimo:** `src/ddragon.js` mantém o último patch conhecido em cache perpétuo (`ddLastOk`). Quando a rede cai, `ensureDD()` devolve os dados antigos e o coach continua com builds estáticos por archetipo (`buildStaticPlan` em `src/coach.js`) em vez de bloquear tudo com `{ offline: true }`.

### Backend

- **Arquivos estáticos em memória (C1):** `sendFile()` em `src/http.js` guarda `app.js`/`styles.css`/`i18n.js` etc. em um mapa em memória com `stat` barato por request — o conteúdo (~90 KB) não é relido do disco a cada reload do celular, e edições em dev continuam aparecendo sem reiniciar o servidor.
- **Data Dragon persistido em `data/` (C2):** `src/ddragon.js` grava o snapshot do patch (`data/ddragon-cache.json`, escrita atômica tmp+rename) depois de baixar e tenta restaurá-lo no start, antes de qualquer fetch — a promessa da restauração ocupa o `ddLoading`, então um start com snapshot fresco nem dispara o download. Servidor cai sem internet no meio do patch? O coach guia com o snapshot local em vez de baixar MBs de novo ou ficar sem dados.
- **Lockfile e runas sem I/O síncrono (C3):** `readLock()` em `src/lcu.js` virou assíncrono (`fs.promises`) com dedupe de leituras concorrentes e epoch que impede uma leitura velha de ressuscitar o lock derrubado por `dropLock()`; os 15 call sites ganharam `await`. O `fs.writeFileSync` da página de runas em `src/runes.js` também passou a ser `fs.promises`.
- **`session.set()` com uma única serialização (C4):** o JSON do estado é computado uma vez por tick e serve tanto para detectar mudança quanto para o broadcast SSE — antes eram até três `JSON.stringify` por segundo no poll.

### Robustez

- **Retry automático no LCU:** `src/lcu.js` agora tenta novamente (até 3 vezes, com backoff exponencial de 400ms) chamadas que falharem por erro de rede (conexão recusada, reset, timeout, etc.) ou erro 5xx do client antes de reportar falha.
- **Métricas de poll:** `src/session.js` expõe `getPollMetrics()` com contagem, tempo total/último ciclo e erros do poll, para diagnóstico de performance.
- **Log de requisições lentas:** `src/http.js` registra no console requisições que demorem mais de 1s, com método, URL, status e IP do cliente.
- **Endpoint /metrics:** nova rota autenticada expõe contadores estruturados de requisições (por método, status, erros 4xx/5xx, média de latência) e métricas do poll.
- **Reconexão SSE com backoff exponencial:** `public/app.js` agora fecha e reabre a conexão `/events` com espera progressiva (1s até 60s) quando a conexão cai, em vez de tentar imediatamente sem pausa.
- **Cache offline no mobile:** `public/app.js` salva os últimos dados do jogo e da seleção de campeões em `localStorage` (TTL 10min), usados enquanto o PC estiver indisponível.
- **Token migrado para cookie HttpOnly:** `public/app.js` prefere o cookie do servidor (definido em `/`) em vez de enviar o token na URL de todas as requisições, reduzindo exposição em histórico e referer.
- **Fetch com retry:** `public/app.js` adiciona `fetchWithRetry` para GETs idempotentes (tentativas automáticas em erros 5xx e falhas de rede).
- **Badge de dados em cache:** `public/app.js` exibe um aviso visual quando está renderizando dados do `localStorage` por falha de conexão com o PC.

### Atualizações

- **Verificação de versão pelo GitHub:** a central ganhou o botão **Verificar atualizações** na aba Ajustes, que consulta a release mais nova no GitHub, compara as tags com a versão em uso e, quando existe versão nova, mostra o aviso "Nova versão disponível: vX (atual: vY)" e transforma o próprio botão em **Baixar atualização**.
- **Download e aplicação em um clique:** o atualizador baixa o asset da release com o mesmo nome do executável em execução, com retry (3 tentativas) e verificação de SHA-256 quando o ativo traz o checksum; a instalação grava `data/atalaia-update.ps1`, que troca os arquivos de forma atômica e reinicia a central sozinha — a janela fecha depois de aplicar.
- **Preferência de atualização:** seletor **Atualizações** em Ajustes com três modos (`Apenas notificar`, `Verificar manualmente`, `Baixar e instalar automaticamente`), validado na leitura, salvo em `data/atalaia-config.json` como `updateMode` e exposto no status da central junto da `ataliaVersion`.

### Testes

- **Teste de consistência de i18n da central (D1):** `test/ui.test.js` agora prova que todo texto do `public/index.html` (respeitando `data-no-translate`) e todas as strings estáticas do `public/app.js` (VIEWS, `textContent`, títulos, `infoCard`) existem no dicionário `ptToEn` ou são cobertas pelos fallbacks de regex do `tr()` — foi ele que pegou as chaves que faltavam (`Aceitar`, `Aceito`, `FASE`, título da aba, badge de cache) antes de virarem vazamento em EN.
- Timer de limpeza do cache de build do coach (`.unref()`): sem isso o `setInterval` segurava o event loop e o `npm test` nunca terminava (49 testes passam em ~6s).
- Testes do launcher alinhados aos campos novos do update system (`updateMode`, `atalaiaVersion`) em `get_status()` e no config salvo.
- Novos testes de unidade em `test/coach.test.js`: `threatOf` com dano mágico/físico predominante, `buildCacheKey` determinístico, armazenamento e expiração do cache de build, `itemPlan` com e sem cache, `matchupFor` com score/stance e vantagem de alcance, `buildCoach` com campeão ausente e guia válido, seleção de alvo pela rota (`needsTarget`), guia em ARAM e guia offline sem Data Dragon, mais sanidade dos `TRAITS` (totalizando 17 testes no arquivo).
- **Novo `test/backend.test.js` (D3):** 8 testes de unidade dos módulos backend isolados em diretório temporário — lockfile controlado via `LOL_LOCKFILE`: `readLock()` assíncrono com cache/`dropLock`, contrato de erro do LCU (`isLcuError`/`lcuOk`), validação de runas antes de qualquer chamada ao client, broadcast do SSE em `session.set()` (moldura única só quando o estado muda) e a rodada completa do Data Dragon: fetch simulado → Maps montados → snapshot gravado → "restart" sem rede restaurando do disco (C2).
- **Varredura AST do i18n do launcher (D4):** `test_i18n_consistency.py` agora exige que todo literal com acento do `launcher.py` (fora docstrings) tenha chave exata no dicionário — mensagens montadas por f-string/concatenação não escapam mais dos padrões de regex. A varredura pegou 4 mensagens dinâmicas; elas foram estáticas (detalhe do erro fica no log, já gravado por tentativa) e 4 chaves novas entraram no dicionário.
- Teste do endpoint `/metrics` em `test/server.test.js`: confere contadores de requisições, erros, latência média e métricas do poll.
- Leitura do idioma salvo (`/pareamento`, `/language`) e das páginas/arquivos estáticos do servidor passou a ser assíncrona (`fs.promises`): antes cada requisição lia o disco síncrono, travando o event loop no caminho de todo request.

### Segurança

- `script-src` do CSP ficou só `'self'`: o bootstrap do tema saiu do `<head>` para `public/theme.js` e não resta nenhum JS inline na página (zero handlers inline).
- `frame-ancestors` do CSP deixou de ser `'none'`: a central desktop embute o painel num iframe e seria bloqueada. Agora só o próprio painel e a central nesta máquina (`file:`, `http://127.0.0.1:*`, `http://localhost:*`) podem embastrar — verificado no WebView2 real, o motor da central.
- O painel em iframe ganha cookie de sessão CHIPS (`SameSite=None; Secure; Partitioned`, só quando `Sec-Fetch-Dest: iframe`): sem isso o cookie `SameSite=Strict` nunca é enviado em contexto de terceiros e todos os assets/API voltavam 401 dentro da central. Acesso normal (celular, PC) continua com `Strict` como antes.
- Rate limit de token corrigido: o token agora é conferido **antes** do contador de falhas — antes, um IP atingindo o limite ficava preso no 429 mesmo com o token correto até a janela expirar. Só erros de token contam para o limite e o acerto zera o contador.
- Os 11 handlers `onerror="this.remove()"` inline saíram do markup (o listener global em captura já cobria todos), condição para o `script-src 'self'`.
- `String.prototype.replaceAll` trocado por `split('_').join(' ')` no `public/app.js` (compatibilidade com navegadores antigos).

### Correções

- O inverso de tradução `enToPt` descarta entradas EN ambíguas (como `Role` ← `Função`/`Rota`), como já fazia a central; um `WeakMap` guarda o texto PT original de cada nó, então alternar idioma PT → EN → PT restaura o conteúdo exato em vez de deixar a tradução inglesa.
- O percorredor do i18n (`walk`) respeita `data-no-translate` também em nós de texto (antes só em elementos).
- Catch silenciosos em `src/actions.js`, `src/runes.js`, `src/overview.js` e `src/lcu.js` agora registram `console.warn` com o motivo (exceto ENOENT esperado), em vez de engolir o erro sem rastro.
- Limite de 8 conexões SSE simultâneas: a nona resposta recebe 503 com mensagem amigável, em vez de acumular assinantes sem teto.

### Internacionalização

- 34 chaves novas em `public/i18n.js`: todas as mensagens de erro do backend (`res.error`) que chegavam em português para o usuário em inglês, mais `Inimigo` e `Nenhum campeão encontrado` — auditoria automática cobre 36/36 erros traduzidos.

### Aplicativo (PWA)

- Adicionado `public/manifest.json` com ícones próprios (`icon-192.png`, `icon-512.png` rasterizados de `atalaia-mark.svg`): o app ganha "Adicionar à tela inicial", nome e cor de tema no celular.

### Design e animações

- Corrigido o botão de tema sempre branco: a vírgula em `:root[data-theme=light] .head-btn,#themeToggle` escapava o `#themeToggle` do escopo do tema claro — agora ele é escuro (`--g`) no modo escuro e branco só no claro.
- Troca de tema fluida: superfícies interpolam `background-color`/`border-color`/`color` em 300 ms (a regra usa `:where` para não sobrescrever as transições próprias de cada componente).
- Microinteração do botão de tema: os ícones sol/lua empilhados fazem crossfade com giro em mola (0,5 s), hover e `:active` com escala.
- Entradas escalonadas: cards das telas (Perfil/Social) e os cards do seletor de modo sobem com atraso progressivo (`up`/`cardIn`); o modal da partida encontrada aparece com fade no backdrop e pop com mola na caixa.
- Respiração suave (`breathe`) no "Encontrar Partida" enquanto ocioso; brilho passando (shimmer) nos textos de carregamento (saldo, histórico, partida).
- Abas do Social ganharam sublinhado animado (`scaleX`), transição de cor e feedback de toque; nav inferior e botões ganharam `:active` com escala.
- `prefers-reduced-motion` agora zera também as durações de transição, cobrindo as novas animações.

### Acessibilidade

- Foco visível global (`:focus-visible` em todos os botões/inputs/links): antes só 6 seletores tinham outline — o botão principal "Encontrar Partida" não mostrava foco (WCAG 2.4.7).
- Abas do Social (Saguão/Amigos) agora respondem a ←/→/Home/End: a aba inativa, com `tabindex="-1"`, era inalcançável pelo teclado (WCAG 2.1.1).
- Focus trap nos três modais (seletor de modo, folha de campeões, partida encontrada): Tab/Shift+Tab ciclam dentro do modal em vez de escapar para os elementos de trás do overlay (WCAG 2.4.3); Escape fecha e restaura o foco ao gatilho.

### Site (GitHub Pages)

- A página pública (`docs/`) foi redesenhada com identidade própria: fundo quase preto com orbs de gradiente, grade e grão animados, tipografia display **Syne** auto-hospedada (`docs/assets/fonts/syne-latin.woff2`, sem dependência de terceiros em tempo de execução) e acentos purple/mint/pink.
- Motion em toda a página: título do hero palavra por palavra, reveals com `IntersectionObserver` e stagger, marquee dupla (texto contorno + sólido), cartões 3D com brilho que segue o mouse, botões magnéticos, parallax do hero, cursor customizado com anel amortecido, barra de progresso de leitura e contadores animados — tudo desligado em `prefers-reduced-motion`.
- Tutorial em slides de tela cheia: cada passo ocupa a tela inteira com a captura do passo cobrindo o fundo (escurecida por um véu) e um cartão de vidro centralizado com o texto; o contador do passo (01 → 04) vira um HUD fixo no canto que entra e sai conforme o tutorial aparece na rolagem e troca com animação a cada etapa; número fantasma gigante com parallax atrás do cartão, trilha de progresso na borda esquerda acompanhando o scroll e destaque no passo ativo (imagem, cartão, marcador e scan/spark/sheen) — tudo desligado em `prefers-reduced-motion`.
- Card do Patreon ao lado do Setup na seção Baixar: "Versões teste" **pagas**, botão "Abrir no Patreon" indo direto pro link novo `https://www.patreon.com/cw/ProjetAtalaia` em nova aba (`target="_blank"` + `rel="noopener"`), nota nova nas condições e link do rodapé apontando pra mesma URL.
- Página ajustável em várias resoluções: grid de download em 2 colunas no desktop (empilhado em 1 coluna ≤860px, telas ≤720px/≤520px com refinamentos do tutorial) e bloco `max-height:700px` pros slides em telas baixas; validado em 10 viewports de 360×640 a 2560×1440 — todo o conteúdo cabe na tela, o cartão do passo não colide com o HUD e os 2 cards ficam lado a lado no desktop.
- Link de download corrigido: o botão de baixar apontava pra `/download/Atalaia-Setup.exe`, que não existe no GitHub Pages (dava 404); hero, card e rodapé agora usam `https://github.com/iJonaLee/Atalaia/releases/latest/download/Atalaia-Setup.exe` (o mesmo do README), sempre resolvendo pra release mais nova.
- Botão do Patreon no hero, ao lado do "Baixar para Windows": gradiente **laranja** com o mesmo shine e efeito magnético do botão principal, link `https://www.patreon.com/cw/ProjetAtalaia` em nova aba; os dois ficam lado a lado no desktop e empilham em coluna cheia ≤720px, validado de 360 a 1920 sem estourar o layout nem mexer na central animada do lado.
- O visual do hero é um mock da central ao vivo desenhado em CSS puro (placar, KDA, barras de vantagem), sem imagem externa; o CSS/JS saíram do monólito inline para `docs/styles.css` + `docs/app.js`.
- Rede de segurança no bootstrap: se o `app.js` não carregar, a página revela todo o conteúdo em vez de deixá-lo escondido atrás da classe `.js`.

### Testes

- `test/server.test.js` passou a cobrir todos os arquivos estáticos do frontend (`/styles.css`, `/app.js`, `/theme.js`, `/manifest.json`, ícones): exigem token, enviam o content-type correto, ETag e revalidam em 304.
- Três testes de regressão novos: cookie particionado + CSP de iframe (a página em iframe ganha CHIPS e `frame-ancestors` permite a central), rate limit de token (429 só para quem erra e o token certo destrava) e limite de conexões SSE (a 9ª recebe 503 e a vaga liberada reabre).
- Dois guard tests da página pública (`docs/`): CSS/JS externos sem `<style>` inline e toda referência local do HTML aponta para arquivo que existe (inclui a fonte Syne); `docs/app.js` entrou no `npm run check`.
- `npm test` roda `node --test`, cobrindo `test/*.test.js` por descoberta padrão: é a forma que funciona igual no Node 18 local e no Node 24 do CI — com `node --test test/`, o Node 24 tratava o diretório como arquivo e derrubava a build com `MODULE_NOT_FOUND`; o CI ganhou `timeout-minutes: 20` mais um guard que falha a build se nenhum teste Python for descoberto em `desktop/tests`.
- `package.json` marcado como `"private": true`, impedindo publicação acidental no npm.

## 0.1.7

### Internacionalização

- Adicionado suporte a Português (Brasil) e Inglês na central desktop, com seletor na aba Ajustes e preferência salva em `data/atalaia-config.json`.
- A interface mobile acompanha o idioma configurado no launcher por meio de uma rota local autenticada, sem duplicar versões do aplicativo.
- Mantidas as configurações existentes de porta e modo demonstração ao salvar o idioma.
- Todas as mensagens do `launcher.py` passaram a ser acentuadas e cadastradas no dicionário `desktop/ui/i18n.js`, e o texto do trilho superior recebeu a marca `data-no-translate`.
- Novo teste `desktop/tests/test_i18n_consistency.py`: falha se alguma mensagem do launcher ou do `app.js`, ou algum texto do `index.html`, não existir como chave do dicionário, e se o inverso `enToPt` tiver colisão.

### Central desktop

- O status periódico não sobrescreve mais campo em edição: porta, modo demonstração e idioma só são atualizados quando o campo não está focado nem foi alterado sem salvar, e o seletor de idioma volta ao valor anterior quando o salvamento falha.
- `AtalaiaI18n.setLanguage()` só percorre o DOM quando o idioma realmente muda (antes rodava a cada 4 s).
- Os botões de iniciar/parar voltam a ficar disponíveis mesmo quando a operação falha; o refresh de status tem guarda contra chamadas concorrentes e um aviso repetido não reinicia o toast que já está visível.
- `startServer()` passa a usar o objeto de status retornado pelo refresh em vez de ler o estado do DOM, e o `postMessage` para o painel usa a origem exata em vez de `*`.

### Robustez

- Falhas de subprocesso do Windows (`CalledProcessError`, timeout ou PowerShell ausente), `porta.txt` com BOM e `atalaia-config.json` corrompido agora viram mensagens amigáveis em vez de exceções cruas; os detalhes técnicos são gravados em `data/desktop.log`.
- Os ajustes são lidos e validados por completo antes de qualquer escrita, e `data/porta.txt`/`data/atalaia-config.json` são gravados de forma atômica (arquivo temporário + `os.replace`).
- A validação do PID passou a morar em `scripts/windows/parar.ps1` (novo modo `-Check`), a mesma fonte de verdade usada para encerrar o servidor.
- O botão **Liberar firewall** repassa `-Silent` na elevação: a janela de administrador não trava mais em `Read-Host`.
- A consulta de status cacheia o resultado por 2 s e o painel espera no máximo 4 s pelo token (antes 12 s).

### Distribuição

- As licenças embutidas na central agora incluem `altgraph`, `pefile` e `pyinstaller-hooks-contrib`, cobrindo todas as dependências de `desktop/requirements.txt`.
- O empacotamento portátil valida Python 3.12 e PyInstaller antes de rodar, em vez de cair no alias da Microsoft Store.
- O instalador leva só o pacote `qrcode-terminal/vendor` (como o portátil) em vez do `node_modules` inteiro, e a limpeza do diretório temporário não mascara mais o erro original.
- O portátil reextrai o pacote quando falta `src/agent.js`, `public/` ou o runtime embutido, e não apenas quando a versão muda.
- O workflow de release valida a tag logo após o checkout, define `timeout-minutes` e `concurrency`, aceita `workflow_dispatch` e recusa sobrescrever assets de release já publicados (exige bump de versão).

### Desenvolvimento

- Novos testes do launcher com subprocessos mockados (status, iniciar, parar, atalho, pareamento e firewall) e teste de consistência i18n; `import webview` saiu do topo do módulo para os testes não exigirem pywebview.

### Documentação

- README: nova seção **Idiomas**, descrição corrigida de `npm run check` e removida a duplicata `README.pt-BR.md`.
- O tutorial de instalação passa a mostrar a versão 0.1.7 (antes 0.1.4).


## 0.1.6

### Interface

- Redesign visual completo do app do celular e da central desktop com fundo preto puro, cards chapados em cinza-chumbo, tipografia mais forte e detalhes em roxo vibrante.
- Reescrita das superfícies das duas interfaces (mantendo a barra inferior de seções intacta): glow roxo difuso no topo do app e da barra lateral, cards com filete roxo no topo, títulos de tela em caixa alta, botões principais em gradiente roxo com sombra colorida, chips e pílulas arredondados e foco/realce em roxo em todos os controles.
- Estrutura do app do celular refeita e cabeçalho de cada tela com rótulo em caixa alta e título grande, botão circular no canto superior direito (sino de alertas no Ao Vivo, atualizar no Perfil), modos de jogo como chips horizontais com seleção em roxo sólido, rótulos de seção fora dos cards com filete roxo, sub-abas com sublinhado (Saguão/Amigos no Social) e barra de navegação inferior em pílula flutuante, com o item ativo destacado em roxo.
- A central desktop passou a usar as mesmas superfícies pretas, com barra lateral, painéis e botões no novo padrão roxo.
- A estrutura da central desktop também foi refeita no mesmo padrão Riot: título de página grande e forte com rótulo roxo acima, barra lateral com itens em pílula (destaque roxo com anel no item ativo), rótulos de seção com filete roxo fora dos cards, cards em cinza-chumbo com raio 18 e borda suave, botões e selos em pílula e ícones circulares com detalhe roxo.
- O tema claro foi retoado para os novos acentos roxos.

### Distribuição

- O portátil deixa de ser um ZIP: agora é um único `Atalaia-Portable.exe` com ícone, que embute o pacote inteiro (servidor, central, scripts e runtime do Node) e extrai tudo para `%LOCALAPPDATA%\Atalaia` na primeira execução, preservando a pasta `data/`.
- Nas execuções seguintes o portátil compara a versão embutida e vai direto para a central, sem reextrair nem apagar dados locais.
- O portátil não exige mais Node.js instalado no computador; a release publica `Atalaia-Setup.exe` e `Atalaia-Portable.exe`.

### Desenvolvimento

- O empacotamento do instalador encontra o Inno Setup 7 (PATH, caminhos padrão e registro) e não aborta mais com avisos do compilador no `stderr`.
- Novos testes unitários do launcher portátil: extração sem tocar em `data/`, substituição de arquivos antigos, marcador de versão e payload ausente.

## 0.1.5

### Distribuição

- O pacote (instalador e ZIP portátil) deixa de incluir os `.bat` de entrada: o atalho e as instruções abrem direto `Atalaia-Desktop\Atalaia-Desktop.exe`.
- `Atalaia-servidor-teste.bat` sai do pacote; os `.bat` da raiz continuam no repositório como atalhos de desenvolvimento.
- Os scripts internos de parar e liberar firewall passaram de `.bat` para `.ps1`, e o pacote passa a levar somente os `.ps1`.

### Central desktop

- Novo botão **Liberar firewall** na aba de pareamento: libera a porta do Atalaia com um clique, pedindo permissão do Windows.
- O atalho criado pela central aponta para o executável quando ela roda empacotada.

## 0.1.4

### Segurança e robustez

- A verificação do token de pareamento passa a usar comparação em tempo constante.
- A página principal envia `Referrer-Policy: no-referrer` e `X-Content-Type-Options: nosniff`.
- Requisições com corpo grande demais deixam de ficar penduradas no servidor.
- Se a porta não puder ser aberta por outro motivo além de estar ocupada, o log mostra uma mensagem clara em vez de um erro técnico.
- A busca pelo client do LoL via PowerShell acontece a cada 10 s (antes 5 s), reduzindo o uso de CPU com o jogo fechado.

### Central desktop

- A central espera até cerca de 9 s pelo servidor (antes cerca de 3 s) antes de mostrar o aviso de que ele não iniciou.

### Testes

- Novos testes de integração do servidor (token, cabeçalhos, rotas e corpo grande) e testes do coach. A variável `ATALAIA_DATA_DIR` permite usar outra pasta de dados.

### Organização

- O `src/agent.js` foi dividido em módulos menores por responsabilidade (configuração, campeões, guia, runas, sessão, ações, demo, pareamento, imagens e HTTP), sem mudar rotas, comportamento ou formato dos dados.

### Empacotamento

- O ZIP portátil voltou a incluir todos os módulos do servidor: o empacotamento agora copia a pasta `src` inteira em vez de uma lista fixa de arquivos.

## 0.1.3

### Correções

- O botão **Iniciar Atalaia** voltou a iniciar o servidor em pastas com espaço no nome: o comando do `cmd` em `iniciar.vbs` agora é protegido por aspas externas.
- `Atalaia.bat` e `parar.bat` passam a usar quebra de linha CRLF, como os demais scripts do Windows.
- Novos `Atalaia-diagnostico.bat` e `Atalaia-servidor-teste.bat` mostram o erro real quando a central ou o servidor não iniciam.
- Os ícones de itens do guia voltam a aparecer no modo demonstração ou com o client fechado: o servidor usa o catálogo do Data Dragon quando o client não fornece a imagem.

## 0.1.1

### Desktop

- A central do Atalaia agora abre em uma janela própria com HTML/CSS renderizados pelo WebView2, sem abrir um navegador separado.

### Segurança

- O QR de pareamento agora é gerado localmente pelo servidor. A página não carrega mais JavaScript de terceiros que pudesse acessar o link de acesso.
- Tokens novos usam 128 bits. Ao atualizar de uma versão anterior, o token antigo é substituído; pareie o celular novamente pelo QR atualizado.
- O servidor não escreve mais o link com token no console nem no log local.
- O IP personalizado é validado como IPv4 e os nomes das interfaces são escapados antes de aparecer na página de pareamento.
- A página de pareamento recebe uma política de segurança de conteúdo e cabeçalhos para evitar carregamento de recursos e referências externas.

### Robustez

- Erros inesperados ao processar uma requisição retornam uma resposta genérica e são registrados localmente, sem deixar uma rejeição assíncrona derrubar o servidor.

### Experiência de uso

- A seleção de modos de jogo agora abre uma tela dedicada, com transição suave, cards responsivos e retorno à tela Ao Vivo após a escolha; o modo selecionado continua salvo e alimenta a fila existente.
- Os controles de rota receberam emblemas vetoriais próprios e mais reconhecíveis para Topo, Selva, Meio, Atirador e Suporte, mantendo os mesmos valores enviados ao client.
- Refinamentos de foco, espaçamento, estados interativos e adaptação da seleção de modos para telas estreitas.
- Testes de regressão para navegação, seleção de filas e sintaxe da interface.
