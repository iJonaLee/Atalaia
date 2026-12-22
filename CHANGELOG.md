# Histórico de alterações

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
