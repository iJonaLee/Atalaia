# Histórico de alterações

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
